ALTER TABLE public.job_applications ADD COLUMN IF NOT EXISTS offer_sent_at timestamptz;

CREATE OR REPLACE FUNCTION public.protect_offer_delivery()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin')
    AND ((TG_OP = 'INSERT' AND NEW.offer_sent_at IS NOT NULL)
      OR (TG_OP = 'UPDATE' AND NEW.offer_sent_at IS DISTINCT FROM OLD.offer_sent_at)) THEN
    RAISE EXCEPTION 'Offer delivery is managed by the server.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_offer_delivery() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_offer_delivery BEFORE INSERT OR UPDATE ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.protect_offer_delivery();

CREATE OR REPLACE FUNCTION public.require_sent_offer_progress()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.status <> 'completed' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'completed'
    AND OLD.onboarding_step_id = NEW.onboarding_step_id
    AND OLD.worker_onboarding_progress_id = NEW.worker_onboarding_progress_id
    AND OLD.tenant_id = NEW.tenant_id AND OLD.worker_id = NEW.worker_id
    AND coalesce(OLD.data->>'offer_decision', 'accepted') = 'accepted' THEN RETURN NEW; END IF;
  IF coalesce(NEW.data->>'offer_decision', 'accepted') <> 'accepted' THEN RETURN NEW; END IF;
  IF EXISTS (
    SELECT 1 FROM public.tenant_onboarding_steps s
    WHERE s.id = NEW.onboarding_step_id AND s.tenant_id = NEW.tenant_id
      AND (replace(lower(s.metadata->>'workflow_step_id'), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.step_key), '_', '-') LIKE '%offer-accept%'
        OR replace(lower(s.step_key), '_', '-') LIKE '%pay-rate-accept%'
        OR lower(s.title) LIKE '%offer accept%'
        OR lower(s.title) LIKE '%pay rate accept%')
  ) AND NOT EXISTS (
    SELECT 1 FROM public.worker_onboarding_progress p
    JOIN public.job_applications a ON a.id = p.application_id AND a.tenant_id = p.tenant_id AND a.worker_id = p.worker_id
    WHERE p.id = NEW.worker_onboarding_progress_id AND p.tenant_id = NEW.tenant_id AND p.worker_id = NEW.worker_id
      AND a.offer_sent_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Your offer has not been sent yet. Please contact your recruiter.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.require_sent_offer_progress() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER require_sent_offer_progress BEFORE INSERT OR UPDATE ON public.worker_onboarding_step_progress
  FOR EACH ROW EXECUTE FUNCTION public.require_sent_offer_progress();
