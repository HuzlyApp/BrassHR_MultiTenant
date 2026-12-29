
CREATE FUNCTION workforce_private.client_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; ident uuid:=(p_payload->>'id')::uuid;
 s public.employee_schedule_shifts%ROWTYPE; a public.assignment_approvals%ROWTYPE; f public.facility%ROWTYPE; why text;
BEGIN
 IF p_action='access' THEN
  SELECT coalesce(jsonb_agg(x),'[]') INTO result FROM (
   SELECT fa.id facility_id,fa.client_id,fa.name facility_name,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'shifts') can_manage_shifts,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'assignments') can_approve_assignments,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'flags') can_flag_workers,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'timesheets') can_approve_timesheets,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'download') can_download
   FROM public.facility fa WHERE fa.tenant_id=p_tenant AND fa.archived_at IS NULL AND workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'view')
   ORDER BY fa.name,fa.id LIMIT 500)x; RETURN result;
 ELSIF p_action='approvals' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
   SELECT ap.* FROM public.assignment_approvals ap WHERE ap.tenant_id=p_tenant
    AND (workforce_private.staff_allowed(p_tenant,ap.facility_id) OR workforce_private.client_allowed(p_tenant,ap.client_id,ap.facility_id,'view'))
    ORDER BY ap.created_at DESC,ap.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x; RETURN result;
 ELSIF p_action IN ('flags','dnr','fees') THEN
  IF p_action='flags' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
    SELECT fl.* FROM public.client_shift_flags fl WHERE fl.tenant_id=p_tenant AND (workforce_private.staff_allowed(p_tenant,fl.facility_id) OR workforce_private.client_allowed(p_tenant,fl.client_id,fl.facility_id,'view'))
    ORDER BY fl.created_at DESC,fl.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSIF p_action='dnr' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
    SELECT fl.* FROM public.do_not_return fl WHERE fl.tenant_id=p_tenant
    AND (r IN ('admin','god_admin') OR fl.facility_id IS NOT NULL AND (workforce_private.staff_allowed(p_tenant,fl.facility_id) OR workforce_private.client_allowed(p_tenant,fl.client_id,fl.facility_id,'view')))
    ORDER BY fl.created_at DESC,fl.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
    SELECT fl.* FROM public.cancellation_fees fl WHERE fl.tenant_id=p_tenant
    AND (workforce_private.staff_allowed(p_tenant,fl.facility_id) OR workforce_private.client_allowed(p_tenant,fl.client_id,fl.facility_id,'view'))
    ORDER BY fl.created_at DESC,fl.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF; RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 why:=coalesce(nullif(btrim(p_payload->>'reason'),''),CASE WHEN p_action='approve_assignment' THEN 'Approved by client' END);
 IF why IS NULL OR length(why)>4000 THEN RAISE EXCEPTION 'Reason required (1-4000 characters)' USING ERRCODE='22023'; END IF;
 IF p_action IN ('approve_assignment','decline_assignment') THEN
  SELECT * INTO a FROM public.assignment_approvals WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR workforce_private.client_allowed(p_tenant,a.client_id,a.facility_id,'assignments')) THEN RAISE EXCEPTION 'Assignment approval denied' USING ERRCODE='42501'; END IF;
  IF a.status<>'pending' THEN RAISE EXCEPTION 'Assignment has already been reviewed' USING ERRCODE='22023'; END IF;
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=a.shift_id FOR UPDATE;
  IF s.id IS NULL OR s.cancelled_at IS NOT NULL OR s.version<>a.shift_version OR s.worker_id IS DISTINCT FROM a.worker_id THEN RAISE EXCEPTION 'Assignment changed; request a new approval' USING ERRCODE='40001'; END IF;
  IF p_action='decline_assignment' THEN
   UPDATE public.employee_schedule_shifts SET worker_id=NULL,status='open',confirmed_at=NULL,is_published=false,is_dirty=true,updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=s.id;
  END IF;
  UPDATE public.assignment_approvals SET status=CASE WHEN p_action='approve_assignment' THEN 'approved' ELSE 'declined' END,decided_by=auth.uid(),decided_at=now(),reason=why
   WHERE tenant_id=p_tenant AND id=ident RETURNING to_jsonb(assignment_approvals) INTO result;
 ELSIF p_action='flag' THEN
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=(p_payload->>'shift_id')::uuid;
  SELECT * INTO f FROM public.facility WHERE tenant_id=p_tenant AND id=s.facility_id;
  IF s.worker_id IS NULL OR f.id IS NULL OR NOT (workforce_private.staff_allowed(p_tenant,f.id,true) OR workforce_private.client_allowed(p_tenant,f.client_id,f.id,'flags')) THEN RAISE EXCEPTION 'Worker flag denied' USING ERRCODE='42501'; END IF;
  INSERT INTO public.client_shift_flags(tenant_id,shift_id,worker_id,client_id,facility_id,rating,reason,created_by)
   VALUES(p_tenant,s.id,s.worker_id,f.client_id,f.id,(p_payload->>'rating')::smallint,why,auth.uid())
   RETURNING to_jsonb(client_shift_flags) INTO result;
  IF coalesce((p_payload->>'do_not_return')::boolean,false) THEN
   INSERT INTO public.do_not_return(tenant_id,client_id,facility_id,worker_id,reason,created_by)
   VALUES(p_tenant,f.client_id,f.id,s.worker_id,why,auth.uid())
   ON CONFLICT(tenant_id,client_id,facility_id,worker_id) DO UPDATE SET reason=excluded.reason,active=true,created_by=auth.uid(),reviewed_by=NULL,reviewed_at=NULL;
  END IF;
 ELSIF p_action='review_flag' THEN
  UPDATE public.client_shift_flags SET status=p_payload->>'status',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why
   WHERE tenant_id=p_tenant AND id=ident AND workforce_private.staff_allowed(p_tenant,facility_id,true)
   AND status='pending' AND p_payload->>'status' IN ('reviewed','dismissed') RETURNING to_jsonb(client_shift_flags) INTO result;
 ELSIF p_action='review_fee' THEN
  UPDATE public.cancellation_fees SET status=p_payload->>'status',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why
   WHERE tenant_id=p_tenant AND id=ident AND workforce_private.staff_allowed(p_tenant,facility_id,true)
   AND status='pending' AND p_payload->>'status' IN ('approved','waived') RETURNING to_jsonb(cancellation_fees) INTO result;
 ELSIF p_action='review_dnr' THEN
  UPDATE public.do_not_return SET active=(p_payload->>'active')::boolean,reviewed_by=auth.uid(),reviewed_at=now(),reason=why
   WHERE tenant_id=p_tenant AND id=ident AND (r IN ('admin','god_admin') OR facility_id IS NOT NULL AND workforce_private.staff_allowed(p_tenant,facility_id,true))
   RETURNING to_jsonb(do_not_return) INTO result;
 ELSE RAISE EXCEPTION 'Unknown client action' USING ERRCODE='22023'; END IF;
 IF result IS NULL THEN RAISE EXCEPTION 'Record unavailable, already reviewed, or outside permitted scope' USING ERRCODE='42501'; END IF; RETURN result;
