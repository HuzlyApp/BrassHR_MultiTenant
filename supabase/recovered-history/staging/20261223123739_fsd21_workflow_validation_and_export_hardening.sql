
CREATE UNIQUE INDEX IF NOT EXISTS export_batches_period_provider_idx ON public.export_batches(tenant_id,pay_period_id,provider);
CREATE OR REPLACE FUNCTION workforce_private.payroll_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; p public.pay_periods%ROWTYPE;
 b public.export_batches%ROWTYPE; ident uuid:=(p_payload->>'id')::uuid; provider_name text:=btrim(p_payload->>'provider');
 why text; rows_data jsonb; row_data jsonb; batch_uuid uuid; n integer;
BEGIN
 IF NOT workforce_private.staff_allowed(p_tenant,NULL,p_action NOT IN ('periods','batches','download')) THEN RAISE EXCEPTION 'Payroll permission denied' USING ERRCODE='42501'; END IF;
 IF p_action='periods' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.period_start DESC),'[]') INTO result FROM
   (SELECT * FROM public.pay_periods WHERE tenant_id=p_tenant ORDER BY period_start DESC LIMIT 100)t; RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 IF p_action='period_create' THEN
  IF r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Administrator required to configure pay periods' USING ERRCODE='42501'; END IF;
  IF extract(isodow FROM (p_payload->>'period_start')::date)<>1 OR extract(isodow FROM (p_payload->>'period_end')::date)<>7 THEN RAISE EXCEPTION 'Pay periods must cover complete Monday-Sunday timesheet weeks' USING ERRCODE='22023'; END IF;
  INSERT INTO public.pay_periods(tenant_id,period_start,period_end) VALUES(p_tenant,(p_payload->>'period_start')::date,(p_payload->>'period_end')::date) RETURNING to_jsonb(pay_periods) INTO result; RETURN result;
 END IF;
 IF p_action='download' THEN
  SELECT * INTO b FROM public.export_batches WHERE tenant_id=p_tenant AND id=ident;
  IF NOT FOUND THEN RAISE EXCEPTION 'Export batch not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.export_rows er WHERE er.tenant_id=p_tenant AND er.batch_id=b.id AND (er.facility_id IS NULL AND r NOT IN ('admin','god_admin') OR NOT workforce_private.staff_allowed(p_tenant,er.facility_id))) THEN RAISE EXCEPTION 'Export contains locations outside permitted scope' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('batch',to_jsonb(b),'rows',(SELECT coalesce(jsonb_agg(x ORDER BY x.work_date,x.employee_id,x.earning_type),'[]') FROM
  (SELECT employee_id,earning_code,earning_type,cost_center,work_date,minutes,round(minutes::numeric/60,4) hours,rate,worker_id,facility_id FROM public.export_rows WHERE tenant_id=p_tenant AND batch_id=b.id ORDER BY work_date,employee_id,earning_type LIMIT 20000)x)) INTO result; RETURN result;
 END IF;
 SELECT * INTO p FROM public.pay_periods WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pay period not found' USING ERRCODE='P0002'; END IF;
 IF r NOT IN ('admin','god_admin') AND (
 NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND work_date BETWEEN p.period_start AND p.period_end)
 OR EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end
 AND (e.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR NOT workforce_private.sheet_allowed(p_tenant,e.timesheet_id,true)))) THEN
  RAISE EXCEPTION 'Pay period contains locations outside permitted scope' USING ERRCODE='42501'; END IF;
 IF p_action='batches' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.generated_at DESC),'[]') INTO result FROM
   (SELECT * FROM public.export_batches WHERE tenant_id=p_tenant AND pay_period_id=p.id ORDER BY generated_at DESC LIMIT 100)t; RETURN result;
 ELSIF p_action IN ('period_lock','period_unlock') THEN
  why:=workforce_private.reason(p_payload);
  IF p.status='exported' OR EXISTS(SELECT 1 FROM public.export_batches WHERE tenant_id=p_tenant AND pay_period_id=p.id) THEN RAISE EXCEPTION 'Exported pay periods cannot be reopened or changed' USING ERRCODE='22023'; END IF;
  IF p_action='period_lock' THEN
   IF NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND work_date BETWEEN p.period_start AND p.period_end) THEN RAISE EXCEPTION 'Pay period contains no time entries' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.employee_timesheet_entries e LEFT JOIN public.timesheets s ON s.tenant_id=e.tenant_id AND s.id=e.timesheet_id
    WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end AND
    (s.id IS NULL OR s.status<>'approved' OR s.period_start<p.period_start OR s.period_end>p.period_end OR e.clock_in IS NOT NULL AND e.clock_out IS NULL)) THEN RAISE EXCEPTION 'Approve all complete timesheets before locking the pay period' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.time_exceptions te JOIN public.employee_timesheet_entries e ON e.tenant_id=te.tenant_id AND (e.id=te.entry_id OR te.entry_id IS NULL AND e.worker_id=te.worker_id)
    WHERE te.tenant_id=p_tenant AND te.status='open' AND e.work_date BETWEEN p.period_start AND p.period_end) THEN RAISE EXCEPTION 'Resolve time exceptions before period lock' USING ERRCODE='22023'; END IF;
  END IF;
  UPDATE public.pay_periods SET status=CASE WHEN p_action='period_lock' THEN 'locked' ELSE 'open' END,
   locked_by=CASE WHEN p_action='period_lock' THEN auth.uid() END,locked_at=CASE WHEN p_action='period_lock' THEN now() END,lock_reason=why
   WHERE tenant_id=p_tenant AND id=p.id RETURNING to_jsonb(pay_periods) INTO result; RETURN result;
 ELSIF p_action='generate' THEN
  IF provider_name IS NULL OR length(provider_name) NOT BETWEEN 1 AND 80 OR length(btrim(coalesce(p_payload->>'idempotency_key',''))) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Provider and idempotency_key required' USING ERRCODE='22023'; END IF;
  SELECT * INTO b FROM public.export_batches WHERE tenant_id=p_tenant AND idempotency_key=p_payload->>'idempotency_key';
  IF FOUND THEN
   IF b.pay_period_id<>p.id OR b.provider<>provider_name THEN RAISE EXCEPTION 'Idempotency key reused for another export' USING ERRCODE='22023'; END IF;
   RETURN to_jsonb(b);
  END IF;
  IF p.status<>'locked' THEN RAISE EXCEPTION 'Lock the pay period before export' USING ERRCODE='22023'; END IF;
  IF coalesce((SELECT require_client_timesheet_approval FROM public.timekeeping_settings WHERE tenant_id=p_tenant),false)
   AND EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=p_tenant AND s.period_start>=p.period_start AND s.period_end<=p.period_end
    AND EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=s.id)
    AND NOT EXISTS(SELECT 1 FROM public.timesheet_approvals a WHERE a.tenant_id=p_tenant AND a.timesheet_id=s.id AND a.decision='approved' AND a.client_id IS NOT NULL AND a.snapshot->>'submitted_at'=to_jsonb(s)->>'submitted_at')) THEN RAISE EXCEPTION 'Client timesheet approval required before payroll export' USING ERRCODE='22023'; END IF;
  SELECT jsonb_agg(to_jsonb(q)) INTO rows_data FROM (
   SELECT e.id entry_id,e.timesheet_id,e.worker_id,e.facility_id,e.department_id,e.work_date,
   ei.employee_id,ec.earning_code,k.earning_type,k.minutes,cc.cost_center,
   coalesce(pr.pay_rate,sr.rate,c.hourly_rate) rate
   FROM public.employee_timesheet_entries e JOIN public.timesheets ts ON ts.tenant_id=e.tenant_id AND ts.id=e.timesheet_id AND ts.status='approved'
   JOIN public.workers w ON w.tenant_id=e.tenant_id AND w.id=e.worker_id
   JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
   LEFT JOIN public.facility fa ON fa.tenant_id=e.tenant_id AND fa.id=e.facility_id
   CROSS JOIN LATERAL(VALUES('regular'::text,e.regular_minutes),('overtime'::text,e.overtime_minutes)) k(earning_type,minutes)
   LEFT JOIN public.payroll_employee_ids ei ON ei.tenant_id=p_tenant AND ei.worker_id=e.worker_id AND ei.provider=provider_name
   LEFT JOIN public.earnings_code_maps ec ON ec.tenant_id=p_tenant AND ec.earning_type=k.earning_type AND ec.provider=provider_name
   LEFT JOIN LATERAL(SELECT cm.cost_center FROM public.cost_center_maps cm WHERE cm.tenant_id=p_tenant AND cm.provider=provider_name AND cm.facility_id=e.facility_id AND (cm.department_id IS NULL OR cm.department_id=e.department_id) ORDER BY (cm.department_id IS NOT NULL) DESC LIMIT 1) cc ON true
   LEFT JOIN LATERAL(SELECT rp.pay_rate FROM public.position_rates rp WHERE rp.tenant_id=p_tenant AND lower(rp.position_title)=lower(w.job_role)
    AND (rp.facility_id IS NULL OR rp.facility_id=e.facility_id) AND (rp.client_id IS NULL OR rp.client_id=fa.client_id)
    AND e.work_date>=rp.effective_from AND (rp.effective_to IS NULL OR e.work_date<=rp.effective_to)
    ORDER BY (rp.facility_id IS NOT NULL) DESC,(rp.client_id IS NOT NULL) DESC,rp.effective_from DESC,rp.id LIMIT 1) pr ON true
   LEFT JOIN LATERAL(SELECT CASE WHEN count(distinct sh.rate_per_hour)=1 THEN min(sh.rate_per_hour) END rate FROM public.employee_schedule_shifts sh WHERE sh.tenant_id=p_tenant AND sh.worker_id=e.worker_id AND sh.work_date=e.work_date AND sh.facility_id=e.facility_id AND sh.cancelled_at IS NULL) sr ON true
   WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end AND k.minutes>0
   ORDER BY e.work_date,e.id,k.earning_type LIMIT 20001)q;
  n:=coalesce(jsonb_array_length(rows_data),0);
  IF n=0 OR n>20000 THEN RAISE EXCEPTION 'Export requires 1-20000 earning rows' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(rows_data)x WHERE x->>'employee_id' IS NULL OR x->>'earning_code' IS NULL OR x->>'cost_center' IS NULL OR x->>'rate' IS NULL) THEN
   RAISE EXCEPTION 'Missing employee ID, earnings code, cost center, or pay rate mapping' USING ERRCODE='22023'; END IF;
  INSERT INTO public.export_batches(tenant_id,pay_period_id,provider,idempotency_key,row_count,generated_by)
   VALUES(p_tenant,p.id,provider_name,p_payload->>'idempotency_key',n,auth.uid()) RETURNING * INTO b;
  FOR row_data IN SELECT value FROM jsonb_array_elements(rows_data) LOOP
   INSERT INTO public.export_rows(tenant_id,batch_id,entry_id,timesheet_id,worker_id,facility_id,department_id,employee_id,earning_code,earning_type,cost_center,work_date,minutes,rate)
   VALUES(p_tenant,b.id,(row_data->>'entry_id')::uuid,(row_data->>'timesheet_id')::uuid,(row_data->>'worker_id')::uuid,(row_data->>'facility_id')::uuid,(row_data->>'department_id')::uuid,
   row_data->>'employee_id',row_data->>'earning_code',row_data->>'earning_type',row_data->>'cost_center',(row_data->>'work_date')::date,(row_data->>'minutes')::int,(row_data->>'rate')::numeric);
  END LOOP;
  UPDATE public.pay_periods SET status='exported' WHERE tenant_id=p_tenant AND id=p.id;
  RETURN to_jsonb(b);
 ELSE RAISE EXCEPTION 'Unknown payroll action' USING ERRCODE='22023'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.workforce_payroll(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.payroll_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_payroll(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_payroll(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';

CREATE OR REPLACE FUNCTION workforce_private.require_actor(p_tenant uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN IF r IS NULL THEN RAISE EXCEPTION 'Active authenticated tenant membership required' USING ERRCODE='42501'; END IF; RETURN r; END $$;
CREATE OR REPLACE FUNCTION workforce_private.reason(p_payload jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE r text:=btrim(p_payload->>'reason');
BEGIN IF r IS NULL OR length(r) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Reason is required (1-4000 characters)' USING ERRCODE='22023'; END IF; RETURN r; END $$;
CREATE OR REPLACE FUNCTION workforce_private.client_sheet_allowed(p_tenant uuid,p_sheet uuid,p_cap text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
 AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e LEFT JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
 WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet AND (f.id IS NULL OR NOT workforce_private.client_allowed(p_tenant,f.client_id,f.id,p_cap)));
$$;
CREATE OR REPLACE FUNCTION workforce_private.timesheets_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.timesheets%ROWTYPE;
 e public.employee_timesheet_entries%ROWTYPE; a public.applicant_attendance_logs%ROWTYPE;
 emp uuid; candidate uuid; owner_id uuid; entity uuid:=(p_payload->>'id')::uuid;
 why text; prev jsonb; from_day date; to_day date; ci timestamptz; co timestamptz; bs integer;
BEGIN
 IF p_action IN ('list','entries') THEN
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
     OR EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=t.facility_id AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,'view')))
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
   VALUES(p_tenant,entity,CASE WHEN NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN (SELECT f.client_id FROM public.employee_timesheet_entries e JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id WHERE e.tenant_id=p_tenant AND e.timesheet_id=entity ORDER BY e.id LIMIT 1) END,CASE WHEN p_action='approve' THEN 'approved' ELSE 'sent_back' END,auth.uid(),why,prev);
  RETURN to_jsonb(s);
 ELSE RAISE EXCEPTION 'Unknown timesheet action' USING ERRCODE='22023';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.workforce_timesheets(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.timesheets_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.timesheets_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';

CREATE FUNCTION workforce_private.shift_version_and_validation() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE duration_min numeric;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN RAISE EXCEPTION 'Shift tenant is immutable' USING ERRCODE='23514'; END IF;
  NEW.version:=OLD.version+1;
 END IF;
 IF NEW.cancelled_at IS NOT NULL AND NEW.is_published THEN RAISE EXCEPTION 'Cancelled shifts cannot be published' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS NULL THEN RAISE EXCEPTION 'Cancelled shifts cannot be reopened implicitly' USING ERRCODE='23514'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=NEW.timezone) THEN RAISE EXCEPTION 'Invalid shift time zone' USING ERRCODE='23514'; END IF;
 duration_min:=extract(epoch FROM ((NEW.end_time-NEW.start_time)+CASE WHEN NEW.end_time<NEW.start_time THEN interval '24 hours' ELSE interval '0 hours' END))/60;
 IF duration_min<=0 OR NEW.unpaid_break_minutes<0 OR NEW.unpaid_break_minutes>=duration_min THEN RAISE EXCEPTION 'Invalid shift interval or unpaid break' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER zz_fsd21_shift_version BEFORE INSERT OR UPDATE ON public.employee_schedule_shifts FOR EACH ROW EXECUTE FUNCTION workforce_private.shift_version_and_validation();
CREATE FUNCTION workforce_private.entry_minutes_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.regular_minutes+NEW.overtime_minutes+NEW.break_minutes>1440 THEN RAISE EXCEPTION 'Daily minutes exceed 24 hours' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER zz_fsd21_entry_minutes BEFORE INSERT OR UPDATE ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.entry_minutes_guard();
DROP POLICY fsd21_admin_read ON public.client_portal_permissions; CREATE POLICY fsd21_admin_read ON public.client_portal_permissions FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.assignment_approvals; CREATE POLICY fsd21_admin_read ON public.assignment_approvals FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.client_shift_flags; CREATE POLICY fsd21_admin_read ON public.client_shift_flags FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.timesheet_edit_logs; CREATE POLICY fsd21_admin_read ON public.timesheet_edit_logs FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.announcements; CREATE POLICY fsd21_admin_read ON public.announcements FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.cancellation_fees; CREATE POLICY fsd21_admin_read ON public.cancellation_fees FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.do_not_return; CREATE POLICY fsd21_admin_read ON public.do_not_return FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.punch_edits; CREATE POLICY fsd21_admin_read ON public.punch_edits FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.time_exceptions; CREATE POLICY fsd21_admin_read ON public.time_exceptions FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.timesheet_approvals; CREATE POLICY fsd21_admin_read ON public.timesheet_approvals FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.pay_periods; CREATE POLICY fsd21_admin_read ON public.pay_periods FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.export_batches; CREATE POLICY fsd21_admin_read ON public.export_batches FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.export_rows; CREATE POLICY fsd21_admin_read ON public.export_rows FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.payroll_employee_ids; CREATE POLICY fsd21_admin_read ON public.payroll_employee_ids FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.earnings_code_maps; CREATE POLICY fsd21_admin_read ON public.earnings_code_maps FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.cost_center_maps; CREATE POLICY fsd21_admin_read ON public.cost_center_maps FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.timekeeping_settings; CREATE POLICY fsd21_admin_read ON public.timekeeping_settings FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.demand_imports; CREATE POLICY fsd21_admin_read ON public.demand_imports FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.position_rates; CREATE POLICY fsd21_admin_read ON public.position_rates FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
REVOKE ALL ON FUNCTION workforce_private.shift_version_and_validation(),workforce_private.entry_minutes_guard() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';;

