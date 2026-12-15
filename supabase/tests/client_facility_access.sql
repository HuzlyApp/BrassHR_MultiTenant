-- Fixture writes and simulated identities are rolled back.
BEGIN;
DO $$
DECLARE
  t uuid:=gen_random_uuid(); other_t uuid:=gen_random_uuid();
  admin_id uuid:=gen_random_uuid(); client_user uuid:=gen_random_uuid(); new_client_user uuid:=gen_random_uuid();
  manager_id uuid:=gen_random_uuid(); reader_id uuid:=gen_random_uuid(); recruiter_id uuid:=gen_random_uuid();
  c_a uuid:=gen_random_uuid(); c_b uuid:=gen_random_uuid(); foreign_client uuid:=gen_random_uuid();
  f_a uuid:=gen_random_uuid(); f_b uuid:=gen_random_uuid(); f_c uuid:=gen_random_uuid();
  person_id uuid:=gen_random_uuid(); assignment_id uuid:=gen_random_uuid(); result jsonb; denied boolean; action text;
BEGIN
  INSERT INTO public.tenants(id,name,slug) VALUES(t,'Client isolation test','client-'||t),(other_t,'Other tenant','client-'||other_t);
  INSERT INTO auth.users(id,email) VALUES(admin_id,admin_id||'@example.test'),(client_user,client_user||'@example.test'),(new_client_user,new_client_user||'@example.test'),(manager_id,manager_id||'@example.test'),(reader_id,reader_id||'@example.test'),(recruiter_id,recruiter_id||'@example.test');
  INSERT INTO public.users(id,tenant_id,role,is_active,must_change_password) VALUES
    (admin_id,t,'admin',true,false),(client_user,t,'client_portal',true,false),(new_client_user,t,'client_portal',true,false),
    (manager_id,t,'facility_manager',true,false),(reader_id,t,'hr',true,false),(recruiter_id,t,'client',true,false)
    ON CONFLICT(id) DO UPDATE SET tenant_id=excluded.tenant_id,role=excluded.role,is_active=true,must_change_password=false;
  INSERT INTO public.user_roles(user_id,tenant_id,role,is_active) VALUES
    (admin_id,t,'admin',true),(client_user,t,'client_portal',true),(new_client_user,t,'client_portal',true),
    (manager_id,t,'facility_manager',true),(reader_id,t,'hr',true),(recruiter_id,t,'client',true)
    ON CONFLICT(user_id,tenant_id) DO UPDATE SET role=excluded.role,is_active=true;
  INSERT INTO public.staff_roles(key,label,storage_key,is_admin,is_staff,is_assignable,sort_order)
    VALUES('recruiter','Recruiter','client',false,true,true,20) ON CONFLICT(key) DO NOTHING;
  INSERT INTO public.tenant_role_permissions(tenant_id,role_key,resource_key,can_view,can_edit,can_delete) VALUES
    (t,'admin','organization',true,true,true),(t,'admin','settings_company',true,true,true),
    (t,'hr','organization',true,false,false),(t,'recruiter','organization',true,true,true),(t,'client_portal','organization',true,true,true)
    ON CONFLICT(tenant_id,role_key,resource_key) DO UPDATE SET can_view=excluded.can_view,can_edit=excluded.can_edit,can_delete=excluded.can_delete;
  IF EXISTS(SELECT 1 FROM public.tenant_role_permissions WHERE tenant_id=t AND role_key='client_portal' AND (can_view OR can_edit OR can_delete)) THEN RAISE EXCEPTION 'Client gained internal grants'; END IF;
  INSERT INTO public.clients(id,tenant_id,company_name) VALUES(c_a,t,'Client A'),(c_b,t,'Client B'),(foreign_client,other_t,'Foreign client');
  INSERT INTO public.facility(id,tenant_id,client_id,name,address) VALUES(f_a,t,c_a,'Selected facility','123 Main'),(f_b,t,c_a,'Unselected same-client facility','456 Main'),(f_c,t,c_b,'Other client facility','789 Main');
  INSERT INTO public.worker(id,tenant_id,first_name) VALUES(person_id,t,'Person kept');
  INSERT INTO public.facility_people(id,tenant_id,client_id,facility_id,applicant_id,assigned_by) VALUES(assignment_id,t,c_a,f_a,person_id,admin_id);
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',client_user,'clientId',c_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_a))));
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',manager_id,'clientId',c_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_a,'canManageAssignments',true))));
  result:=public.facility_workspace(client_user,t);
  IF jsonb_array_length(result->'facilities')<>1 OR result->'facilities'->0->>'id'<>f_a::text THEN RAISE EXCEPTION 'Client can see unselected facilities'; END IF;
  IF result->'client'->>'id'<>c_a::text OR result->'people'<>'[]'::jsonb OR result->'managers'<>'[]'::jsonb OR result->'activity'<>'[]'::jsonb THEN RAISE EXCEPTION 'Client response exposed unrelated or person data'; END IF;
  IF (result->'facilities'->0->>'can_manage_assignments')::boolean THEN RAISE EXCEPTION 'Client received write rights'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(client_user,t,f_b); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Client guessed an unassigned same-client facility'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(client_user,other_t); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Client crossed tenants'; END IF;
  FOREACH action IN ARRAY ARRAY['options','assign','unassign','set_access','access','access_options','link_client'] LOOP
    denied:=false; BEGIN PERFORM public.facility_workspace(client_user,t,f_a,action,'{}'); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
    IF NOT denied THEN RAISE EXCEPTION 'Client action allowed: %',action; END IF;
  END LOOP;
  denied:=false; BEGIN PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',client_user,'clientId',c_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_a,'canManageAssignments',true)))); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Client write grants accepted'; END IF;
  PERFORM set_config('request.jwt.claim.sub',client_user::text,true);
  IF public.user_is_tenant_staff(t) THEN RAISE EXCEPTION 'Client qualifies as internal staff'; END IF;
  SET LOCAL ROLE authenticated;
  IF NOT facility_private.is_manager() THEN RAISE EXCEPTION 'Client is outside raw data boundary'; END IF;
  denied:=false; BEGIN PERFORM facility_private.api_guard(); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Client bypassed Data API guard'; END IF;
  IF EXISTS(SELECT 1 FROM public.worker WHERE tenant_id=t) THEN RAISE EXCEPTION 'Client bypassed worker RLS'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(client_user,t); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Browser invoked trusted RPC directly'; END IF;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',recruiter_id::text,true);
  IF NOT public.user_is_tenant_staff(t) OR facility_private.is_manager() THEN RAISE EXCEPTION 'Legacy recruiter role was restricted'; END IF;
  result:=public.facility_workspace(recruiter_id,t);
  IF jsonb_array_length(result->'facilities')<>3 THEN RAISE EXCEPTION 'Legacy recruiter access changed'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(reader_id,t,f_a,'link_client',jsonb_build_object('clientId',c_b,'previousClientId',c_a)); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Read-only staff moved a facility'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(admin_id,t,f_a,'link_client',jsonb_build_object('clientId',foreign_client,'previousClientId',c_a)); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Facility moved to a foreign tenant client'; END IF;
  PERFORM public.facility_workspace(admin_id,t,f_a,'link_client',jsonb_build_object('clientId',c_b,'previousClientId',c_a));
  IF NOT EXISTS(SELECT 1 FROM public.facility_people WHERE id=assignment_id AND tenant_id=t AND client_id=c_b AND applicant_id=person_id) THEN RAISE EXCEPTION 'Moving lost the original people assignment'; END IF;
  IF EXISTS(SELECT 1 FROM public.facility_manager_facilities WHERE tenant_id=t AND facility_id=f_a) THEN RAISE EXCEPTION 'Previous client or manager grants survived moving'; END IF;
  IF jsonb_array_length(public.facility_workspace(client_user,t)->'facilities')<>0 THEN RAISE EXCEPTION 'Previous client can see moved facility'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(admin_id,t,f_a,'link_client',jsonb_build_object('clientId',c_a,'previousClientId',c_a)); EXCEPTION WHEN invalid_parameter_value THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Stale client link overwrote a newer change'; END IF;
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',new_client_user,'clientId',c_b,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_a))));
  PERFORM public.facility_workspace(admin_id,t,f_a,'link_client',jsonb_build_object('clientId',c_b,'previousClientId',c_b));
  IF jsonb_array_length(public.facility_workspace(new_client_user,t)->'facilities')<>1 THEN RAISE EXCEPTION 'New client grant missing or no-op link revoked access'; END IF;
  UPDATE public.user_roles SET is_active=false WHERE user_id=new_client_user AND tenant_id=t;
  IF EXISTS(SELECT 1 FROM public.facility_manager_accounts WHERE user_id=new_client_user AND tenant_id=t) THEN RAISE EXCEPTION 'Suspended Client retains access account'; END IF;
  denied:=false; BEGIN PERFORM public.facility_workspace(new_client_user,t); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Suspended Client still has access'; END IF;
END $$;
ROLLBACK;
