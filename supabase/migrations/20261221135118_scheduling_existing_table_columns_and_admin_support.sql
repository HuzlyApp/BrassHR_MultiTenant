-- Scheduling existing-table columns and admin support (FSD v2.0).
-- Existing live tables keep their current meaning:
--   worker_availability = live presence
--   shift_templates = legacy staffing serializer
--   facility_monthly_budgets = monthly client budgets
-- FSD weekly availability, schedule templates, weekly budgets, publish, and swap/drop
-- are added without overloading those tables.

-- ---------------------------------------------------------------------------
-- employee_schedule_shifts: publish, dirty, group, series, timezone, version
-- ---------------------------------------------------------------------------
ALTER TABLE public.employee_schedule_shifts
  ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_dirty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS group_id uuid,
  ADD COLUMN IF NOT EXISTS series_id uuid,
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/New_York',
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

UPDATE public.employee_schedule_shifts
SET is_published = true,
    is_dirty = false,
    version = GREATEST(COALESCE(version, 1), 1)
WHERE is_published IS DISTINCT FROM true
   OR is_dirty IS DISTINCT FROM false
   OR version IS NULL
   OR version < 1;

ALTER TABLE public.employee_schedule_shifts
  ALTER COLUMN is_published SET DEFAULT false,
  ALTER COLUMN is_dirty SET DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_version_positive'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_version_positive CHECK (version >= 1);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_timezone_not_empty'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_timezone_not_empty
      CHECK (char_length(btrim(timezone)) BETWEEN 1 AND 64);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS employee_schedule_shifts_tenant_dirty_idx
  ON public.employee_schedule_shifts (tenant_id, is_dirty)
  WHERE is_dirty = true;

CREATE INDEX IF NOT EXISTS employee_schedule_shifts_group_id_idx
  ON public.employee_schedule_shifts (group_id)
  WHERE group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS employee_schedule_shifts_series_id_idx
  ON public.employee_schedule_shifts (series_id)
  WHERE series_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.bump_employee_schedule_shift_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.version := COALESCE(OLD.version, 1) + 1;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bump_employee_schedule_shift_version() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bump_employee_schedule_shift_version() TO service_role;

DROP TRIGGER IF EXISTS trg_employee_schedule_shifts_bump_version ON public.employee_schedule_shifts;
CREATE TRIGGER trg_employee_schedule_shifts_bump_version
  BEFORE UPDATE ON public.employee_schedule_shifts
  FOR EACH ROW
  EXECUTE FUNCTION public.bump_employee_schedule_shift_version();

COMMENT ON COLUMN public.employee_schedule_shifts.is_published IS
  'Workers and client portals only see published shifts. Existing rows were backfilled published.';
COMMENT ON COLUMN public.employee_schedule_shifts.is_dirty IS
  'True when the shift has unpublished scheduler changes.';

-- ---------------------------------------------------------------------------
-- facility: IANA timezone and weekly budget cache
-- ---------------------------------------------------------------------------
ALTER TABLE public.facility
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/New_York',
  ADD COLUMN IF NOT EXISTS weekly_budget_amount numeric(14, 2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'facility_weekly_budget_nonnegative'
      AND conrelid = 'public.facility'::regclass
  ) THEN
    ALTER TABLE public.facility
      ADD CONSTRAINT facility_weekly_budget_nonnegative
      CHECK (weekly_budget_amount IS NULL OR weekly_budget_amount >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'facility_timezone_not_empty'
      AND conrelid = 'public.facility'::regclass
  ) THEN
    ALTER TABLE public.facility
      ADD CONSTRAINT facility_timezone_not_empty
      CHECK (char_length(btrim(timezone)) BETWEEN 1 AND 64);
  END IF;
END $$;

COMMENT ON COLUMN public.facility.timezone IS
  'IANA time zone for this location. Shift times are wall-clock in this zone.';
COMMENT ON COLUMN public.facility.weekly_budget_amount IS
  'Cached current weekly labor budget for the scheduler. Per-week overrides live in facility_weekly_budgets.';

