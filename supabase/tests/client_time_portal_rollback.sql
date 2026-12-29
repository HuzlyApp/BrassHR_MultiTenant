-- Integration check against an existing Staffing tenant and Client Admin.
-- Every fixture, review, and audit insert is rolled back; no email or SMS is sent.
BEGIN;
DO $qa$
DECLARE actor record; manager_id uuid:=gen_random_uuid(); s1 uuid:=gen_random_uuid(); s2 uuid:=gen_random_uuid(); first_day date:=date_trunc('week',date '2098-02-01')::date; stamp timestamptz; r jsonb;
BEGIN
 SELECT a.user_id,a.tenant_id,a.client_id,g.facility_id,w.id worker_id INTO actor
 FROM public.facility_manager_accounts a
 JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.user_id=a.user_id AND g.client_id=a.client_id
 JOIN public.users u ON u.id=a.user_id AND u.is_active
 JOIN public.user_roles m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id AND m.role='client_admin' AND m.is_active
 JOIN public.workers w ON w.tenant_id=a.tenant_id AND w.archived_at IS NULL
 JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id AND c.user_id IS DISTINCT FROM a.user_id
 WHERE facility_private.time_allowed(a.tenant_id,a.user_id,g.facility_id,true) LIMIT 1;
 IF actor.user_id IS NULL THEN RAISE EXCEPTION 'No eligible client/employee for rollback verification'; END IF;
 PERFORM set_config('workforce.edit_reason','Client Time rollback verification 20261228',true);
 INSERT INTO auth.users(id) VALUES(manager_id);
 INSERT INTO public.users(id,tenant_id,role,first_name,is_active,must_change_password)
   VALUES(manager_id,actor.tenant_id,'facility_manager','Client Time rollback verification 20261228',true,false);
 INSERT INTO public.user_roles(user_id,tenant_id,role,is_active) VALUES(manager_id,actor.tenant_id,'facility_manager',true);
 INSERT INTO public.facility_manager_accounts(tenant_id,user_id,client_id) VALUES(actor.tenant_id,manager_id,actor.client_id);
 INSERT INTO public.facility_manager_facilities(tenant_id,user_id,client_id,facility_id)
   VALUES(actor.tenant_id,manager_id,actor.client_id,actor.facility_id);
 INSERT INTO public.timesheets(id,tenant_id,worker_id,period_start,period_end) VALUES(s1,actor.tenant_id,actor.worker_id,first_day,first_day+6);
 INSERT INTO public.employee_timesheet_entries(tenant_id,worker_id,facility_id,work_date,regular_minutes,clock_in,clock_out)
   VALUES(actor.tenant_id,actor.worker_id,actor.facility_id,first_day,480,'08:00','16:00');
 UPDATE public.timesheets SET status='submitted',submitted_at=now() WHERE tenant_id=actor.tenant_id AND id=s1;
 SELECT updated_at INTO stamp FROM public.timesheets WHERE tenant_id=actor.tenant_id AND id=s1;
 r:=public.client_time_portal(manager_id,actor.tenant_id,'timesheets',jsonb_build_object('start',first_day,'end',first_day+6,'id',s1));
 IF jsonb_array_length(r->'records')<>1 OR (r->'records'->0->>'can_review')::boolean THEN RAISE EXCEPTION 'Manager default view verification failed'; END IF;
 BEGIN
   PERFORM public.client_time_portal(manager_id,actor.tenant_id,'approve',jsonb_build_object('id',s1,'expectedUpdatedAt',stamp));
   RAISE EXCEPTION 'Ungrant Manager approval unexpectedly succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 r:=public.client_time_portal(actor.user_id,actor.tenant_id,'approve',jsonb_build_object('id',s1,'expectedUpdatedAt',stamp));
 IF r->>'status'<>'approved' OR NOT EXISTS(SELECT 1 FROM public.timesheet_approvals WHERE tenant_id=actor.tenant_id AND timesheet_id=s1 AND decided_by=actor.user_id) THEN RAISE EXCEPTION 'Client approval audit verification failed'; END IF;
 first_day:=first_day+7;
 INSERT INTO public.timesheets(id,tenant_id,worker_id,period_start,period_end) VALUES(s2,actor.tenant_id,actor.worker_id,first_day,first_day+6);
 INSERT INTO public.employee_timesheet_entries(tenant_id,worker_id,facility_id,work_date,regular_minutes,clock_in,clock_out)
   VALUES(actor.tenant_id,actor.worker_id,actor.facility_id,first_day,480,'08:00','16:00');
 UPDATE public.timesheets SET status='submitted',submitted_at=now() WHERE tenant_id=actor.tenant_id AND id=s2;
 UPDATE public.facility_manager_facilities SET can_approve_timesheets=true WHERE tenant_id=actor.tenant_id AND user_id=manager_id AND facility_id=actor.facility_id;
 SELECT updated_at INTO stamp FROM public.timesheets WHERE tenant_id=actor.tenant_id AND id=s2;
 r:=public.client_time_portal(manager_id,actor.tenant_id,'reject',jsonb_build_object('id',s2,'expectedUpdatedAt',stamp,'notes','Correct clock-out'));
 IF r->>'status'<>'rejected' OR NOT EXISTS(SELECT 1 FROM public.timesheet_approvals WHERE tenant_id=actor.tenant_id AND timesheet_id=s2 AND decided_by=manager_id AND decision='sent_back') THEN RAISE EXCEPTION 'Explicit Manager review verification failed'; END IF;
END $qa$;
ROLLBACK;
SELECT 'Client Admin approval, default Manager denial, explicit Manager rejection and audit passed; fixtures rolled back' AS verification;
