-- Add partial-day time-off columns (all_day, start_time, end_time) to worker_requests
-- so worker-submitted partial-day time-off requests preserve time windows through
-- manager review into worker_time_off.

ALTER TABLE public.worker_requests
  ADD COLUMN IF NOT EXISTS all_day boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS end_time time;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.worker_requests'::regclass
      AND conname = 'worker_requests_partial_times_valid'
  ) THEN
    ALTER TABLE public.worker_requests
      ADD CONSTRAINT worker_requests_partial_times_valid
      CHECK (
        (all_day = true AND start_time IS NULL AND end_time IS NULL)
        OR (all_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assert_worker_request_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.worker WHERE tenant_id = NEW.tenant_id AND id = NEW.worker_id) THEN
    RAISE EXCEPTION 'Worker not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF NEW.facility_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.facility WHERE tenant_id = NEW.tenant_id AND id = NEW.facility_id) THEN
    RAISE EXCEPTION 'Facility not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF NEW.department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.departments WHERE tenant_id = NEW.tenant_id AND id = NEW.department_id) THEN
    RAISE EXCEPTION 'Department not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF NEW.related_shift_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.shifts WHERE tenant_id = NEW.tenant_id AND id = NEW.related_shift_id) THEN
    RAISE EXCEPTION 'Shift not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF NEW.employee_schedule_shift_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.employee_schedule_shifts WHERE tenant_id = NEW.tenant_id AND id = NEW.employee_schedule_shift_id
  ) THEN
    RAISE EXCEPTION 'Schedule shift not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF NEW.target_employee_schedule_shift_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.employee_schedule_shifts WHERE tenant_id = NEW.tenant_id AND id = NEW.target_employee_schedule_shift_id
  ) THEN
    RAISE EXCEPTION 'Target schedule shift not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF NEW.target_worker_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.worker WHERE tenant_id = NEW.tenant_id AND id = NEW.target_worker_id) THEN
    RAISE EXCEPTION 'Target worker not found in tenant' USING ERRCODE = '23503';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'Requests start pending' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('approved', 'rejected')
      OR ROW(
        NEW.tenant_id, NEW.worker_id, NEW.request_type, NEW.start_date, NEW.end_date, NEW.reason, NEW.notes,
        NEW.off_type, NEW.facility_id, NEW.department_id, NEW.related_shift_id, NEW.created_by,
        NEW.employee_schedule_shift_id, NEW.target_worker_id, NEW.target_employee_schedule_shift_id,
        NEW.all_day, NEW.start_time, NEW.end_time
      ) IS DISTINCT FROM ROW(
        OLD.tenant_id, OLD.worker_id, OLD.request_type, OLD.start_date, OLD.end_date, OLD.reason, OLD.notes,
        OLD.off_type, OLD.facility_id, OLD.department_id, OLD.related_shift_id, OLD.created_by,
        OLD.employee_schedule_shift_id, OLD.target_worker_id, OLD.target_employee_schedule_shift_id,
        OLD.all_day, OLD.start_time, OLD.end_time
      ) THEN
      RAISE EXCEPTION 'Only pending requests can be reviewed; request details are immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_worker_request_scope() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_worker_request_scope() TO service_role;

CREATE OR REPLACE FUNCTION public.review_worker_request(
  p_tenant_id uuid,
  p_request_id uuid,
  p_actor_id uuid,
  p_decision text,
  p_notes text DEFAULT NULL
)
RETURNS public.worker_requests
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  r public.worker_requests%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('approved', 'rejected') OR p_decision IS NULL OR char_length(p_notes) > 4000 THEN
    RAISE EXCEPTION 'Invalid review' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.users u
    LEFT JOIN public.user_roles ur ON ur.user_id = u.id AND ur.tenant_id = p_tenant_id
    WHERE u.id = p_actor_id AND u.is_active AND NOT u.must_change_password
      AND (u.god_admin OR (
        (ur.is_active OR (ur.user_id IS NULL AND u.tenant_id = p_tenant_id)) AND EXISTS(
          SELECT 1 FROM public.tenant_roles tr
          JOIN public.tenant_role_permissions rp ON rp.tenant_id = tr.tenant_id AND rp.role_key = tr.role_key
          WHERE tr.tenant_id = p_tenant_id AND rp.tenant_id = p_tenant_id AND rp.resource_key = 'scheduling' AND rp.can_edit
            AND (tr.role_key = coalesce(ur.role, u.role) OR EXISTS(
              SELECT 1 FROM public.staff_roles sr WHERE sr.is_active AND sr.is_staff AND sr.key = tr.role_key
                AND (sr.storage_key = coalesce(ur.role, u.role) OR coalesce(ur.role, u.role) = ANY(sr.aliases))
            ))
        )
      ))
  ) THEN
    RAISE EXCEPTION 'Review permission required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.worker_requests WHERE tenant_id = p_tenant_id AND id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found in tenant' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS(SELECT 1 FROM public.worker WHERE tenant_id = p_tenant_id AND id = r.worker_id AND user_id = p_actor_id) THEN
    RAISE EXCEPTION 'Another reviewer must review this request' USING ERRCODE = '42501';
  END IF;
  IF r.status = p_decision THEN RETURN r; END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'Request already reviewed' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.worker_requests
  SET status = p_decision, reviewed_by = p_actor_id, reviewed_at = now(), review_notes = p_notes
  WHERE tenant_id = p_tenant_id AND id = p_request_id
  RETURNING * INTO r;
  IF p_decision = 'approved' AND r.request_type = 'time_off' THEN
    INSERT INTO public.worker_time_off(
      tenant_id, worker_id, facility_id, off_type, start_date, end_date,
      all_day, start_time, end_time, notes, source_request_id
    )
    VALUES(
      p_tenant_id, r.worker_id, r.facility_id, r.off_type, r.start_date, r.end_date,
      COALESCE(r.all_day, true), r.start_time, r.end_time, r.notes, r.id
    );
  END IF;
  RETURN r;
END;
$$;

REVOKE ALL ON FUNCTION public.review_worker_request(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_worker_request(uuid, uuid, uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