-- ---------------------------------------------------------------------------
-- workers / worker: hours, reliability, attendance, primary position
-- ---------------------------------------------------------------------------
ALTER TABLE public.workers
  ADD COLUMN IF NOT EXISTS max_hours_per_week numeric(5, 2) NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS reliability_score integer NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS attendance_score integer NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS primary_position text;

UPDATE public.workers
SET primary_position = COALESCE(NULLIF(btrim(primary_position), ''), NULLIF(btrim(job_role), ''))
WHERE primary_position IS NULL OR btrim(primary_position) = '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'workers_max_hours_range'
      AND conrelid = 'public.workers'::regclass
  ) THEN
    ALTER TABLE public.workers
      ADD CONSTRAINT workers_max_hours_range
      CHECK (max_hours_per_week >= 8 AND max_hours_per_week <= 60);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'workers_reliability_score_range'
      AND conrelid = 'public.workers'::regclass
  ) THEN
    ALTER TABLE public.workers
      ADD CONSTRAINT workers_reliability_score_range
      CHECK (reliability_score >= 0 AND reliability_score <= 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'workers_attendance_score_range'
      AND conrelid = 'public.workers'::regclass
  ) THEN
    ALTER TABLE public.workers
      ADD CONSTRAINT workers_attendance_score_range
      CHECK (attendance_score >= 0 AND attendance_score <= 100);
  END IF;
END $$;

ALTER TABLE public.worker
  ADD COLUMN IF NOT EXISTS max_hours_per_week numeric(5, 2) NOT NULL DEFAULT 40,
  ADD COLUMN IF NOT EXISTS reliability_score integer NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS attendance_score integer NOT NULL DEFAULT 80,
  ADD COLUMN IF NOT EXISTS primary_position text;

UPDATE public.worker
SET primary_position = COALESCE(NULLIF(btrim(primary_position), ''), NULLIF(btrim(job_role), ''))
WHERE primary_position IS NULL OR btrim(primary_position) = '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'worker_max_hours_range'
      AND conrelid = 'public.worker'::regclass
  ) THEN
    ALTER TABLE public.worker
      ADD CONSTRAINT worker_max_hours_range
      CHECK (max_hours_per_week >= 8 AND max_hours_per_week <= 60);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'worker_reliability_score_range'
      AND conrelid = 'public.worker'::regclass
  ) THEN
    ALTER TABLE public.worker
      ADD CONSTRAINT worker_reliability_score_range
      CHECK (reliability_score >= 0 AND reliability_score <= 100);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'worker_attendance_score_range'
      AND conrelid = 'public.worker'::regclass
  ) THEN
    ALTER TABLE public.worker
      ADD CONSTRAINT worker_attendance_score_range
      CHECK (attendance_score >= 0 AND attendance_score <= 100);
  END IF;
END $$;

COMMENT ON TABLE public.worker_availability IS
  'Live worker presence and last known coordinates. Weekly scheduling availability is stored in worker_weekly_availability.';
COMMENT ON TABLE public.shift_templates IS
  'Legacy staffing shift serializer. FSD week schedule templates live in schedule_templates.';
COMMENT ON TABLE public.facility_monthly_budgets IS
  'Monthly client facility budgets. Scheduler weekly location budgets live on facility.weekly_budget_amount and facility_weekly_budgets.';

