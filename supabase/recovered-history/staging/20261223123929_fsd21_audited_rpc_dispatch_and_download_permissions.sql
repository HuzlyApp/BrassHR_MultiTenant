CREATE OR REPLACE FUNCTION workforce_private.timesheets_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.timesheets%ROWTYPE;
 e public.employee_timesheet_entries%ROWTYPE; a public.applicant_attendance_logs%ROWTYPE;
 emp uuid; candidate uuid; owner_id uuid; entity uuid:=(p_payload->>'id')::uuid;
 why text; prev jsonb; from_day date; to_day date; ci timestamptz; co timestamptz; bs integer;
BEGIN
 IF p_action IN ('list','entries','export') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date-31); to_day:=coalesce((p_payload->>'end')::date,current_date+7);
  IF to_day<from_day OR to_day-from_day>366 THEN RAISE EXCEPTION 'Date range must be at most 366 days' USING ERRCODE='22023'; END IF;
  IF p_action='list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.timesheets t WHERE t.tenant_id=p_tenant AND t.period_start<=to_day AND t.period_end>=from_day
    AND (entity IS NULL OR t.id=entity)
    AND (workforce_private.sheet_allowed(p_tenant,t.id) OR workforce_private.client_sheet_allowed(p_tenant,t.id,'view') OR workforce_private.worker_allowed(p_tenant,t.worker_id))
    ORDER BY t.period_start DESC,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.employee_timesheet_entries t WHERE t.tenant_id=p_tenant AND t.work_date BETWEEN from_day AND to_day
    AND (entity IS NULL OR t.timesheet_id=entity)
    AND (workforce_private.staff_allowed(p_tenant,t.facility_id) AND (t.facility_id IS NOT NULL OR r IN ('admin','god_admin'))
     OR workforce_private.worker_allowed(p_tenant,t.worker_id)
     OR EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=t.facility_id AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,CASE WHEN p_action='export' THEN 'download' ELSE 'view' END)))
    ORDER BY t.work_date,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF;
  RETURN result;
 END IF;
 IF p_action IN ('edit_history','punch_history') THEN
  IF p_action='edit_history' THEN
   IF NOT workforce_private.sheet_allowed(p_tenant,entity) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.timesheet_edit_logs WHERE tenant_id=p_tenant AND timesheet_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  ELSE
   SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity;
   IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.punch_edits WHERE tenant_id=p_tenant AND attendance_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  END IF;
  RETURN result;
 END IF;
 why:=workforce_private.reason(p_payload);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 PERFORM set_config('workforce.edit_reason',why,true);
 IF p_action='edit_entry' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Entry access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM e.updated_at THEN RAISE EXCEPTION 'Entry changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF e.attendance_managed THEN RAISE EXCEPTION 'Edit the source punch for attendance-managed entries' USING ERRCODE='22023'; END IF;
  IF NOT (p_payload ?| ARRAY['regular_minutes','overtime_minutes','break_minutes','clock_in','clock_out']) THEN RAISE EXCEPTION 'No editable fields supplied' USING ERRCODE='22023'; END IF;
  UPDATE public.employee_timesheet_entries SET
   regular_minutes=coalesce((p_payload->>'regular_minutes')::int,regular_minutes),
   overtime_minutes=coalesce((p_payload->>'overtime_minutes')::int,overtime_minutes),
   break_minutes=coalesce((p_payload->>'break_minutes')::int,break_minutes),
   clock_in=CASE WHEN p_payload?'clock_in' THEN (p_payload->>'clock_in')::time ELSE clock_in END,
   clock_out=CASE WHEN p_payload?'clock_out' THEN (p_payload->>'clock_out')::time ELSE clock_out END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO e;
  RETURN to_jsonb(e);
 ELSIF p_action='edit_punch' THEN
  SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM a.updated_at THEN RAISE EXCEPTION 'Punch changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF a.status<>'clocked_out' OR a.break_started_at IS NOT NULL THEN RAISE EXCEPTION 'Close active clock sessions before editing' USING ERRCODE='22023'; END IF;
  ci:=coalesce((p_payload->>'clock_in_at')::timestamptz,a.clock_in_at); co:=coalesce((p_payload->>'clock_out_at')::timestamptz,a.clock_out_at); bs:=coalesce((p_payload->>'break_seconds')::int,a.break_seconds,0);
  IF ci IS NULL OR co IS NULL OR co<=ci OR co-ci>interval '24 hours' OR bs<0 OR bs>extract(epoch FROM(co-ci)) THEN RAISE EXCEPTION 'Invalid punch interval or break' USING ERRCODE='22023'; END IF;
  IF (ci AT TIME ZONE 'America/New_York')::date<>a.attendance_date THEN RAISE EXCEPTION 'Punch edit cannot change attendance date' USING ERRCODE='22023'; END IF;
  UPDATE public.applicant_attendance_logs SET clock_in_at=ci,clock_out_at=co,break_seconds=bs,total_seconds=extract(epoch FROM(co-ci))::int-bs,
   break_intervals=CASE WHEN bs<>coalesce(a.break_seconds,0) THEN '[]'::jsonb ELSE break_intervals END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO a;
  RETURN to_jsonb(a);
 ELSIF p_action IN ('unlock','lock') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
  prev:=to_jsonb(s);
  IF p_action='lock' THEN
   IF s.status<>'approved' THEN RAISE EXCEPTION 'Approve timesheet before locking' USING ERRCODE='22023'; END IF;
   UPDATE public.timesheets SET locked_at=now(),locked_by=auth.uid(),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  ELSE
   UPDATE public.timesheets SET locked_at=NULL,locked_by=NULL,status='draft',submitted_by=NULL,submitted_at=NULL,reviewed_by=NULL,reviewed_at=NULL,review_notes=why,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  END IF;
  INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,actor_id,action,reason,before_data,after_data) VALUES(p_tenant,entity,auth.uid(),p_action,why,prev,to_jsonb(s));
  RETURN to_jsonb(s);
 ELSIF p_action IN ('approve','send_back') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.sheet_allowed(p_tenant,entity,true) OR workforce_private.client_sheet_allowed(p_tenant,entity,'timesheets')) THEN RAISE EXCEPTION 'Timesheet review denied' USING ERRCODE='42501'; END IF;
  IF workforce_private.worker_allowed(p_tenant,s.worker_id) OR s.submitted_by=auth.uid() THEN RAISE EXCEPTION 'Self-approval is forbidden' USING ERRCODE='42501'; END IF;
  IF s.status<>'submitted' OR s.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Timesheet must be submitted and unlocked before review' USING ERRCODE='22023'; END IF;
  prev:=to_jsonb(s);
  UPDATE public.timesheets SET status=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  INSERT INTO public.timesheet_approvals(tenant_id,timesheet_id,client_id,decision,decided_by,reason,snapshot)
   VALUES(p_tenant,entity,CASE WHEN NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN (SELECT fa.client_id FROM public.employee_timesheet_entries er JOIN public.facility fa ON fa.tenant_id=er.tenant_id AND fa.id=er.facility_id WHERE er.tenant_id=p_tenant AND er.timesheet_id=entity ORDER BY er.id LIMIT 1) END,CASE WHEN p_action='approve' THEN 'approved' ELSE 'sent_back' END,auth.uid(),why,prev);
  RETURN to_jsonb(s);
 ELSE RAISE EXCEPTION 'Unknown timesheet action' USING ERRCODE='22023';
 END IF;
