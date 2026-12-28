-- Add partial-day time off fields (all_day, start_time, end_time, created_by)
-- and allow 'Unpaid' alongside existing leave types (FSD 5.7.2 / TOR-001).

ALTER TABLE public.worker_time_off
  ADD COLUMN IF NOT EXISTS all_day boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS start_time time,
  ADD COLUMN IF NOT EXISTS end_time time,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL;

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.worker_time_off'::regclass
      AND contype = 'c'
      AND (
        conname = 'worker_time_off_type_allowed'
        OR pg_get_constraintdef(oid) ILIKE '%off_type%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.worker_time_off DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.worker_time_off
  ADD CONSTRAINT worker_time_off_type_allowed
  CHECK (off_type IN ('Vacation', 'Sick Leave', 'Personal Leave', 'Training', 'Regular Off', 'Unpaid'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.worker_time_off'::regclass
      AND conname = 'worker_time_off_partial_times_valid'
  ) THEN
    ALTER TABLE public.worker_time_off
      ADD CONSTRAINT worker_time_off_partial_times_valid
      CHECK (
        (all_day = true AND start_time IS NULL AND end_time IS NULL)
        OR (all_day = false AND start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
      );
  END IF;
END $$;

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.worker_requests'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%off_type IN%'
  LOOP
    EXECUTE format('ALTER TABLE public.worker_requests DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.worker_requests
  ADD CONSTRAINT worker_requests_off_type_allowed
  CHECK (
    off_type IS NULL
    OR off_type IN ('Vacation', 'Sick Leave', 'Personal Leave', 'Training', 'Regular Off', 'Unpaid')
  );

CREATE INDEX IF NOT EXISTS worker_time_off_created_by_idx
  ON public.worker_time_off (created_by)
  WHERE created_by IS NOT NULL;

COMMENT ON COLUMN public.worker_time_off.all_day IS
  'True for full-day time off; false when bounded by start_time and end_time.';

NOTIFY pgrst, 'reload schema';
