
CREATE FUNCTION workforce_private.settings_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; c uuid:=(p_payload->>'client_id')::uuid; f uuid:=(p_payload->>'facility_id')::uuid; u uuid:=(p_payload->>'user_id')::uuid;
BEGIN
 IF r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Tenant administrator required for settings and mappings' USING ERRCODE='42501'; END IF;
 IF p_action='get' THEN
  SELECT jsonb_build_object('timekeeping',(SELECT to_jsonb(t) FROM public.timekeeping_settings t WHERE t.tenant_id=p_tenant),
  'employee_ids',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.payroll_employee_ids WHERE tenant_id=p_tenant ORDER BY provider,employee_id LIMIT 1000)t),
  'earning_codes',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.earnings_code_maps WHERE tenant_id=p_tenant ORDER BY provider,earning_type LIMIT 1000)t),
  'cost_centers',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.cost_center_maps WHERE tenant_id=p_tenant ORDER BY provider,facility_id LIMIT 1000)t)) INTO result; RETURN result;
 ELSIF p_action='timekeeping_save' THEN
  IF p_payload?'timezone' AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_payload->>'timezone') THEN RAISE EXCEPTION 'Invalid IANA time zone' USING ERRCODE='22023'; END IF;
  INSERT INTO public.timekeeping_settings(tenant_id) VALUES(p_tenant) ON CONFLICT(tenant_id) DO NOTHING;
  UPDATE public.timekeeping_settings SET
   weekly_overtime_minutes=coalesce((p_payload->>'weekly_overtime_minutes')::int,weekly_overtime_minutes),
   cancellation_window_hours=coalesce((p_payload->>'cancellation_window_hours')::numeric,cancellation_window_hours),
   cancellation_fee_amount=coalesce((p_payload->>'cancellation_fee_amount')::numeric,cancellation_fee_amount),
   max_shift_minutes=coalesce((p_payload->>'max_shift_minutes')::int,max_shift_minutes),
   allow_worker_callout=coalesce((p_payload->>'allow_worker_callout')::boolean,allow_worker_callout),
   require_client_timesheet_approval=coalesce((p_payload->>'require_client_timesheet_approval')::boolean,require_client_timesheet_approval),
   timezone=coalesce(p_payload->>'timezone',timezone),updated_by=auth.uid()
   WHERE tenant_id=p_tenant RETURNING to_jsonb(timekeeping_settings) INTO result;
 ELSIF p_action='employee_id_save' THEN
  INSERT INTO public.payroll_employee_ids(tenant_id,worker_id,provider,employee_id,updated_by)
  VALUES(p_tenant,(p_payload->>'worker_id')::uuid,btrim(p_payload->>'provider'),btrim(p_payload->>'employee_id'),auth.uid())
  ON CONFLICT(tenant_id,provider,worker_id) DO UPDATE SET employee_id=excluded.employee_id,updated_by=auth.uid()
  RETURNING to_jsonb(payroll_employee_ids) INTO result;
 ELSIF p_action='earning_code_save' THEN
  INSERT INTO public.earnings_code_maps(tenant_id,provider,earning_type,earning_code,updated_by)
  VALUES(p_tenant,btrim(p_payload->>'provider'),p_payload->>'earning_type',btrim(p_payload->>'earning_code'),auth.uid())
  ON CONFLICT(tenant_id,provider,earning_type) DO UPDATE SET earning_code=excluded.earning_code,updated_by=auth.uid()
  RETURNING to_jsonb(earnings_code_maps) INTO result;
 ELSIF p_action='cost_center_save' THEN
  INSERT INTO public.cost_center_maps(tenant_id,provider,facility_id,department_id,cost_center,updated_by)
  VALUES(p_tenant,btrim(p_payload->>'provider'),f,(p_payload->>'department_id')::uuid,btrim(p_payload->>'cost_center'),auth.uid())
  ON CONFLICT(tenant_id,provider,facility_id,department_id) DO UPDATE SET cost_center=excluded.cost_center,updated_by=auth.uid()
  RETURNING to_jsonb(cost_center_maps) INTO result;
 ELSIF p_action IN ('permissions_get','permissions_save') THEN
  IF c IS NULL OR NOT EXISTS(SELECT 1 FROM public.clients WHERE tenant_id=p_tenant AND id=c) THEN RAISE EXCEPTION 'Client not found in tenant' USING ERRCODE='22023'; END IF;
  IF p_action='permissions_get' THEN
   SELECT coalesce(jsonb_agg(t),'[]') INTO result FROM (SELECT * FROM public.client_portal_permissions WHERE tenant_id=p_tenant AND client_id=c ORDER BY user_id LIMIT 500)t;
  ELSE
   IF u IS NULL OR NOT (EXISTS(SELECT 1 FROM public.clients WHERE tenant_id=p_tenant AND id=c AND user_id=u) OR EXISTS(SELECT 1 FROM public.facility_manager_accounts WHERE tenant_id=p_tenant AND client_id=c AND user_id=u)) THEN RAISE EXCEPTION 'User is not a member of this client account' USING ERRCODE='22023'; END IF;
   INSERT INTO public.client_portal_permissions(tenant_id,client_id,user_id,mode,can_manage_shifts,can_approve_assignments,can_flag_workers,can_approve_timesheets,can_download,updated_by)
    VALUES(p_tenant,c,u,p_payload->>'mode',coalesce((p_payload->>'can_manage_shifts')::boolean,false),coalesce((p_payload->>'can_approve_assignments')::boolean,false),
    coalesce((p_payload->>'can_flag_workers')::boolean,false),coalesce((p_payload->>'can_approve_timesheets')::boolean,false),coalesce((p_payload->>'can_download')::boolean,false),auth.uid())
   ON CONFLICT(tenant_id,client_id,user_id) DO UPDATE SET mode=excluded.mode,can_manage_shifts=excluded.can_manage_shifts,can_approve_assignments=excluded.can_approve_assignments,
    can_flag_workers=excluded.can_flag_workers,can_approve_timesheets=excluded.can_approve_timesheets,can_download=excluded.can_download,updated_by=auth.uid()
   RETURNING to_jsonb(client_portal_permissions) INTO result;
  END IF;
 ELSIF p_action='rates_list' THEN
  SELECT coalesce(jsonb_agg(t),'[]') INTO result FROM (SELECT * FROM public.position_rates WHERE tenant_id=p_tenant ORDER BY effective_from DESC,id LIMIT 500)t;
 ELSIF p_action='rate_save' THEN
  IF p_payload?'id' THEN
   UPDATE public.position_rates SET position_title=p_payload->>'position_title',client_id=c,facility_id=f,pay_rate=(p_payload->>'pay_rate')::numeric,
    bill_rate=(p_payload->>'bill_rate')::numeric,effective_from=(p_payload->>'effective_from')::date,effective_to=(p_payload->>'effective_to')::date,updated_by=auth.uid()
    WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid RETURNING to_jsonb(position_rates) INTO result;
  ELSE
   INSERT INTO public.position_rates(tenant_id,position_title,client_id,facility_id,pay_rate,bill_rate,effective_from,effective_to,updated_by)
    VALUES(p_tenant,p_payload->>'position_title',c,f,(p_payload->>'pay_rate')::numeric,(p_payload->>'bill_rate')::numeric,(p_payload->>'effective_from')::date,(p_payload->>'effective_to')::date,auth.uid())
    RETURNING to_jsonb(position_rates) INTO result;
  END IF;
 ELSE RAISE EXCEPTION 'Unknown settings action' USING ERRCODE='22023';
 END IF;
 IF result IS NULL THEN RAISE EXCEPTION 'Record not found in tenant' USING ERRCODE='P0002'; END IF; RETURN result;
END $$;
CREATE FUNCTION public.workforce_settings(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.settings_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_settings(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_settings(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.settings_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.settings_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
;

