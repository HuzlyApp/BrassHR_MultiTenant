SET lock_timeout = '5s';
ALTER TABLE public.facility_manager_facilities
  ADD COLUMN IF NOT EXISTS can_approve_timesheets boolean NOT NULL DEFAULT false;

-- Client Admin is the existing client_portal identity. Managers receive no
-- implicit review grant from assignment-management or client-level permissions.
CREATE OR REPLACE FUNCTION facility_private.time_allowed(p_tenant uuid,p_actor uuid,p_facility uuid,p_review boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    LEFT JOIN public.user_roles m ON m.tenant_id=p_tenant AND m.user_id=u.id
    JOIN public.tenants t ON t.id=p_tenant AND t.is_active
    JOIN public.facility_manager_accounts a ON a.tenant_id=p_tenant AND a.user_id=u.id
    JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.user_id=a.user_id AND g.client_id=a.client_id
    JOIN public.facility f ON f.tenant_id=g.tenant_id AND f.client_id=g.client_id AND f.id=g.facility_id AND f.archived_at IS NULL
    JOIN public.clients c ON c.tenant_id=f.tenant_id AND c.id=f.client_id AND c.archived_at IS NULL
    WHERE u.id=p_actor AND u.is_active AND NOT coalesce(u.must_change_password,false)
      AND (m.is_active IS TRUE OR (m.user_id IS NULL AND u.tenant_id=p_tenant))
      AND ((to_jsonb(m)->>'access_expires_at')::timestamptz IS NULL OR (to_jsonb(m)->>'access_expires_at')::timestamptz>now())
      AND coalesce(m.role,CASE WHEN u.tenant_id=p_tenant THEN u.role END) IN ('client_portal','facility_manager')
      AND f.id=p_facility
      AND (NOT p_review OR coalesce(m.role,u.role)='client_portal' OR g.can_approve_timesheets)
      AND EXISTS(SELECT 1 FROM public.tenant_categories tc WHERE tc.tenant_id=p_tenant AND lower(tc.category)='staffing')
      AND EXISTS(SELECT 1 FROM public.tenant_effective_features tf WHERE tf.tenant_id=p_tenant AND tf.feature_key='timesheets' AND tf.enabled)
  );