END $$;

CREATE FUNCTION workforce_private.worker_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; w uuid:=(p_payload->>'worker_id')::uuid; s public.employee_schedule_shifts%ROWTYPE;
 ident uuid:=(p_payload->>'id')::uuid; day_row jsonb; date_row jsonb; why text;
BEGIN
 IF p_action IN ('confirm','call_out') THEN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.worker_allowed(p_tenant,s.worker_id) THEN RAISE EXCEPTION 'Shift is not assigned to this worker' USING ERRCODE='42501'; END IF;
  IF NOT s.is_published OR s.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Only published active shifts support worker actions' USING ERRCODE='22023'; END IF;
  IF (p_payload->>'expected_version')::int IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'Shift changed; refresh before responding' USING ERRCODE='40001'; END IF;
  IF (s.work_date+s.end_time+CASE WHEN s.end_time<s.start_time THEN interval '1 day' ELSE interval '0 days' END) AT TIME ZONE s.timezone<=now() THEN RAISE EXCEPTION 'Shift has ended' USING ERRCODE='22023'; END IF;
  IF p_action='confirm' THEN
   IF s.status NOT IN ('unconfirmed','confirmed') THEN RAISE EXCEPTION 'Shift cannot be confirmed in its current state' USING ERRCODE='22023'; END IF;
   UPDATE public.employee_schedule_shifts SET status='confirmed',confirmed_at=coalesce(confirmed_at,now()),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
  ELSE
   why:=workforce_private.reason(p_payload);
   IF NOT coalesce((SELECT allow_worker_callout FROM public.timekeeping_settings WHERE tenant_id=p_tenant),true) THEN RAISE EXCEPTION 'Call-outs are disabled by tenant policy' USING ERRCODE='42501'; END IF;
   UPDATE public.employee_schedule_shifts SET callout_by=worker_id,callout_at=now(),callout_reason=why,worker_id=NULL,status='callout',confirmed_at=NULL,is_dirty=true,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
   UPDATE public.assignment_approvals SET status='superseded',reason='Worker called out',decided_at=now() WHERE tenant_id=p_tenant AND shift_id=s.id AND status='pending';
  END IF;
  RETURN to_jsonb(s)-'rate_per_hour'-'bill_rate_per_hour'-'notes'-'credential_override_reason';
 END IF;
 IF NOT workforce_private.worker_allowed(p_tenant,w) THEN RAISE EXCEPTION 'Worker ownership required' USING ERRCODE='42501'; END IF;
 IF p_action='availability_get' THEN
  SELECT jsonb_build_object('days',(SELECT coalesce(jsonb_agg(d ORDER BY d.weekday),'[]') FROM public.worker_weekly_availability d WHERE d.tenant_id=p_tenant AND d.worker_id=w),
  'unavailable_dates',(SELECT coalesce(jsonb_agg(d ORDER BY d.unavailable_date),'[]') FROM public.worker_unavailable_dates d WHERE d.tenant_id=p_tenant AND d.worker_id=w AND d.unavailable_date>=current_date)) INTO result;
  RETURN result;
 ELSIF p_action='availability_save' THEN
  IF jsonb_typeof(p_payload->'days') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'days')<>7 THEN RAISE EXCEPTION 'Provide seven unique weekdays 0-6' USING ERRCODE='22023'; END IF;
  IF (SELECT count(distinct (value->>'weekday')::int) FROM jsonb_array_elements(p_payload->'days'))<>7 THEN RAISE EXCEPTION 'Weekdays must be unique' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text||w::text,210022));
  DELETE FROM public.worker_weekly_availability WHERE tenant_id=p_tenant AND worker_id=w;
  FOR day_row IN SELECT value FROM jsonb_array_elements(p_payload->'days') LOOP
   INSERT INTO public.worker_weekly_availability(tenant_id,worker_id,weekday,morning,afternoon,evening,overnight)
   VALUES(p_tenant,w,(day_row->>'weekday')::smallint,coalesce((day_row->>'morning')::boolean,false),coalesce((day_row->>'afternoon')::boolean,false),
   coalesce((day_row->>'evening')::boolean,false),coalesce((day_row->>'overnight')::boolean,false));
  END LOOP;
  IF p_payload?'unavailable_dates' THEN
   IF jsonb_typeof(p_payload->'unavailable_dates') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'unavailable_dates')>366 THEN RAISE EXCEPTION 'Provide at most 366 unavailable dates' USING ERRCODE='22023'; END IF;
   DELETE FROM public.worker_unavailable_dates WHERE tenant_id=p_tenant AND worker_id=w AND unavailable_date>=current_date;
   FOR date_row IN SELECT value FROM jsonb_array_elements(p_payload->'unavailable_dates') LOOP
    IF (date_row#>>'{}')::date<current_date OR (date_row#>>'{}')::date>current_date+730 THEN RAISE EXCEPTION 'Unavailable date must be within next two years' USING ERRCODE='22023'; END IF;
    INSERT INTO public.worker_unavailable_dates(tenant_id,worker_id,unavailable_date) VALUES(p_tenant,w,(date_row#>>'{}')::date)
     ON CONFLICT(tenant_id,worker_id,unavailable_date) DO NOTHING;
   END LOOP;
  END IF;
  RETURN workforce_private.worker_api(p_tenant,'availability_get',jsonb_build_object('worker_id',w));
 ELSE RAISE EXCEPTION 'Unknown worker action' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.workforce_client(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.client_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_client(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_client(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.client_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.client_api(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.workforce_worker(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.worker_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_worker(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_worker(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.worker_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.worker_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';;

