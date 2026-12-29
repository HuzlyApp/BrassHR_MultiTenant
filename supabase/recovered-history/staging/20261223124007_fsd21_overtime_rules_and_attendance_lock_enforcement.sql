
ALTER TABLE public.timekeeping_settings ADD COLUMN daily_overtime_minutes integer NOT NULL DEFAULT 480 CHECK(daily_overtime_minutes BETWEEN 60 AND 1440);
CREATE OR REPLACE FUNCTION workforce_private.settings_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
   daily_overtime_minutes=coalesce((p_payload->>'daily_overtime_minutes')::int,daily_overtime_minutes),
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

CREATE FUNCTION workforce_private.recalculate_overtime() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid:=NEW.tenant_id; w uuid:=NEW.worker_id; first_day date:=date_trunc('week',NEW.work_date::timestamp)::date; er record;
 weekly_limit integer; daily_limit integer; used_regular integer:=0; regular_new integer; total integer; old_flag text:=current_setting('workforce.recalculating',true);
BEGIN
 IF old_flag='true' THEN RETURN NULL; END IF;
 SELECT coalesce(ts.weekly_overtime_minutes,2400),coalesce(ts.daily_overtime_minutes,480) INTO weekly_limit,daily_limit FROM public.timekeeping_settings ts WHERE ts.tenant_id=t;
 weekly_limit:=coalesce(weekly_limit,2400); daily_limit:=coalesce(daily_limit,480);
 PERFORM set_config('workforce.recalculating','true',true);
 FOR er IN SELECT en.* FROM public.employee_timesheet_entries en WHERE en.tenant_id=t AND en.worker_id=w AND en.work_date BETWEEN first_day AND first_day+6 ORDER BY en.work_date,en.id FOR UPDATE LOOP
  total:=er.regular_minutes+er.overtime_minutes;
  IF er.attendance_managed THEN
   regular_new:=least(total,daily_limit,greatest(0,weekly_limit-used_regular));
   IF er.regular_minutes<>regular_new OR er.overtime_minutes<>total-regular_new THEN
    UPDATE public.employee_timesheet_entries SET regular_minutes=regular_new,overtime_minutes=total-regular_new WHERE tenant_id=t AND id=er.id;
   END IF;
   used_regular:=used_regular+regular_new;
  ELSE used_regular:=used_regular+er.regular_minutes;
  END IF;
 END LOOP;
 PERFORM set_config('workforce.recalculating',coalesce(old_flag,''),true); RETURN NULL;
END $$;
CREATE TRIGGER zy_fsd21_overtime AFTER INSERT OR UPDATE OF regular_minutes,overtime_minutes ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.recalculate_overtime();
REVOKE ALL ON FUNCTION workforce_private.recalculate_overtime() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION workforce_private.attendance_sheet_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; employee uuid;
BEGIN
 IF TG_OP='DELETE' THEN d:=to_jsonb(OLD); ELSE d:=to_jsonb(NEW); END IF;
 SELECT id INTO employee FROM public.workers WHERE tenant_id=(d->>'tenant_id')::uuid AND candidate_id=(d->>'worker_id')::uuid;
 IF EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=(d->>'tenant_id')::uuid AND s.worker_id=employee AND (d->>'attendance_date')::date BETWEEN s.period_start AND s.period_end AND (s.status IN ('submitted','approved') OR s.locked_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER ab_fsd21_attendance_sheet_guard BEFORE INSERT OR UPDATE OR DELETE ON public.applicant_attendance_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.attendance_sheet_guard();
REVOKE ALL ON FUNCTION workforce_private.attendance_sheet_guard() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
;

