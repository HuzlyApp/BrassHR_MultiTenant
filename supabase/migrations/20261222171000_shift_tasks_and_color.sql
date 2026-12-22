-- Optional task checklist and display color for a scheduled shift.

ALTER TABLE public.employee_schedule_shifts
  ADD COLUMN IF NOT EXISTS tasks text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS color text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_color_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_color_check
      CHECK (
        color IS NULL
        OR color IN ('#155dfc', '#047857', '#bc8b41', '#7c3aed', '#db2777', '#0e7490')
      );
  END IF;
END $$;

COMMENT ON COLUMN public.employee_schedule_shifts.tasks IS
  'Optional checklist items shown on the shift. Workers see these as tasks to complete.';

COMMENT ON COLUMN public.employee_schedule_shifts.color IS
  'Optional shift color from the schedule palette. Null keeps the default status color.';

NOTIFY pgrst, 'reload schema';