END $$;


CREATE FUNCTION workforce_private.dispatch(p_tenant uuid,p_resource text,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb;
BEGIN
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR pg_column_size(p_payload)>524288 THEN RAISE EXCEPTION 'Payload must be a JSON object of at most 512 KB' USING ERRCODE='22023'; END IF;
 CASE p_resource
 WHEN 'scheduling' THEN result:=workforce_private.schedule_api(p_tenant,p_action,p_payload);
 WHEN 'timesheets' THEN result:=workforce_private.timesheets_api(p_tenant,p_action,p_payload);
 WHEN 'settings' THEN result:=workforce_private.settings_api(p_tenant,p_action,p_payload);
 WHEN 'payroll' THEN result:=workforce_private.payroll_api(p_tenant,p_action,p_payload);
 WHEN 'client' THEN result:=workforce_private.client_api(p_tenant,p_action,p_payload);
 WHEN 'worker' THEN result:=workforce_private.worker_api(p_tenant,p_action,p_payload);
 WHEN 'announcements' THEN result:=workforce_private.announcements_api(p_tenant,p_action,p_payload);
 WHEN 'notifications' THEN result:=workforce_private.notifications_api(p_tenant,p_action,p_payload);
 WHEN 'time_exceptions' THEN result:=workforce_private.exceptions_api(p_tenant,p_action,p_payload);
 ELSE RAISE EXCEPTION 'Unknown workforce resource' USING ERRCODE='22023'; END CASE;
 IF p_action NOT IN ('list','entries','export','edit_history','punch_history','get','permissions_get','rates_list','access','approvals','flags','dnr','fees','availability_get','periods','batches','download') THEN
  INSERT INTO public.activity_logs(tenant_id,user_id,action,entity_type,entity_id,details)
  VALUES(p_tenant,auth.uid(),'workforce.'||p_resource||'.'||p_action,'workforce',(result->>'id')::uuid,
   jsonb_strip_nulls(jsonb_build_object('resource',p_resource,'action',p_action,'reason',p_payload->>'reason')));
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION workforce_private.dispatch(uuid,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.dispatch(uuid,text,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.workforce_scheduling(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'scheduling',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.schedule_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_timesheets(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'timesheets',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.timesheets_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_settings(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'settings',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.settings_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_payroll(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'payroll',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_client(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'client',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.client_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_worker(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'worker',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.worker_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_announcements(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'announcements',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.announcements_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_notifications(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'notifications',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.notifications_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_time_exceptions(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'time_exceptions',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.exceptions_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION workforce_private.rate_overlap_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.tenant_id::text,210021));
 IF EXISTS(SELECT 1 FROM public.position_rates pr WHERE pr.tenant_id=NEW.tenant_id AND pr.id IS DISTINCT FROM NEW.id
 AND lower(btrim(pr.position_title))=lower(btrim(NEW.position_title)) AND pr.facility_id IS NOT DISTINCT FROM NEW.facility_id AND pr.client_id IS NOT DISTINCT FROM NEW.client_id
 AND daterange(pr.effective_from,pr.effective_to,'[]') && daterange(NEW.effective_from,NEW.effective_to,'[]')) THEN
  RAISE EXCEPTION 'Position rate effective dates overlap for this scope' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aa_fsd21_rate_overlap BEFORE INSERT OR UPDATE ON public.position_rates FOR EACH ROW EXECUTE FUNCTION workforce_private.rate_overlap_guard();
REVOKE ALL ON FUNCTION workforce_private.rate_overlap_guard() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';;

