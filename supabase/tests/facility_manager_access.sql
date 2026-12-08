-- Run after migrations against a disposable database; fixture writes roll back.
BEGIN;
DO $$
<<facility_manager_access>>
DECLARE
  t uuid:=gen_random_uuid(); other_t uuid:=gen_random_uuid();
  admin_id uuid:=gen_random_uuid(); manager_a uuid:=gen_random_uuid(); manager_b uuid:=gen_random_uuid(); no_access uuid:=gen_random_uuid();
  client_a uuid:=gen_random_uuid(); client_b uuid:=gen_random_uuid(); other_client uuid:=gen_random_uuid();
  f_a uuid:=gen_random_uuid(); f_b uuid:=gen_random_uuid(); f_c uuid:=gen_random_uuid(); other_f uuid:=gen_random_uuid();
  applicant uuid:=gen_random_uuid(); employee uuid:=gen_random_uuid(); candidate_employee uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  assignment uuid; result jsonb; failure boolean;
  flow_id uuid:=gen_random_uuid(); job_id uuid:=gen_random_uuid(); application_id uuid:=gen_random_uuid(); instance_id uuid;
BEGIN
  INSERT INTO public.tenants(id,name,slug) VALUES(t,'Facility access test','facility-'||t),(other_t,'Other tenant','facility-'||other_t);
  INSERT INTO auth.users(id,email) VALUES(admin_id,admin_id||'@example.test'),(manager_a,manager_a||'@example.test'),(manager_b,manager_b||'@example.test'),(no_access,no_access||'@example.test');
  INSERT INTO public.users(id,tenant_id,role,is_active,must_change_password) VALUES
    (admin_id,t,'admin',true,false),(manager_a,t,'facility_manager',true,false),(manager_b,t,'facility_manager',true,false),(no_access,t,'facility_manager',true,false)
    ON CONFLICT(id) DO UPDATE SET tenant_id=excluded.tenant_id,role=excluded.role,is_active=true,must_change_password=false;
  INSERT INTO public.user_roles(user_id,tenant_id,role,is_active) VALUES
    (admin_id,t,'admin',true),(manager_a,t,'facility_manager',true),(manager_b,t,'facility_manager',true),(no_access,t,'facility_manager',true)
    ON CONFLICT(user_id,tenant_id) DO UPDATE SET role=excluded.role,is_active=true;
  INSERT INTO public.tenant_roles(tenant_id,role_key,label,description,is_system,is_admin) VALUES(t,'admin','Admin','',true,true) ON CONFLICT DO NOTHING;
  INSERT INTO public.tenant_role_permissions(tenant_id,role_key,resource_key,can_view,can_edit,can_delete) VALUES
    (t,'admin','organization',true,true,true),(t,'admin','settings_company',true,true,true)
    ON CONFLICT(tenant_id,role_key,resource_key) DO UPDATE SET can_view=true,can_edit=true,can_delete=true;
  INSERT INTO public.clients(id,tenant_id,company_name) VALUES(client_a,t,'Client A'),(client_b,t,'Client B'),(other_client,other_t,'Other tenant client');
  INSERT INTO public.facility(id,tenant_id,client_id,name) VALUES
    (f_a,t,client_a,'A'),(f_b,t,client_a,'B'),(f_c,t,client_b,'C'),(other_f,other_t,other_client,'Other tenant');
  INSERT INTO public.worker(id,tenant_id,first_name) VALUES(applicant,t,'Applicant'),(candidate_employee,t,'Worker source'),(outsider,other_t,'Outside tenant');
  -- Live databases enforce the real onboarding prerequisites on worker creation.
  IF to_regclass('public.job_applications') IS NOT NULL THEN
    INSERT INTO public.onboarding_flows(id,tenant_id,name,employment_type) VALUES(flow_id,t,'Facility RLS workflow','W2');
    INSERT INTO public.job_requisitions(id,tenant_id,title,source_type,placement_type,employment_type)
      VALUES(job_id,t,'Facility RLS job','Internal','Internal','W2');
    INSERT INTO public.job_applications(id,tenant_id,worker_id,job_requisition_id,workflow_id)
      VALUES(application_id,t,candidate_employee,job_id,flow_id);
    SELECT wi.id INTO instance_id FROM public.applicant_workflow_instances wi WHERE wi.tenant_id=t AND wi.application_id=facility_manager_access.application_id LIMIT 1;
    IF instance_id IS NULL THEN
      instance_id:=gen_random_uuid();
      INSERT INTO public.applicant_workflow_instances(id,tenant_id,worker_id,application_id,workflow_id,workflow_name,workflow_snapshot,workflow_version)
        VALUES(instance_id,t,candidate_employee,application_id,flow_id,'Facility RLS workflow','{}','1');
    END IF;
    UPDATE public.job_applications SET applicant_workflow_instance_id=instance_id WHERE id=application_id AND tenant_id=t;
    INSERT INTO public.applicant_workflow_step_records(tenant_id,workflow_instance_id,snapshot_step_id,position,title,step_type,phase,status)
      VALUES(t,instance_id,'facility-test-pre',1,'Pre hire','custom_question','pre_hire','completed'),
        (t,instance_id,'facility-test-post',2,'Post hire','custom_question','post_hire','completed') ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO public.workers(id,tenant_id,candidate_id,first_name,worker_type,employment_classification,status,source_job_application_id)
    VALUES(employee,t,candidate_employee,'Employee','w2','employee','new',application_id);
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',manager_a,'clientId',client_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_a))));
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',manager_b,'clientId',client_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_b))));
  PERFORM public.facility_workspace(admin_id,t,f_a,'assign',jsonb_build_object('kind','applicant','personId',applicant));
  PERFORM public.facility_workspace(admin_id,t,f_a,'assign',jsonb_build_object('kind','worker','personId',employee));
  PERFORM public.facility_workspace(admin_id,t,f_a,'assign',jsonb_build_object('kind','applicant','personId',applicant));
  ASSERT (SELECT count(*)=2 FROM public.facility_people WHERE facility_id=f_a), 'Duplicate assignment created';
  result:=public.facility_workspace(manager_a,t);
  ASSERT jsonb_array_length(result->'facilities')=1 AND jsonb_array_length(result->'people')=2, 'Manager A scope/counts incorrect';
  ASSERT (result->'people'->0) ? 'assignment_status' AND NOT ((result->'people'->0) ? 'email') AND NOT ((result->'people'->0) ? 'hourly_rate'), 'Unsafe projection';
  result:=public.facility_workspace(manager_b,t);
  ASSERT jsonb_array_length(result->'facilities')=1 AND jsonb_array_length(result->'people')=0, 'Same-client managers inherited access';
  result:=public.facility_workspace(no_access,t);
  ASSERT jsonb_array_length(result->'facilities')=0 AND jsonb_array_length(result->'people')=0, 'No assignment did not deny access';
  FOREACH assignment IN ARRAY ARRAY[f_b,f_c,other_f] LOOP
    failure:=false;
    BEGIN PERFORM public.facility_workspace(manager_a,t,assignment); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
    ASSERT failure,'Cross-facility/client/tenant access succeeded';
  END LOOP;
  failure:=false;
  BEGIN PERFORM public.facility_workspace(manager_a,other_t); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'Cross-tenant request succeeded';
  failure:=false;
  BEGIN PERFORM public.facility_workspace(manager_a,t,f_a,'assign',jsonb_build_object('kind','applicant','personId',applicant)); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'Read-only manager assigned a person';
  failure:=false;
  BEGIN PERFORM public.facility_workspace(manager_a,t,f_a,'options'); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'Manager enumerated tenant people';
  failure:=false;
  BEGIN PERFORM public.facility_workspace(manager_a,t,NULL,'set_access',jsonb_build_object('userId',manager_a)); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'Manager changed permissions';
  failure:=false;
  BEGIN PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',manager_a,'clientId',client_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_c)))); EXCEPTION WHEN invalid_parameter_value THEN failure:=true; END;
  ASSERT failure,'Cross-client grant succeeded';
  failure:=false;
  BEGIN INSERT INTO public.facility_people(tenant_id,client_id,facility_id,applicant_id) VALUES(t,client_a,f_a,outsider); EXCEPTION WHEN foreign_key_violation THEN failure:=true; END;
  ASSERT failure,'Cross-tenant person FK succeeded';
  failure:=false;
  BEGIN INSERT INTO public.facility_manager_facilities(tenant_id,client_id,facility_id,user_id) VALUES(t,client_a,f_c,manager_a); EXCEPTION WHEN foreign_key_violation THEN failure:=true; END;
  ASSERT failure,'Cross-client facility FK succeeded';
  SELECT id INTO assignment FROM public.facility_people WHERE facility_id=f_a AND applicant_id=applicant;
  PERFORM public.facility_workspace(admin_id,t,f_a,'unassign',jsonb_build_object('assignmentId',assignment));
  result:=public.facility_workspace(manager_a,t);
  ASSERT jsonb_array_length(result->'people')=1 AND jsonb_array_length(result->'activity')=1,'Removed applicant remained in records/activity/counts';
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',manager_a,'clientId',client_a,'facilities',jsonb_build_array(jsonb_build_object('facilityId',f_a,'canManageAssignments',true))));
  ASSERT jsonb_array_length(public.facility_workspace(manager_a,t,f_a,'options')->'people')=1,'Manager options leaked unassigned people';
  failure:=false;
  BEGIN PERFORM public.facility_workspace(manager_a,t,f_a,'assign',jsonb_build_object('kind','applicant','personId',candidate_employee)); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'Manager guessed an unassigned person ID';
  PERFORM public.facility_workspace(manager_a,t,f_a,'unassign',jsonb_build_object('assignmentId',(result->'people'->0->>'id')::uuid));
  ASSERT jsonb_array_length(public.facility_workspace(manager_a,t)->'people')=0,'Explicit mutation grant failed';
  PERFORM public.facility_workspace(admin_id,t,NULL,'set_access',jsonb_build_object('userId',manager_a,'clientId',client_a,'facilities','[]'::jsonb));
  ASSERT jsonb_array_length(public.facility_workspace(manager_a,t)->'facilities')=0,'Facility revocation was stale';
  UPDATE public.user_roles SET is_active=false WHERE user_id=manager_b AND tenant_id=t;
  failure:=false;
  BEGIN PERFORM public.facility_workspace(manager_b,t); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'Disabled membership retained access';
  ASSERT EXISTS(SELECT 1 FROM public.facility_access_events WHERE tenant_id=t AND actor_user_id=admin_id), 'Missing assignment audit';
  ASSERT NOT has_function_privilege('authenticated','public.facility_workspace(uuid,uuid,uuid,text,jsonb)','EXECUTE'),'Browser can supply arbitrary actor';
  ASSERT NOT has_function_privilege('anon','public.facility_workspace(uuid,uuid,uuid,text,jsonb)','EXECUTE'),'Anonymous caller can supply arbitrary actor';
  ASSERT NOT has_table_privilege('authenticated','public.facility_access_events','SELECT'),'Browser can read audit details';
  PERFORM set_config('request.jwt.claim.sub',manager_a::text,true);
  ASSERT NOT public.user_is_tenant_staff(t),'Facility manager inherited tenant-wide staff access';
  EXECUTE 'SET LOCAL ROLE authenticated';
  ASSERT NOT EXISTS(SELECT 1 FROM public.worker),'Existing permissive policy exposed raw applicants';
  ASSERT NOT EXISTS(SELECT 1 FROM storage.objects),'Existing storage policy exposed files';
  EXECUTE 'RESET ROLE';
  failure:=false;
  BEGIN PERFORM facility_private.api_guard(); EXCEPTION WHEN insufficient_privilege THEN failure:=true; END;
  ASSERT failure,'PostgREST security-definer/view bypass guard failed';
  PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
  ASSERT public.user_is_tenant_staff(t),'Internal admin lost tenant staff access';
  PERFORM facility_private.api_guard();
  DELETE FROM public.tenants WHERE id=t;
  ASSERT NOT EXISTS(SELECT 1 FROM public.facility_access_events WHERE tenant_id=t),'Tenant deletion retained audit rows';
END $$;
ROLLBACK;
