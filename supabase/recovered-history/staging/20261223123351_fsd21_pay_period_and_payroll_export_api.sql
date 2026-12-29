
CREATE UNIQUE INDEX export_batches_period_provider_idx ON public.export_batches(tenant_id,pay_period_id,provider);
CREATE FUNCTION workforce_private.payroll_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
  (SELECT employee_id,earning_code,cost_center,work_date,minutes,round(minutes::numeric/60,4) hours,rate,worker_id,facility_id FROM public.export_rows WHERE tenant_id=p_tenant AND batch_id=b.id ORDER BY work_date,employee_id,earning_type LIMIT 20000)x)) INTO result; RETURN result;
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
CREATE FUNCTION public.workforce_payroll(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.payroll_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_payroll(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_payroll(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
;

