-- Preserve the other applications and their pipeline statuses while stopping progression.
ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS frozen_by_application_id uuid REFERENCES public.job_applications(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS job_applications_frozen_by_idx ON public.job_applications(frozen_by_application_id)
  WHERE frozen_by_application_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.protect_application_freeze()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.frozen_by_application_id IS NOT NULL
    AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('withdrawn', 'rejected', 'archived') THEN
    RAISE EXCEPTION 'This application is frozen because another offer was accepted.' USING ERRCODE = '23514';
  END IF;
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin')
    AND ((TG_OP = 'INSERT' AND NEW.frozen_by_application_id IS NOT NULL)
      OR (TG_OP = 'UPDATE' AND NEW.frozen_by_application_id IS DISTINCT FROM OLD.frozen_by_application_id)) THEN
    RAISE EXCEPTION 'Application freeze is managed by the server.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_application_freeze() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_application_freeze BEFORE INSERT OR UPDATE ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.protect_application_freeze();

CREATE OR REPLACE FUNCTION public.guard_offer_application_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_application uuid;
  v_worker uuid;
  v_tenant uuid;
  v_frozen uuid;
  v_offer boolean;
BEGIN
  SELECT p.application_id, p.worker_id, p.tenant_id
    INTO v_application, v_worker, v_tenant
    FROM public.worker_onboarding_progress p
    WHERE p.id = NEW.worker_onboarding_progress_id AND p.tenant_id = NEW.tenant_id AND p.worker_id = NEW.worker_id;
  IF v_application IS NULL THEN RETURN NEW; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.tenant_onboarding_steps s
    WHERE s.id = NEW.onboarding_step_id AND s.tenant_id = v_tenant
      AND (
        replace(lower(s.metadata->>'workflow_step_id'), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.step_key), '_', '-') LIKE '%offer-accept%'
        OR replace(lower(s.step_key), '_', '-') LIKE '%pay-rate-accept%'
        OR lower(s.title) LIKE '%offer accept%'
        OR lower(s.title) LIKE '%pay rate accept%'
      )
  ) INTO v_offer;

  IF v_offer AND NEW.status = 'completed' THEN
    -- Serialize competing accepts for the same candidate before checking the freeze.
    PERFORM 1 FROM public.worker w WHERE w.id = v_worker AND w.tenant_id = v_tenant FOR UPDATE;
  END IF;
  SELECT a.frozen_by_application_id INTO v_frozen
    FROM public.job_applications a WHERE a.id = v_application AND a.tenant_id = v_tenant;
  IF v_frozen IS NOT NULL THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'pending' AND NEW.data = '{}'::jsonb THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status
      AND NEW.data IS NOT DISTINCT FROM OLD.data
      AND NEW.completed_at IS NOT DISTINCT FROM OLD.completed_at THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'This application is frozen because another offer was accepted.' USING ERRCODE = '23514';
  END IF;

  IF v_offer AND NEW.status = 'completed'
     AND coalesce(NEW.data->>'offer_decision', 'accepted') = 'accepted' THEN
    UPDATE public.job_applications
      SET frozen_by_application_id = v_application, updated_at = now()
      WHERE tenant_id = v_tenant AND worker_id = v_worker AND id <> v_application
        AND status NOT IN ('hired', 'rejected', 'withdrawn', 'archived')
        AND frozen_by_application_id IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_offer_application_progress() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_offer_application_progress
  BEFORE INSERT OR UPDATE ON public.worker_onboarding_step_progress
  FOR EACH ROW EXECUTE FUNCTION public.guard_offer_application_progress();

CREATE OR REPLACE FUNCTION public.guard_frozen_workflow_record()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.status NOT IN ('pending', 'not_started'))
    OR (TG_OP = 'UPDATE' AND (NEW.status IS DISTINCT FROM OLD.status
      OR NEW.review_decision IS DISTINCT FROM OLD.review_decision)) THEN
    IF EXISTS (
      SELECT 1 FROM public.applicant_workflow_instances i
      JOIN public.job_applications a ON a.id = i.application_id AND a.tenant_id = i.tenant_id
      WHERE i.id = NEW.workflow_instance_id AND i.tenant_id = NEW.tenant_id
        AND a.frozen_by_application_id IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'This application is frozen because another offer was accepted.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_frozen_workflow_record() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_frozen_workflow_record BEFORE INSERT OR UPDATE ON public.applicant_workflow_step_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_frozen_workflow_record();

-- Older buckets may still have a PDF-only allowlist. Preserve any existing formats.
UPDATE storage.buckets SET allowed_mime_types = ARRAY(
  SELECT DISTINCT unnest(allowed_mime_types || ARRAY[
    'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]::text[])
) WHERE id = 'worker-resumes' AND allowed_mime_types IS NOT NULL;
