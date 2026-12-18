-- Scheduling schema additions
-- Adds shift confirmation/call-out states, tags, unpaid break minutes, repeat metadata,
-- optional bill rate, and tenant-scoped schedule day notes.

ALTER TABLE public.employee_schedule_shifts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS confirmation_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS callout_by uuid REFERENCES public.workers (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS callout_at timestamptz,
  ADD COLUMN IF NOT EXISTS callout_reason text,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS unpaid_break_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS repeat_rule text,
  ADD COLUMN IF NOT EXISTS bill_rate_per_hour numeric(10, 2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_status_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_status_check
      CHECK (status IN ('open', 'offered', 'unconfirmed', 'confirmed', 'callout'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_unpaid_break_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_unpaid_break_check
      CHECK (unpaid_break_minutes >= 0 AND unpaid_break_minutes <= 240);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_repeat_rule_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_repeat_rule_check
      CHECK (repeat_rule IS NULL OR repeat_rule IN ('Weekly', 'Weekdays', 'Every other week'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_bill_rate_nonnegative'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_bill_rate_nonnegative
      CHECK (bill_rate_per_hour IS NULL OR bill_rate_per_hour >= 0);
  END IF;
END $$;

-- Backfill existing assigned shifts as confirmed so historical schedules stay settled.
UPDATE public.employee_schedule_shifts
SET status = 'confirmed',
    confirmed_at = COALESCE(confirmed_at, updated_at, created_at)
WHERE worker_id IS NOT NULL
  AND status = 'open';

CREATE INDEX IF NOT EXISTS employee_schedule_shifts_tenant_date_status_idx
  ON public.employee_schedule_shifts (tenant_id, work_date, status);

CREATE INDEX IF NOT EXISTS employee_schedule_shifts_callout_by_idx
  ON public.employee_schedule_shifts (callout_by)
  WHERE callout_by IS NOT NULL;

CREATE OR REPLACE FUNCTION public.assert_employee_schedule_shift_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_worker_tenant uuid;
  v_callout_tenant uuid;
  v_facility_tenant uuid;
  v_department_tenant uuid;
BEGIN
  IF NEW.worker_id IS NOT NULL THEN
    SELECT tenant_id
    INTO v_worker_tenant
    FROM public.workers
    WHERE id = NEW.worker_id;

    IF v_worker_tenant IS NULL OR v_worker_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
  END IF;

  IF NEW.callout_by IS NOT NULL THEN
    SELECT tenant_id
    INTO v_callout_tenant
    FROM public.workers
    WHERE id = NEW.callout_by;

    IF v_callout_tenant IS NULL OR v_callout_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Call-out employee does not belong to this organization';
    END IF;
  END IF;

  IF NEW.facility_id IS NOT NULL THEN
    SELECT tenant_id
    INTO v_facility_tenant
    FROM public.facility
    WHERE id = NEW.facility_id;

    IF v_facility_tenant IS NULL OR v_facility_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Facility does not belong to this organization';
    END IF;
  END IF;

  IF NEW.department_id IS NOT NULL THEN
    SELECT tenant_id
    INTO v_department_tenant
    FROM public.departments
    WHERE id = NEW.department_id;

    IF v_department_tenant IS NULL OR v_department_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Department does not belong to this organization';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_employee_schedule_shifts_assert_scope ON public.employee_schedule_shifts;
CREATE TRIGGER trg_employee_schedule_shifts_assert_scope
  BEFORE INSERT OR UPDATE OF tenant_id, worker_id, callout_by, facility_id, department_id
  ON public.employee_schedule_shifts
  FOR EACH ROW
  EXECUTE FUNCTION public.assert_employee_schedule_shift_scope();

-- Tenant-scoped schedule day notes (FSD v2.0 §5.12).
CREATE TABLE IF NOT EXISTS public.schedule_day_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  note_date date NOT NULL,
  facility_id uuid REFERENCES public.facility (id) ON DELETE CASCADE,
  note_text text NOT NULL,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_day_notes_text_valid CHECK (
    char_length(btrim(note_text)) > 0 AND char_length(note_text) <= 500
  )
);

COMMENT ON TABLE public.schedule_day_notes IS
  'Per-day scheduler notes shown on calendar day headers (all locations or one facility).';

CREATE INDEX IF NOT EXISTS schedule_day_notes_tenant_date_idx
  ON public.schedule_day_notes (tenant_id, note_date);

CREATE INDEX IF NOT EXISTS schedule_day_notes_facility_idx
  ON public.schedule_day_notes (facility_id)
  WHERE facility_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS schedule_day_notes_created_by_idx
  ON public.schedule_day_notes (created_by)
  WHERE created_by IS NOT NULL;

CREATE OR REPLACE FUNCTION public.assert_schedule_day_note_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_facility_tenant uuid;
BEGIN
  IF NEW.facility_id IS NOT NULL THEN
    SELECT tenant_id
    INTO v_facility_tenant
    FROM public.facility
    WHERE id = NEW.facility_id;

    IF v_facility_tenant IS NULL OR v_facility_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Facility does not belong to this organization';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_schedule_day_note_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_schedule_day_note_scope() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_schedule_day_notes_assert_scope ON public.schedule_day_notes;
CREATE TRIGGER trg_schedule_day_notes_assert_scope
  BEFORE INSERT OR UPDATE OF tenant_id, facility_id
  ON public.schedule_day_notes
  FOR EACH ROW
  EXECUTE FUNCTION public.assert_schedule_day_note_scope();

DROP TRIGGER IF EXISTS trg_schedule_day_notes_set_updated_at ON public.schedule_day_notes;
CREATE TRIGGER trg_schedule_day_notes_set_updated_at
  BEFORE UPDATE ON public.schedule_day_notes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.schedule_day_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_day_notes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS schedule_day_notes_staff_select ON public.schedule_day_notes;
CREATE POLICY schedule_day_notes_staff_select
  ON public.schedule_day_notes
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  );

DROP POLICY IF EXISTS schedule_day_notes_staff_write ON public.schedule_day_notes;
CREATE POLICY schedule_day_notes_staff_write
  ON public.schedule_day_notes
  FOR ALL
  TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  )
  WITH CHECK (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  );

REVOKE ALL ON TABLE public.schedule_day_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.schedule_day_notes TO authenticated;
GRANT ALL ON TABLE public.schedule_day_notes TO service_role;

NOTIFY pgrst, 'reload schema';
