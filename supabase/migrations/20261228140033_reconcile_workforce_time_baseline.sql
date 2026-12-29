-- Compatibility preflight for the already-deployed FSD21 Time backend.
-- Historical SQL is preserved under supabase/recovered-history; deliberately do
-- not replay a broad workforce installation as part of this narrow Time upgrade.
DO $preflight$
BEGIN
  IF to_regprocedure('workforce_private.timesheets_api(uuid,text,jsonb)') IS NULL
    OR to_regprocedure('public.facility_workspace(uuid,uuid,uuid,text,jsonb)') IS NULL
    OR to_regclass('public.timesheet_approvals') IS NULL
    OR to_regclass('public.timesheets') IS NULL
    OR to_regclass('public.employee_timesheet_entries') IS NULL THEN
    RAISE EXCEPTION 'FSD21 Time backend missing. Restore the reviewed environment-specific recovered history before applying Client Time.';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='timesheets' AND column_name='locked_at') THEN
    RAISE EXCEPTION 'FSD21 Time lock support missing; reconcile the recovered Time migration before continuing.';
  END IF;
END $preflight$;

