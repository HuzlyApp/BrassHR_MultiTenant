-- Follow-up interview steps can be marked "Not Required" by staff (stored as status `skipped`).
-- The first interview stays required. Allow the new `not_required` decision on the step snapshot
-- and in the append-only step event log.
--
-- The event-log action check was created under two different names in earlier migrations
-- (inline `..._action_check` or named `..._action_chk`), so drop whichever exists by definition.
--
-- Safe to re-run. Constraints are added NOT VALID (no table scan under an exclusive lock) and
-- validated afterwards with a lighter lock, so the migration doesn't hang on busy tables.
-- lock_timeout makes it fail fast instead of waiting behind other open transactions.

SET lock_timeout = '10s';

DO $$
DECLARE
  con record;
BEGIN
  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.applicant_workflow_step_records'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%review_decision%'
  LOOP
    EXECUTE format('ALTER TABLE public.applicant_workflow_step_records DROP CONSTRAINT %I', con.conname);
  END LOOP;

  FOR con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.applicant_workflow_step_events'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%action%'
      AND pg_get_constraintdef(c.oid) NOT ILIKE '%to_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.applicant_workflow_step_events DROP CONSTRAINT %I', con.conname);
  END LOOP;
END $$;

ALTER TABLE public.applicant_workflow_step_records
  ADD CONSTRAINT applicant_workflow_step_records_review_decision_chk
  CHECK (
    review_decision IS NULL
    OR review_decision = ANY (
      ARRAY['complete'::text, 'needs_review'::text, 'reject'::text, 'reopen'::text, 'not_required'::text]
    )
  ) NOT VALID;

ALTER TABLE public.applicant_workflow_step_events
  ADD CONSTRAINT applicant_workflow_step_events_action_chk
  CHECK (
    action = ANY (
      ARRAY['complete'::text, 'needs_review'::text, 'reject'::text, 'reopen'::text, 'not_required'::text]
    )
  ) NOT VALID;

ALTER TABLE public.applicant_workflow_step_records
  VALIDATE CONSTRAINT applicant_workflow_step_records_review_decision_chk;

ALTER TABLE public.applicant_workflow_step_events
  VALIDATE CONSTRAINT applicant_workflow_step_events_action_chk;

COMMENT ON COLUMN public.applicant_workflow_step_records.review_decision IS
  'Last staff action: complete | needs_review | reject | reopen | not_required (Follow-up interview only).';

RESET lock_timeout;