$$;
REVOKE ALL ON FUNCTION facility_private.time_allowed(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;

-- The deployed workforce client permission function references an older table
-- shape. Time uses current individual grants instead of that obsolete shape.
CREATE OR REPLACE FUNCTION workforce_private.client_sheet_allowed(p_tenant uuid,p_sheet uuid,p_cap text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT p_cap IN ('view','timesheets')
    AND EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
    AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e
      WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet
        AND NOT facility_private.time_allowed(p_tenant,auth.uid(),e.facility_id,p_cap='timesheets'));
$$;
REVOKE ALL ON FUNCTION workforce_private.client_sheet_allowed(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- Preserve the existing transactional access editor and invitation flow.
CREATE OR REPLACE FUNCTION public.facility_workspace_time_access(p_actor uuid,p_tenant uuid,p_facility uuid DEFAULT NULL,p_action text DEFAULT 'view',p_payload jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; target uuid:=(p_payload->>'userId')::uuid; previous_grants jsonb;
BEGIN
  IF p_action='set_access' THEN
    PERFORM 1 FROM public.user_roles WHERE tenant_id=p_tenant AND user_id=target FOR UPDATE;
    SELECT jsonb_object_agg(facility_id::text,can_approve_timesheets) INTO previous_grants
      FROM public.facility_manager_facilities WHERE tenant_id=p_tenant AND user_id=target;
  END IF;
  result:=public.facility_workspace(p_actor,p_tenant,p_facility,p_action,p_payload);
  IF p_action='set_access' THEN
    UPDATE public.facility_manager_facilities g SET can_approve_timesheets=coalesce((v->>'canApproveTimesheets')::boolean,(previous_grants->>(v->>'facilityId'))::boolean,false)
      FROM jsonb_array_elements(p_payload->'facilities') v
      WHERE g.tenant_id=p_tenant AND g.user_id=target AND g.facility_id=(v->>'facilityId')::uuid;
    INSERT INTO public.activity_logs(tenant_id,user_id,action,entity_type,entity_id,details)
      VALUES(p_tenant,p_actor,'client_time.permissions_updated','user',target,jsonb_build_object('facilities',p_payload->'facilities'));
  END IF;
  IF p_action IN ('access','set_access') THEN
    result:=jsonb_set(result,'{facilities}',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'facilityId',g.facility_id,'canManageAssignments',g.can_manage_assignments,'canApproveTimesheets',g.can_approve_timesheets))
      FROM public.facility_manager_facilities g WHERE g.tenant_id=p_tenant AND g.user_id=target),'[]'::jsonb));
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.facility_workspace_time_access(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.facility_workspace_time_access(uuid,uuid,uuid,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.client_time_portal(p_actor uuid,p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE workspace jsonb; facilities jsonb; result jsonb; role_key text;
  start_day date; end_day date; today date:=(now() AT TIME ZONE 'America/New_York')::date;
  filter_facility uuid:=(p_payload->>'facilityId')::uuid; entity uuid:=(p_payload->>'id')::uuid;
  filter_status text:=nullif(p_payload->>'status',''); term text:=lower(coalesce(p_payload->>'search',''));
  page_no integer:=coalesce((p_payload->>'page')::integer,1); page_size integer:=coalesce((p_payload->>'limit')::integer,25);
  sheet public.timesheets%ROWTYPE; desired text; reason text; prior_claims text; prior_sub text;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR pg_column_size(p_payload)>16384
    OR page_no NOT BETWEEN 1 AND 100000 OR page_size NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid Time input' USING ERRCODE='22023';
  END IF;
  IF p_action NOT IN ('clock-ins','timesheets','approvals','approve','reject') THEN
    RAISE EXCEPTION 'Invalid Time action' USING ERRCODE='22023';
  END IF;
  workspace:=public.facility_workspace(p_actor,p_tenant,NULL,'view','{}');
  SELECT coalesce(m.role,CASE WHEN u.tenant_id=p_tenant THEN u.role END) INTO role_key
    FROM public.users u LEFT JOIN public.user_roles m ON m.user_id=u.id AND m.tenant_id=p_tenant WHERE u.id=p_actor;
  IF role_key IS NULL OR role_key NOT IN ('client_portal','facility_manager') THEN
    RAISE EXCEPTION 'Client Time access denied' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing')
    OR NOT EXISTS(SELECT 1 FROM public.tenant_effective_features WHERE tenant_id=p_tenant AND feature_key='timesheets' AND enabled) THEN
    RAISE EXCEPTION 'Client Time unavailable' USING ERRCODE='42501';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,
    'canApprove',facility_private.time_allowed(p_tenant,p_actor,f.id,true)) ORDER BY f.name,f.id),'[]') INTO facilities
    FROM public.facility f WHERE f.tenant_id=p_tenant AND facility_private.time_allowed(p_tenant,p_actor,f.id);
  IF filter_facility IS NOT NULL AND NOT facility_private.time_allowed(p_tenant,p_actor,filter_facility) THEN
    RAISE EXCEPTION 'Facility access denied' USING ERRCODE='42501';
  END IF;

  IF p_action IN ('approve','reject') THEN
    -- Share the existing workforce mutation lock, then lock the records whose
    -- revocation could otherwise race this review. Client IDs never come from JSON.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
    PERFORM 1 FROM public.users WHERE id=p_actor FOR SHARE;
    PERFORM 1 FROM public.user_roles WHERE tenant_id=p_tenant AND user_id=p_actor FOR SHARE;
    PERFORM 1 FROM public.facility_manager_accounts WHERE tenant_id=p_tenant AND user_id=p_actor FOR SHARE;
    PERFORM 1 FROM public.facility_manager_facilities WHERE tenant_id=p_tenant AND user_id=p_actor FOR SHARE;
    PERFORM 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id IN
      (SELECT g.facility_id FROM public.facility_manager_facilities g WHERE g.tenant_id=p_tenant AND g.user_id=p_actor) FOR SHARE;
    PERFORM 1 FROM public.clients c WHERE c.tenant_id=p_tenant AND c.id IN
      (SELECT a.client_id FROM public.facility_manager_accounts a WHERE a.tenant_id=p_tenant AND a.user_id=p_actor) FOR SHARE;
    SELECT * INTO sheet FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=entity)
      OR EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=entity
        AND NOT facility_private.time_allowed(p_tenant,p_actor,e.facility_id,true)) THEN
      RAISE EXCEPTION 'Timesheet review outside approved facilities' USING ERRCODE='42501';
    END IF;
    IF sheet.updated_at IS DISTINCT FROM (p_payload->>'expectedUpdatedAt')::timestamptz THEN
      RAISE EXCEPTION 'Timesheet changed; refresh before review' USING ERRCODE='40001';
    END IF;
    IF sheet.status<>'submitted' OR sheet.locked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Only submitted unlocked timesheets can be reviewed' USING ERRCODE='40001';
    END IF;
    IF sheet.submitted_by=p_actor OR EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c
      ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id WHERE w.tenant_id=p_tenant AND w.id=sheet.worker_id AND c.user_id=p_actor) THEN
      RAISE EXCEPTION 'Self review is forbidden' USING ERRCODE='42501';
    END IF;
    reason:=btrim(coalesce(p_payload->>'notes',CASE WHEN p_action='approve' THEN 'Approved by client' END));
    IF reason IS NULL OR length(reason) NOT BETWEEN 1 AND 4000 THEN
      RAISE EXCEPTION 'Review reason required (1-4000 characters)' USING ERRCODE='22023';
    END IF;
    -- Only this service-role-only adapter may supply the verified server actor.
    -- Reuse the existing workforce review transaction, locks and audit snapshot.
    prior_claims:=current_setting('request.jwt.claims',true); prior_sub:=current_setting('request.jwt.claim.sub',true);
    PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated','is_anonymous',false)::text,true);
    result:=workforce_private.timesheets_api(p_tenant,CASE WHEN p_action='approve' THEN 'approve' ELSE 'send_back' END,
      jsonb_build_object('id',entity,'reason',reason));
    PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
    PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);
    INSERT INTO public.activity_logs(tenant_id,user_id,action,entity_type,entity_id,details)
      VALUES(p_tenant,p_actor,'client_time.'||p_action,'timesheet',entity,jsonb_build_object('reason',reason));
    RETURN jsonb_build_object('id',result->'id','status',result->'status','reviewedAt',result->'reviewed_at');
  END IF;

  start_day:=coalesce((p_payload->>'start')::date,CASE WHEN p_action='clock-ins' THEN today ELSE date_trunc('week',today)::date END);
  end_day:=coalesce((p_payload->>'end')::date,CASE WHEN p_action='clock-ins' THEN start_day ELSE start_day+6 END);
  IF end_day<start_day OR end_day-start_day>366 OR length(term)>200 THEN
    RAISE EXCEPTION 'Invalid Time date range or search' USING ERRCODE='22023';
  END IF;
  IF p_action='clock-ins' THEN
    IF filter_status IS NOT NULL AND filter_status NOT IN ('on_shift','on_break','completed','not_clocked_in') THEN
      RAISE EXCEPTION 'Invalid clock status' USING ERRCODE='22023';
    END IF;
    WITH sessions AS (
      SELECT a.id::text AS id,a.facility_id,f.name AS facility_name,a.worker_id AS candidate_id,
        coalesce(nullif(concat_ws(' ',c.first_name,c.last_name),''),'Unnamed worker') AS worker_name,
        a.attendance_date AS work_date,a.clock_in_at,a.clock_out_at,a.break_started_at,
        coalesce(a.break_seconds,0) AS break_seconds,
        greatest(0,coalesce(a.total_seconds,extract(epoch FROM (coalesce(a.clock_out_at,now())-a.clock_in_at))::integer
          -coalesce(a.break_seconds,0)-CASE WHEN a.break_started_at IS NOT NULL THEN extract(epoch FROM(now()-a.break_started_at))::integer ELSE 0 END)) AS worked_seconds,
        CASE WHEN a.status='clocked_out' THEN 'completed' WHEN a.break_started_at IS NOT NULL THEN 'on_break' ELSE 'on_shift' END AS status
      FROM public.applicant_attendance_logs a
      JOIN public.worker c ON c.tenant_id=a.tenant_id AND c.id=a.worker_id
      JOIN public.facility f ON f.tenant_id=a.tenant_id AND f.id=a.facility_id
      WHERE a.tenant_id=p_tenant AND facility_private.time_allowed(p_tenant,p_actor,a.facility_id)
        AND (a.attendance_date BETWEEN start_day AND end_day OR (a.status='clocked_in' AND a.attendance_date=start_day-1))
      UNION ALL
      SELECT 'shift:'||s.id,s.facility_id,f.name,w.candidate_id,
        coalesce(nullif(concat_ws(' ',w.first_name,w.last_name),''),'Unnamed worker'),s.work_date,
        NULL::timestamptz,NULL::timestamptz,NULL::timestamptz,0,0,'not_clocked_in'
      FROM public.employee_schedule_shifts s JOIN public.workers w ON w.tenant_id=s.tenant_id AND w.id=s.worker_id
      JOIN public.facility f ON f.tenant_id=s.tenant_id AND f.id=s.facility_id
      WHERE s.tenant_id=p_tenant AND s.work_date BETWEEN start_day AND end_day AND s.is_published AND s.cancelled_at IS NULL
        AND facility_private.time_allowed(p_tenant,p_actor,s.facility_id)
        AND NOT EXISTS(SELECT 1 FROM public.applicant_attendance_logs a WHERE a.tenant_id=s.tenant_id
          AND a.facility_id=s.facility_id AND (a.shift_id=s.id OR (a.worker_id=w.candidate_id AND a.attendance_date=s.work_date)))
    ), filtered AS (SELECT * FROM sessions WHERE (filter_facility IS NULL OR facility_id=filter_facility)
      AND (term='' OR position(term in lower(worker_name))>0)), selected AS (
      SELECT * FROM filtered WHERE filter_status IS NULL OR status=filter_status)
    SELECT jsonb_build_object('records',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.work_date DESC,r.id) FROM
      (SELECT * FROM selected ORDER BY work_date DESC,id LIMIT page_size OFFSET ((page_no::bigint-1)*page_size)) r),'[]'),
      'total',(SELECT count(*) FROM selected),'summary',jsonb_build_object(
        'onShift',(SELECT count(*) FROM filtered WHERE status='on_shift'),'onBreak',(SELECT count(*) FROM filtered WHERE status='on_break'),
        'completed',(SELECT count(*) FROM filtered WHERE status='completed'),'notClockedIn',(SELECT count(*) FROM filtered WHERE status='not_clocked_in')))
      INTO result;
  ELSE
    IF filter_status IS NOT NULL AND filter_status NOT IN ('draft','submitted','approved','rejected') THEN
      RAISE EXCEPTION 'Invalid timesheet status' USING ERRCODE='22023';
    END IF;
    WITH scoped AS (
      SELECT e.*,t.period_start,t.period_end,t.status,t.updated_at AS sheet_updated_at,t.locked_at,t.submitted_by,
        f.name AS facility_name,coalesce(nullif(concat_ws(' ',w.first_name,w.last_name),''),'Unnamed worker') AS worker_name
      FROM public.employee_timesheet_entries e
      JOIN public.timesheets t ON t.tenant_id=e.tenant_id AND t.id=e.timesheet_id
      JOIN public.workers w ON w.tenant_id=e.tenant_id AND w.id=e.worker_id
      JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
      WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN start_day AND end_day
        AND facility_private.time_allowed(p_tenant,p_actor,e.facility_id)
        AND (filter_facility IS NULL OR e.facility_id=filter_facility) AND (entity IS NULL OR t.id=entity)
    ), grouped AS (
      SELECT timesheet_id,facility_id,facility_name,worker_name,worker_id,period_start,period_end,status,sheet_updated_at,locked_at,submitted_by,
        sum(regular_minutes) AS regular_minutes,sum(overtime_minutes) AS overtime_minutes,sum(break_minutes) AS break_minutes,
        jsonb_agg(jsonb_build_object('id',id,'workDate',work_date,'regularMinutes',regular_minutes,'overtimeMinutes',overtime_minutes,
          'breakMinutes',break_minutes,'clockIn',clock_in,'clockOut',clock_out) ORDER BY work_date,id) AS entries,
        NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries other WHERE other.tenant_id=p_tenant AND other.timesheet_id=scoped.timesheet_id
          AND NOT facility_private.time_allowed(p_tenant,p_actor,other.facility_id,true)) AS full_review_scope
      FROM scoped GROUP BY timesheet_id,facility_id,facility_name,worker_name,worker_id,period_start,period_end,status,sheet_updated_at,locked_at,submitted_by
    ), filtered AS (SELECT *,coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'facilityName',f.name,'workDate',e.work_date,
        'regularMinutes',e.regular_minutes,'overtimeMinutes',e.overtime_minutes,'breakMinutes',e.break_minutes,'clockIn',e.clock_in,'clockOut',e.clock_out)
        ORDER BY e.work_date,e.id) FROM public.employee_timesheet_entries e JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
        WHERE e.tenant_id=p_tenant AND e.timesheet_id=grouped.timesheet_id AND facility_private.time_allowed(p_tenant,p_actor,e.facility_id)),'[]') AS review_entries,
      status='submitted' AND locked_at IS NULL AND full_review_scope AND submitted_by IS DISTINCT FROM p_actor
      AND NOT EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
        WHERE w.tenant_id=p_tenant AND w.id=grouped.worker_id AND c.user_id=p_actor) AS can_review
      FROM grouped WHERE (filter_status IS NULL OR status=filter_status) AND (term='' OR position(term in lower(worker_name))>0))
    SELECT jsonb_build_object('records',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.period_start DESC,r.timesheet_id,r.facility_id) FROM
      (SELECT * FROM filtered ORDER BY period_start DESC,timesheet_id,facility_id LIMIT page_size OFFSET ((page_no::bigint-1)*page_size)) r),'[]'),
      'total',(SELECT count(*) FROM filtered),'summary',jsonb_build_object('regularMinutes',coalesce((SELECT sum(regular_minutes) FROM filtered),0),
      'overtimeMinutes',coalesce((SELECT sum(overtime_minutes) FROM filtered),0),'submitted',(SELECT count(*) FROM filtered WHERE status='submitted'),
      'approved',(SELECT count(*) FROM filtered WHERE status='approved'))) INTO result;
  END IF;
  RETURN result||jsonb_build_object('facilities',facilities,'page',page_no,'limit',page_size,'start',start_day,'end',end_day,
    'role',CASE WHEN role_key='client_portal' THEN 'client_admin' ELSE 'manager' END);
END $$;
REVOKE ALL ON FUNCTION public.client_time_portal(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.client_time_portal(uuid,uuid,text,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
