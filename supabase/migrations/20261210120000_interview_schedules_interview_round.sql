-- Which hiring-journey interview step a booking belongs to.
-- Existing rows are first-round interviews; follow-up interviews are tagged explicitly.
ALTER TABLE public.interview_schedules
  ADD COLUMN IF NOT EXISTS interview_round text NOT NULL DEFAULT 'interview';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'interview_schedules_interview_round_check'
      AND conrelid = 'public.interview_schedules'::regclass
  ) THEN
    ALTER TABLE public.interview_schedules
      ADD CONSTRAINT interview_schedules_interview_round_check
      CHECK (interview_round IN ('interview', 'follow_up'));
  END IF;
END $$;

COMMENT ON COLUMN public.interview_schedules.interview_round IS
  'Hiring journey interview step: interview (Interview step) or follow_up (Follow-up interview step).';
