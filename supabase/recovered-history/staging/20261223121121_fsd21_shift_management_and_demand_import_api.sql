
CREATE FUNCTION workforce_private.schedule_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.employee_schedule_shifts%ROWTYPE; a public.assignment_approvals%ROWTYPE;
 f public.facility%ROWTYPE; cfg public.timekeeping_settings%ROWTYPE; ident uuid:=(p_payload->>'id')::uuid;
 facility_uuid uuid:=(p_payload->>'facility_id')::uuid; c uuid; why text; prev jsonb; item jsonb; ids uuid[]:='{}'; count_rows integer;
 from_day date; to_day date; start_at timestamptz; cap text; approval_uuid uuid;
BEGIN
 IF p_action IN ('list','export') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date); to_day:=coalesce((p_payload->>'end')::date,from_day+6);
  IF to_day<from_day OR to_day-from_day>93 THEN RAISE EXCEPTION 'Schedule range must be at most 93 days' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.start_time,x.id),'[]') INTO result FROM (
   SELECT sh.id,sh.facility_id,fa.client_id,sh.department_id,sh.worker_id,sh.work_date,sh.start_time,sh.end_time,sh.title,
    sh.status,sh.is_published,sh.confirmed_at,sh.unpaid_break_minutes,sh.version,sh.updated_at,
    fa.name facility_name,w.first_name,w.last_name
    FROM public.employee_schedule_shifts sh LEFT JOIN public.facility fa ON fa.tenant_id=sh.tenant_id AND fa.id=sh.facility_id
    LEFT JOIN public.workers w ON w.tenant_id=sh.tenant_id AND w.id=sh.worker_id
    WHERE sh.tenant_id=p_tenant AND sh.cancelled_at IS NULL AND sh.work_date BETWEEN from_day AND to_day
    AND (facility_uuid IS NULL OR sh.facility_id=facility_uuid)
    AND ((workforce_private.staff_allowed(p_tenant,sh.facility_id) AND (sh.facility_id IS NOT NULL OR r IN ('admin','god_admin')))
    OR (sh.is_published AND workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,CASE WHEN p_action='export' THEN 'download' ELSE 'view' END))
    OR (sh.is_published AND workforce_private.worker_allowed(p_tenant,sh.worker_id)))
    ORDER BY sh.work_date,sh.start_time,sh.id LIMIT 1000 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 IF p_action IN ('create','update','cancel') THEN
  IF p_action='create' THEN
   SELECT * INTO f FROM public.facility WHERE tenant_id=p_tenant AND id=facility_uuid AND archived_at IS NULL;
  ELSE
   SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Shift not found' USING ERRCODE='P0002'; END IF;
   SELECT * INTO f FROM public.facility WHERE tenant_id=p_tenant AND id=s.facility_id AND archived_at IS NULL;
   IF (p_payload->>'expected_version')::int IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'Shift changed; refresh before editing' USING ERRCODE='40001'; END IF;
   IF s.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Shift is already cancelled' USING ERRCODE='22023'; END IF;
   IF facility_uuid IS NOT NULL AND facility_uuid IS DISTINCT FROM s.facility_id THEN RAISE EXCEPTION 'Shift facility cannot be changed through this API' USING ERRCODE='22023'; END IF;
  END IF;
  IF f.id IS NULL OR NOT (workforce_private.staff_allowed(p_tenant,f.id,true) OR workforce_private.client_allowed(p_tenant,f.client_id,f.id,'shifts')) THEN RAISE EXCEPTION 'Shift management denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO cfg FROM public.timekeeping_settings WHERE tenant_id=p_tenant;
  IF p_action='cancel' THEN
   why:=workforce_private.reason(p_payload); prev:=to_jsonb(s);
   start_at:=(s.work_date+s.start_time) AT TIME ZONE s.timezone;
   IF start_at<=now() AND NOT workforce_private.staff_allowed(p_tenant,f.id,true) THEN RAISE EXCEPTION 'Clients cannot cancel shifts after they start' USING ERRCODE='22023'; END IF;
   UPDATE public.employee_schedule_shifts SET cancelled_at=now(),cancelled_by=auth.uid(),cancellation_reason=why,is_published=false,is_dirty=true,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
   IF start_at<=now()+make_interval(secs=>(coalesce(cfg.cancellation_window_hours,24)*3600)::double precision) THEN
    INSERT INTO public.cancellation_fees(tenant_id,shift_id,client_id,facility_id,amount,cancellation_window_hours,reason)
    VALUES(p_tenant,ident,f.client_id,f.id,coalesce(cfg.cancellation_fee_amount,0),coalesce(cfg.cancellation_window_hours,24),why)
    ON CONFLICT(tenant_id,shift_id) DO NOTHING;
   END IF;
   UPDATE public.assignment_approvals SET status='superseded',decided_at=now(),reason='Shift cancelled' WHERE tenant_id=p_tenant AND shift_id=ident AND status='pending';
  ELSE
   IF p_action='create' THEN
    IF (p_payload->>'work_date')::date<current_date THEN RAISE EXCEPTION 'Cannot create a shift in the past' USING ERRCODE='22023'; END IF;
    INSERT INTO public.employee_schedule_shifts(tenant_id,facility_id,department_id,work_date,start_time,end_time,title,unpaid_break_minutes,timezone,status,is_published,is_dirty)
    VALUES(p_tenant,f.id,(p_payload->>'department_id')::uuid,(p_payload->>'work_date')::date,(p_payload->>'start_time')::time,(p_payload->>'end_time')::time,
     btrim(p_payload->>'title'),coalesce((p_payload->>'unpaid_break_minutes')::int,0),coalesce(p_payload->>'timezone',cfg.timezone,'America/New_York'),'open',false,true)
    RETURNING * INTO s;
   ELSE
    IF (s.work_date+s.start_time) AT TIME ZONE s.timezone<=now() AND NOT workforce_private.staff_allowed(p_tenant,f.id,true) THEN RAISE EXCEPTION 'Clients cannot edit shifts after they start' USING ERRCODE='22023'; END IF;
    UPDATE public.employee_schedule_shifts SET work_date=coalesce((p_payload->>'work_date')::date,work_date),
    start_time=coalesce((p_payload->>'start_time')::time,start_time),end_time=coalesce((p_payload->>'end_time')::time,end_time),
    title=coalesce(btrim(p_payload->>'title'),title),unpaid_break_minutes=coalesce((p_payload->>'unpaid_break_minutes')::int,unpaid_break_minutes),
    is_published=false,is_dirty=true,confirmed_at=NULL,status=CASE WHEN worker_id IS NULL THEN 'open' ELSE 'unconfirmed' END,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
    UPDATE public.assignment_approvals SET status='superseded',reason='Shift changed',decided_at=now() WHERE tenant_id=p_tenant AND shift_id=ident AND status='pending';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=s.timezone) OR s.start_time=s.end_time OR s.title IS NULL OR length(btrim(s.title)) NOT BETWEEN 1 AND 120
    OR s.unpaid_break_minutes<0 OR s.unpaid_break_minutes>240 OR
    extract(epoch FROM ((s.end_time-s.start_time)+CASE WHEN s.end_time<s.start_time THEN interval '24 hours' ELSE interval '0 hours' END))/60>coalesce(cfg.max_shift_minutes,960) THEN
    RAISE EXCEPTION 'Invalid shift title, time zone, duration or break' USING ERRCODE='22023'; END IF;
  END IF;
  RETURN to_jsonb(s);
 ELSIF p_action='propose_assignment' THEN
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
  IF NOT FOUND OR s.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,s.facility_id,true) THEN RAISE EXCEPTION 'Assignment proposal denied' USING ERRCODE='42501'; END IF;
  IF s.worker_id IS NULL OR s.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Assign an eligible worker before requesting client approval' USING ERRCODE='22023'; END IF;
  SELECT client_id INTO c FROM public.facility WHERE tenant_id=p_tenant AND id=s.facility_id;
  IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing') THEN RAISE EXCEPTION 'Client approvals require Staffing edition' USING ERRCODE='22023'; END IF;
  INSERT INTO public.assignment_approvals(tenant_id,shift_id,worker_id,client_id,facility_id,proposed_by,shift_version)
   VALUES(p_tenant,s.id,s.worker_id,c,s.facility_id,auth.uid(),s.version)
   RETURNING to_jsonb(assignment_approvals) INTO result; RETURN result;
 ELSIF p_action='demand_import' THEN
  IF NOT workforce_private.staff_allowed(p_tenant,NULL,true) THEN RAISE EXCEPTION 'Demand import denied' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_payload->'rows') IS DISTINCT FROM 'array' OR length(btrim(coalesce(p_payload->>'idempotency_key',''))) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Rows and idempotency_key required' USING ERRCODE='22023'; END IF;
  count_rows:=jsonb_array_length(p_payload->'rows');
  IF count_rows NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Import must contain 1-500 rows' USING ERRCODE='22023'; END IF;
  SELECT to_jsonb(d) INTO result FROM public.demand_imports d WHERE d.tenant_id=p_tenant AND d.idempotency_key=p_payload->>'idempotency_key';
  IF result IS NOT NULL THEN
   IF result->'input_data' IS DISTINCT FROM p_payload->'rows' THEN RAISE EXCEPTION 'Idempotency key reused with different rows' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.employee_schedule_shifts sh WHERE sh.tenant_id=p_tenant AND sh.id=ANY(ARRAY(SELECT jsonb_array_elements_text(result->'shift_ids')::uuid)) AND NOT workforce_private.staff_allowed(p_tenant,sh.facility_id,true)) THEN RAISE EXCEPTION 'Imported facility scope denied' USING ERRCODE='42501'; END IF;
   RETURN result;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_payload->'rows') LOOP
   result:=workforce_private.schedule_api(p_tenant,'create',item); ids:=array_append(ids,(result->>'id')::uuid);
  END LOOP;
  INSERT INTO public.demand_imports(tenant_id,idempotency_key,source_name,row_count,imported_by,shift_ids,input_data)
   VALUES(p_tenant,p_payload->>'idempotency_key',p_payload->>'source_name',count_rows,auth.uid(),ids,p_payload->'rows') RETURNING to_jsonb(demand_imports) INTO result;
  RETURN result;
 ELSE RAISE EXCEPTION 'Unknown scheduling action' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION public.workforce_scheduling(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.schedule_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_scheduling(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_scheduling(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.schedule_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.schedule_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';;