-- ---------------------------------------------------------------------------
-- worker_requests: swap and drop plus employee-schedule shift link
-- related_shift_id still points at legacy public.shifts.
-- ---------------------------------------------------------------------------
ALTER TABLE public.worker_requests
  ADD COLUMN IF NOT EXISTS employee_schedule_shift_id uuid REFERENCES public.employee_schedule_shifts (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS target_worker_id uuid REFERENCES public.worker (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS target_employee_schedule_shift_id uuid REFERENCES public.employee_schedule_shifts (id) ON DELETE SET NULL;

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.worker_requests'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%request_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.worker_requests DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.worker_requests
  ADD CONSTRAINT worker_requests_request_type_check
  CHECK (request_type IN ('time_off', 'schedule_change', 'time_adjustment', 'other', 'swap', 'drop'));

ALTER TABLE public.worker_requests
  ADD CONSTRAINT worker_requests_off_type_by_kind
  CHECK (
    (request_type = 'time_off' AND off_type IS NOT NULL)
    OR (request_type <> 'time_off' AND off_type IS NULL)
  );

ALTER TABLE public.worker_requests
  ADD CONSTRAINT worker_requests_swap_drop_shift
  CHECK (
    (request_type NOT IN ('swap', 'drop'))
    OR (employee_schedule_shift_id IS NOT NULL)
  );

ALTER TABLE public.worker_requests
  ADD CONSTRAINT worker_requests_swap_target
  CHECK (
    request_type <> 'swap'
    OR (target_worker_id IS NOT NULL AND target_employee_schedule_shift_id IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS worker_requests_employee_schedule_shift_idx
  ON public.worker_requests (employee_schedule_shift_id)
  WHERE employee_schedule_shift_id IS NOT NULL;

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
        NEW.employee_schedule_shift_id, NEW.target_worker_id, NEW.target_employee_schedule_shift_id
      ) IS DISTINCT FROM ROW(
        OLD.tenant_id, OLD.worker_id, OLD.request_type, OLD.start_date, OLD.end_date, OLD.reason, OLD.notes,
        OLD.off_type, OLD.facility_id, OLD.department_id, OLD.related_shift_id, OLD.created_by,
        OLD.employee_schedule_shift_id, OLD.target_worker_id, OLD.target_employee_schedule_shift_id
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

-- ---------------------------------------------------------------------------
-- Companion tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.facility_weekly_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  facility_id uuid NOT NULL REFERENCES public.facility (id) ON DELETE CASCADE,
  week_start date NOT NULL,
  amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, facility_id, week_start)
);

CREATE TABLE IF NOT EXISTS public.worker_weekly_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  morning boolean NOT NULL DEFAULT true,
  afternoon boolean NOT NULL DEFAULT true,
  evening boolean NOT NULL DEFAULT true,
  overnight boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, worker_id, weekday)
);

CREATE TABLE IF NOT EXISTS public.worker_unavailable_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  unavailable_date date NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, worker_id, unavailable_date)
);

CREATE TABLE IF NOT EXISTS public.schedule_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  scope_weeks smallint NOT NULL DEFAULT 1 CHECK (scope_weeks IN (1, 2)),
  keep_workers boolean NOT NULL DEFAULT false,
  facility_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  department_id uuid REFERENCES public.departments (id) ON DELETE SET NULL,
  last_used_at timestamptz,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_templates_name_not_empty CHECK (char_length(btrim(name)) BETWEEN 1 AND 120)
);

CREATE TABLE IF NOT EXISTS public.schedule_template_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.schedule_templates (id) ON DELETE CASCADE,
  day_offset smallint NOT NULL CHECK (day_offset BETWEEN 0 AND 13),
  facility_id uuid REFERENCES public.facility (id) ON DELETE SET NULL,
  department_id uuid REFERENCES public.departments (id) ON DELETE SET NULL,
  title text NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  unpaid_break_minutes integer NOT NULL DEFAULT 0 CHECK (unpaid_break_minutes >= 0),
  tags text[] NOT NULL DEFAULT '{}'::text[],
  worker_id uuid REFERENCES public.workers (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.schedule_publish_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  scope text NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'location', 'department', 'day')),
  scope_value text,
  change_count integer NOT NULL DEFAULT 0,
  people_notified integer NOT NULL DEFAULT 0,
  notify_push boolean NOT NULL DEFAULT true,
  notify_sms boolean NOT NULL DEFAULT false,
  notify_email boolean NOT NULL DEFAULT true,
  published_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.schedule_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  shift_id uuid REFERENCES public.employee_schedule_shifts (id) ON DELETE SET NULL,
  change_type text NOT NULL CHECK (change_type IN (
    'added', 'assigned', 'unassigned', 'edited', 'removed', 'call_out', 'posted', 'copied', 'cleared'
  )),
  summary text NOT NULL,
  facility_id uuid REFERENCES public.facility (id) ON DELETE SET NULL,
  department_id uuid REFERENCES public.departments (id) ON DELETE SET NULL,
  work_date date,
  actor_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  publish_batch_id uuid REFERENCES public.schedule_publish_batches (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Employment-worker swap/drop for the admin scheduler. worker_requests stays keyed to public.worker.
CREATE TABLE IF NOT EXISTS public.schedule_swap_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  requester_worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  target_worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  requester_shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  target_shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_swap_reason_not_empty CHECK (char_length(btrim(reason)) BETWEEN 1 AND 2000),
  CONSTRAINT schedule_swap_distinct_workers CHECK (requester_worker_id <> target_worker_id),
  CONSTRAINT schedule_swap_distinct_shifts CHECK (requester_shift_id <> target_shift_id)
);

