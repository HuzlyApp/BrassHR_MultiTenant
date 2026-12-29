CREATE OR REPLACE FUNCTION workforce_private.actor_role(p_tenant uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE u public.users%ROWTYPE; m public.user_roles%ROWTYPE; v_role text;
BEGIN
 IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RETURN NULL; END IF;
 SELECT * INTO u FROM public.users WHERE id=auth.uid() AND is_active AND NOT must_change_password;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenants WHERE id=p_tenant AND is_active) THEN RETURN NULL; END IF;
 IF u.god_admin THEN RETURN 'god_admin'; END IF;
 SELECT * INTO m FROM public.user_roles WHERE tenant_id=p_tenant AND user_id=u.id;
 IF FOUND THEN
  IF NOT m.is_active OR m.access_expires_at<=now() THEN RETURN NULL; END IF;
  v_role:=m.role;
 ELSE
  IF u.tenant_id IS DISTINCT FROM p_tenant THEN RETURN NULL; END IF;
  v_role:=u.role;
 END IF;
 IF EXISTS(SELECT 1 FROM public.tenant_roles WHERE tenant_id=p_tenant AND tenant_roles.role_key=v_role AND is_admin) THEN RETURN 'admin'; END IF;
 SELECT sr.key INTO v_role FROM public.staff_roles sr WHERE sr.is_active AND (sr.key=v_role OR sr.storage_key=v_role OR v_role=ANY(sr.aliases)) ORDER BY sr.is_admin DESC LIMIT 1;
 RETURN coalesce(v_role,m.role,u.role);
END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.require_actor(p_tenant uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN IF r IS NULL THEN RAISE EXCEPTION 'Active authenticated tenant membership required' USING ERRCODE='42501'; END IF; RETURN r; END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.staff_allowed(p_tenant uuid, p_facility uuid DEFAULT NULL::uuid, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN
 IF r IN ('admin','god_admin') THEN RETURN true; END IF;
 IF r IS NULL OR r NOT IN ('manager','scheduler') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_role_permissions rp WHERE rp.tenant_id=p_tenant AND rp.role_key=r AND rp.resource_key='scheduling' AND rp.can_view AND (NOT p_write OR rp.can_edit)) THEN RETURN false; END IF;
 IF p_facility IS NULL THEN RETURN true; END IF;
 RETURN EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=p_facility AND
 (EXISTS(SELECT 1 FROM public.external_user_scopes s WHERE s.tenant_id=p_tenant AND s.user_id=auth.uid() AND s.scope_type='location' AND s.scope_value=f.id::text)
 OR EXISTS(SELECT 1 FROM public.facility_manager_facilities a WHERE a.tenant_id=p_tenant AND a.user_id=auth.uid() AND a.facility_id=f.id)));
END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.worker_allowed(p_tenant uuid, p_worker uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT workforce_private.actor_role(p_tenant) IS NOT NULL AND EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
 WHERE w.tenant_id=p_tenant AND w.id=p_worker AND c.user_id=auth.uid() AND w.status='active' AND w.archived_at IS NULL);
$function$
;
CREATE OR REPLACE FUNCTION workforce_private.sheet_allowed(p_tenant uuid, p_sheet uuid, p_write boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT coalesce(workforce_private.staff_allowed(p_tenant,NULL,p_write),false) THEN RETURN false; END IF;
 IF workforce_private.actor_role(p_tenant) IN ('admin','god_admin') THEN RETURN EXISTS(SELECT 1 FROM public.timesheets WHERE tenant_id=p_tenant AND id=p_sheet); END IF;
 RETURN EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
 AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet AND (e.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,p_write)));
END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.reason(p_payload jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE r text:=btrim(p_payload->>'reason');
BEGIN IF r IS NULL OR length(r) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Reason is required (1-4000 characters)' USING ERRCODE='22023'; END IF; RETURN r; END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.validate_row_scope()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE d jsonb:=to_jsonb(NEW); pair record; ref_tenant uuid; f_client uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN RAISE EXCEPTION 'Tenant identity is immutable' USING ERRCODE='23514'; END IF;
 FOR pair IN SELECT * FROM (VALUES
 ('client_id','clients'),('facility_id','facility'),('department_id','departments'),('worker_id','workers'),
 ('shift_id','employee_schedule_shifts'),('timesheet_id','timesheets'),('entry_id','employee_timesheet_entries'),
 ('attendance_id','applicant_attendance_logs'),('pay_period_id','pay_periods'),('batch_id','export_batches')) x(k,t)
 LOOP
  IF d->>pair.k IS NOT NULL AND NOT
 (TG_TABLE_NAME='punch_edits' AND pair.k='attendance_id' AND d->'after_data'='{}'::jsonb) THEN
   EXECUTE format('SELECT tenant_id FROM public.%I WHERE id=$1 AND tenant_id=$2',pair.t) INTO ref_tenant USING (d->>pair.k)::uuid,NEW.tenant_id;
   IF ref_tenant IS DISTINCT FROM NEW.tenant_id THEN RAISE EXCEPTION 'Reference % does not belong to tenant',pair.k USING ERRCODE='23503'; END IF;
  END IF;
 END LOOP;
 IF d->>'facility_id' IS NOT NULL AND d->>'client_id' IS NOT NULL THEN
  SELECT client_id INTO f_client FROM public.facility WHERE tenant_id=NEW.tenant_id AND id=(d->>'facility_id')::uuid;
  IF f_client IS DISTINCT FROM (d->>'client_id')::uuid THEN RAISE EXCEPTION 'Facility does not belong to client' USING ERRCODE='23514'; END IF;
 END IF;
 IF d->>'shift_id' IS NOT NULL AND d->>'facility_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.employee_schedule_shifts s WHERE s.tenant_id=NEW.tenant_id AND s.id=(d->>'shift_id')::uuid AND s.facility_id=(d->>'facility_id')::uuid) THEN
  RAISE EXCEPTION 'Shift facility mismatch' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=now();
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.timesheets_api(p_tenant uuid, p_action text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
END $function$
;
