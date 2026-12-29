-- All fixtures and reviews are transaction-local and rolled back.
BEGIN;
DO $qa$
DECLARE scope uuid; actor uuid:=gen_random_uuid(); manager_id uuid:=gen_random_uuid(); viewer_id uuid:=gen_random_uuid(); company uuid:=gen_random_uuid(); location_id uuid:=gen_random_uuid();
 candidate uuid:=gen_random_uuid(); employee uuid:=gen_random_uuid(); sheet uuid:=gen_random_uuid(); stamp timestamptz; result jsonb;
BEGIN
 SELECT tc.tenant_id,w.id INTO scope,employee FROM public.tenant_categories tc JOIN public.tenants t ON t.id=tc.tenant_id AND t.is_active
 JOIN public.workers w ON w.tenant_id=t.id AND w.archived_at IS NULL
 WHERE lower(tc.category)='staffing' LIMIT 1;
 IF scope IS NULL THEN RAISE EXCEPTION 'No eligible Staffing tenant'; END IF;
 -- Existing production tenants have no confirmed edition classification yet.
 -- Enable it only inside this rollback transaction to exercise the feature gate.
 UPDATE public.tenant_categories SET edition_set_at=now() WHERE tenant_id=scope;
 INSERT INTO public.tenant_feature_overrides(tenant_id,feature_key,enabled) VALUES(scope,'timesheets',true)
   ON CONFLICT(tenant_id,feature_key) DO UPDATE SET enabled=true;
 PERFORM set_config('workforce.edit_reason','Client Time production rollback verification 20261228',true);
 INSERT INTO auth.users(id) VALUES(actor),(manager_id),(viewer_id);
 INSERT INTO public.users(id,tenant_id,role,first_name,is_active,must_change_password) VALUES
  (actor,scope,'client_admin','Client Time production rollback verification 20261228',true,false),
  (manager_id,scope,'facility_manager','Client Time production rollback verification 20261228',true,false),
  (viewer_id,scope,'client_portal','Client Time production rollback verification 20261228',true,false);
 INSERT INTO public.user_roles(user_id,tenant_id,role,is_active) VALUES(actor,scope,'client_admin',true),(manager_id,scope,'facility_manager',true),(viewer_id,scope,'client_portal',true);
 INSERT INTO public.clients(id,tenant_id,company_name) VALUES(company,scope,'Client Time production rollback verification 20261228');
 INSERT INTO public.facility(id,tenant_id,client_id,name) VALUES(location_id,scope,company,'Client Time production rollback verification 20261228');
 INSERT INTO public.facility_manager_accounts(tenant_id,user_id,client_id) VALUES(scope,actor,company),(scope,manager_id,company),(scope,viewer_id,company);
 INSERT INTO public.facility_manager_facilities(tenant_id,user_id,client_id,facility_id) VALUES(scope,actor,company,location_id),(scope,manager_id,company,location_id),(scope,viewer_id,company,location_id);
 INSERT INTO public.timesheets(id,tenant_id,worker_id,period_start,period_end) VALUES(sheet,scope,employee,'2098-02-03','2098-02-09');
 INSERT INTO public.employee_timesheet_entries(tenant_id,worker_id,facility_id,work_date,regular_minutes,clock_in,clock_out)
  VALUES(scope,employee,location_id,'2098-02-03',480,'08:00','16:00');
 UPDATE public.timesheets SET status='submitted',submitted_at=now() WHERE tenant_id=scope AND id=sheet;
 SELECT updated_at INTO stamp FROM public.timesheets WHERE tenant_id=scope AND id=sheet;
 result:=public.client_time_portal(actor,scope,'clock-ins','{"start":"2098-02-03","end":"2098-02-09"}');
 IF jsonb_array_length(result->'facilities')<>1 THEN RAISE EXCEPTION 'Clock-ins facility scope failed'; END IF;
 result:=public.client_time_portal(actor,scope,'approvals',jsonb_build_object('start','2098-02-03','end','2098-02-09','status','submitted'));
 IF jsonb_array_length(result->'records')<>1 OR NOT (result->'records'->0->>'can_review')::boolean THEN RAISE EXCEPTION 'Client approval projection failed'; END IF;
 result:=public.client_time_portal(manager_id,scope,'timesheets','{"start":"2098-02-03","end":"2098-02-09"}');
 IF (result->'records'->0->>'can_review')::boolean THEN RAISE EXCEPTION 'Manager default must be view only'; END IF;
 BEGIN
  PERFORM public.client_time_portal(manager_id,scope,'approve',jsonb_build_object('id',sheet,'expectedUpdatedAt',stamp));
  RAISE EXCEPTION 'Unapproved Manager review succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.facility_manager_facilities SET can_approve_timesheets=true WHERE tenant_id=scope AND user_id IN (manager_id,viewer_id);
 result:=public.client_time_portal(manager_id,scope,'timesheets','{"start":"2098-02-03","end":"2098-02-09"}');
 IF NOT (result->'records'->0->>'can_review')::boolean THEN RAISE EXCEPTION 'Explicit Manager approval grant failed'; END IF;
 result:=public.client_time_portal(viewer_id,scope,'timesheets','{"start":"2098-02-03","end":"2098-02-09"}');
 IF result->>'role'<>'client_viewer' OR (result->'records'->0->>'can_review')::boolean THEN RAISE EXCEPTION 'Client must remain view only'; END IF;
 BEGIN
  PERFORM public.client_time_portal(viewer_id,scope,'approve',jsonb_build_object('id',sheet,'expectedUpdatedAt',stamp));
  RAISE EXCEPTION 'Client approval unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.tenant_role_permissions SET can_edit=false WHERE tenant_id=scope AND role_key='client_admin' AND resource_key='client_approvals';
 BEGIN
  PERFORM public.client_time_portal(actor,scope,'approve',jsonb_build_object('id',sheet,'expectedUpdatedAt',stamp));
  RAISE EXCEPTION 'Disabled Client Admin approval unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.tenant_role_permissions SET can_edit=true WHERE tenant_id=scope AND role_key='client_admin' AND resource_key='client_approvals';
 result:=public.client_time_portal(actor,scope,'approve',jsonb_build_object('id',sheet,'expectedUpdatedAt',stamp));
 IF result->>'status'<>'approved' OR NOT EXISTS(SELECT 1 FROM public.timesheet_approvals WHERE tenant_id=scope AND timesheet_id=sheet AND decided_by=actor) THEN RAISE EXCEPTION 'Client approval persistence/audit failed'; END IF;
END $qa$;
ROLLBACK;
SELECT 'Client Admin approval and revocation, Client view-only access, Manager default/explicit grants and approval audit passed; fixtures rolled back' AS verification;
