-- Candidate-facing message entered when scheduling; included in the invitation email
-- and shown to staff in the interview details panel.
ALTER TABLE public.interview_schedules
  ADD COLUMN IF NOT EXISTS candidate_notes text;

COMMENT ON COLUMN public.interview_schedules.candidate_notes IS
  'Optional message to the candidate, sent with the interview invitation.';
