-- Store the repeat weekdays and horizon chosen when a shift is created
-- so View Shift and Edit Shift can show the same details.

ALTER TABLE public.employee_schedule_shifts
  ADD COLUMN IF NOT EXISTS repeat_days smallint[] NOT NULL DEFAULT '{}'::smallint[],
  ADD COLUMN IF NOT EXISTS repeat_weeks integer;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_repeat_days_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_repeat_days_check
      CHECK (repeat_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[]);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_repeat_weeks_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_repeat_weeks_check
      CHECK (repeat_weeks IS NULL OR repeat_weeks IN (2, 4, 6, 8));
  END IF;
END $$;

COMMENT ON COLUMN public.employee_schedule_shifts.repeat_days IS
  'Weekdays selected when the shift was created or edited. 0 = Sunday through 6 = Saturday.';
COMMENT ON COLUMN public.employee_schedule_shifts.repeat_weeks IS
  'Repeat horizon in weeks chosen at create time: 2, 4, 6, or 8.';
