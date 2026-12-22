-- Extend worker_shift_assignments with department, shift pattern, source, and notes
-- for the dedicated Clients > Assignments (and SMB Work Sites > Assignments) workspace.
-- Safe and additive: existing Locations assignments continue to work unchanged.

ALTER TABLE public.worker_shift_assignments
  ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.departments (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS shift_pattern text,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'worker_shift_assignments_source_length'
      AND conrelid = 'public.worker_shift_assignments'::regclass
  ) THEN
    ALTER TABLE public.worker_shift_assignments
      ADD CONSTRAINT worker_shift_assignments_source_length
      CHECK (source IS NULL OR char_length(btrim(source)) BETWEEN 1 AND 64);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'worker_shift_assignments_shift_pattern_length'
      AND conrelid = 'public.worker_shift_assignments'::regclass
  ) THEN
    ALTER TABLE public.worker_shift_assignments
      ADD CONSTRAINT worker_shift_assignments_shift_pattern_length
      CHECK (shift_pattern IS NULL OR char_length(btrim(shift_pattern)) BETWEEN 1 AND 120);
  END IF;
END $$;

-- Composite index for tenant-scoped assignment status & date range queries.
CREATE INDEX IF NOT EXISTS worker_shift_assignments_tenant_dates_idx
  ON public.worker_shift_assignments (tenant_id, status, start_date, end_date);

CREATE INDEX IF NOT EXISTS worker_shift_assignments_tenant_dept_idx
  ON public.worker_shift_assignments (tenant_id, department_id)
  WHERE department_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_worker_shift_assignments_set_updated_at ON public.worker_shift_assignments;
CREATE TRIGGER trg_worker_shift_assignments_set_updated_at
  BEFORE UPDATE ON public.worker_shift_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Ensure department_id belongs to the same tenant when set on worker_shift_assignments.
CREATE OR REPLACE FUNCTION public.assert_assignment_department_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.departments d
    WHERE d.tenant_id = NEW.tenant_id
      AND d.id = NEW.department_id
  ) THEN
    RAISE EXCEPTION 'Department not found in tenant' USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_assignment_department_scope() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_assignment_department_scope() TO service_role;

DROP TRIGGER IF EXISTS trg_assignment_department_scope ON public.worker_shift_assignments;
CREATE TRIGGER trg_assignment_department_scope
  BEFORE INSERT OR UPDATE OF tenant_id, department_id ON public.worker_shift_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.assert_assignment_department_scope();

COMMENT ON COLUMN public.worker_shift_assignments.department_id IS
  'Department within the assigned location for this placement.';
COMMENT ON COLUMN public.worker_shift_assignments.shift_pattern IS
  'Human-readable shift cadence (e.g. Days, 7a-7p, 3 per week).';
COMMENT ON COLUMN public.worker_shift_assignments.source IS
  'Origin of the assignment (Placement, Redeployment, Hire, Transfer, Facility Assignment).';

NOTIFY pgrst, 'reload schema';