CREATE TABLE IF NOT EXISTS public.schedule_drop_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_drop_reason_not_empty CHECK (char_length(btrim(reason)) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS facility_weekly_budgets_tenant_week_idx
  ON public.facility_weekly_budgets (tenant_id, week_start);
CREATE INDEX IF NOT EXISTS worker_weekly_availability_worker_idx
  ON public.worker_weekly_availability (tenant_id, worker_id);
CREATE INDEX IF NOT EXISTS worker_unavailable_dates_worker_idx
  ON public.worker_unavailable_dates (tenant_id, worker_id, unavailable_date);
CREATE INDEX IF NOT EXISTS schedule_templates_tenant_idx
  ON public.schedule_templates (tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS schedule_template_shifts_template_idx
  ON public.schedule_template_shifts (template_id, day_offset);
CREATE INDEX IF NOT EXISTS schedule_changes_unpublished_idx
  ON public.schedule_changes (tenant_id, created_at DESC)
  WHERE publish_batch_id IS NULL;
CREATE INDEX IF NOT EXISTS schedule_swap_requests_pending_idx
  ON public.schedule_swap_requests (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS schedule_drop_requests_pending_idx
  ON public.schedule_drop_requests (tenant_id, status, created_at DESC);

CREATE OR REPLACE FUNCTION public.assert_schedule_admin_row_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  IF TG_TABLE_NAME = 'facility_weekly_budgets' THEN
    SELECT tenant_id INTO v_tenant FROM public.facility WHERE id = NEW.facility_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Facility does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME IN ('worker_weekly_availability', 'worker_unavailable_dates') THEN
    SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.worker_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME = 'schedule_template_shifts' THEN
    SELECT tenant_id INTO v_tenant FROM public.schedule_templates WHERE id = NEW.template_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Template does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME = 'schedule_swap_requests' THEN
    SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.requester_worker_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME = 'schedule_drop_requests' THEN
    SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.worker_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_schedule_admin_row_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_schedule_admin_row_scope() TO authenticated, service_role;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'facility_weekly_budgets',
    'worker_weekly_availability',
    'worker_unavailable_dates',
    'schedule_templates',
    'schedule_template_shifts',
    'schedule_publish_batches',
    'schedule_changes',
    'schedule_swap_requests',
    'schedule_drop_requests'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_assert_scope ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_assert_scope BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.assert_schedule_admin_row_scope()',
      t, t
    );
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_set_updated_at ON public.%I', t, t);
    IF t NOT IN ('worker_unavailable_dates', 'schedule_template_shifts', 'schedule_publish_batches', 'schedule_changes') THEN
      EXECUTE format(
        'CREATE TRIGGER trg_%I_set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
        t, t
      );
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_select', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))',
      t || '_staff_select', t
    );
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_write', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id))) WITH CHECK ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))',
      t || '_staff_write', t
    );
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
