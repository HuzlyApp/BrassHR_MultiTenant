-- Serialize acceptance and pay edits on the worker row; never use a posting range as agreed pay.
ALTER TABLE public.job_applications
  ADD COLUMN offer_pay_rate numeric,
  ADD COLUMN offer_pay_rate_period text;

CREATE FUNCTION public.record_sent_offer_pay()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') AND (
    (TG_OP = 'INSERT' AND (NEW.offer_pay_rate IS NOT NULL OR NEW.offer_pay_rate_period IS NOT NULL)) OR
    (TG_OP = 'UPDATE' AND (NEW.offer_pay_rate IS DISTINCT FROM OLD.offer_pay_rate
      OR NEW.offer_pay_rate_period IS DISTINCT FROM OLD.offer_pay_rate_period))
  ) THEN
    RAISE EXCEPTION 'Offer pay is managed by the server.' USING ERRCODE = '42501';
  END IF;
  IF NEW.offer_sent_at IS NULL OR (TG_OP = 'UPDATE' AND NEW.offer_sent_at IS NOT DISTINCT FROM OLD.offer_sent_at) THEN
    RETURN NEW;
  END IF;
  SELECT w.hourly_rate, coalesce(w.pay_rate_period, 'Hourly') INTO NEW.offer_pay_rate, NEW.offer_pay_rate_period
    FROM public.worker w WHERE w.id = NEW.worker_id AND w.tenant_id = NEW.tenant_id FOR UPDATE;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.record_sent_offer_pay() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_sent_offer_pay BEFORE INSERT OR UPDATE ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.record_sent_offer_pay();

CREATE FUNCTION public.record_accepted_offer_pay()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_rate numeric;
  v_period text;
  v_application uuid;
BEGIN
  IF NEW.status <> 'completed' OR coalesce(NEW.data->>'offer_decision', 'accepted') <> 'accepted' THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.tenant_onboarding_steps s
    WHERE s.id = NEW.onboarding_step_id AND s.tenant_id = NEW.tenant_id
      AND (
        replace(lower(s.step_type), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.metadata->>'workflow_step_id'), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.metadata->>'stepId'), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.step_key), '_', '-') LIKE '%offer-accept%'
        OR replace(lower(s.step_key), '_', '-') LIKE '%pay-rate-accept%'
        OR lower(s.title) LIKE '%offer accept%'
        OR lower(s.title) LIKE '%pay rate accept%'
      )
  ) THEN RETURN NEW; END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'completed' AND coalesce(OLD.data->>'offer_decision', 'accepted') = 'accepted' THEN
    NEW.data = (coalesce(NEW.data, '{}'::jsonb) - 'accepted_pay_rate' - 'accepted_pay_rate_period')
      || jsonb_strip_nulls(jsonb_build_object('accepted_pay_rate', OLD.data->'accepted_pay_rate',
        'accepted_pay_rate_period', OLD.data->'accepted_pay_rate_period'));
    RETURN NEW;
  END IF;

  SELECT w.hourly_rate, coalesce(w.pay_rate_period, 'Hourly') INTO v_rate, v_period
    FROM public.worker w WHERE w.id = NEW.worker_id AND w.tenant_id = NEW.tenant_id FOR UPDATE;
  SELECT p.application_id INTO v_application FROM public.worker_onboarding_progress p
    WHERE p.id = NEW.worker_onboarding_progress_id AND p.tenant_id = NEW.tenant_id AND p.worker_id = NEW.worker_id;
  IF v_application IS NOT NULL THEN
    SELECT coalesce(a.offer_pay_rate, v_rate), coalesce(a.offer_pay_rate_period, v_period)
      INTO v_rate, v_period FROM public.job_applications a
      WHERE a.id = v_application AND a.tenant_id = NEW.tenant_id AND a.worker_id = NEW.worker_id;
  END IF;
  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'A single agreed pay rate is required before accepting this offer.' USING ERRCODE = '23514';
  END IF;
  NEW.data = coalesce(NEW.data, '{}'::jsonb) || jsonb_build_object(
    'accepted_pay_rate', v_rate, 'accepted_pay_rate_period', v_period
  );
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.record_accepted_offer_pay() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER zz_record_accepted_offer_pay BEFORE INSERT OR UPDATE ON public.worker_onboarding_step_progress
  FOR EACH ROW EXECUTE FUNCTION public.record_accepted_offer_pay();

CREATE FUNCTION public.protect_accepted_offer_pay()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.hourly_rate IS NOT DISTINCT FROM OLD.hourly_rate
    AND NEW.pay_rate_period IS NOT DISTINCT FROM OLD.pay_rate_period THEN RETURN NEW; END IF;
  IF EXISTS (
    SELECT 1 FROM public.job_applications a
    WHERE a.tenant_id = OLD.tenant_id AND a.worker_id = OLD.id AND a.offer_sent_at IS NOT NULL
      AND a.offer_pay_rate > 0 AND a.status NOT IN ('withdrawn', 'rejected', 'archived')
  ) THEN
    RAISE EXCEPTION 'Agreed pay is locked for a sent or accepted offer.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.worker_onboarding_step_progress p
    JOIN public.tenant_onboarding_steps s ON s.id = p.onboarding_step_id AND s.tenant_id = p.tenant_id
    WHERE p.tenant_id = OLD.tenant_id AND p.worker_id = OLD.id AND p.status = 'completed'
      AND coalesce(p.data->>'offer_decision', 'accepted') = 'accepted'
      AND (
        replace(lower(s.step_type), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.metadata->>'workflow_step_id'), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.metadata->>'stepId'), '_', '-') IN ('offer-acceptance','offer-accepted','pay-rate-accepted')
        OR replace(lower(s.step_key), '_', '-') LIKE '%offer-accept%'
        OR replace(lower(s.step_key), '_', '-') LIKE '%pay-rate-accept%'
        OR lower(s.title) LIKE '%offer accept%'
        OR lower(s.title) LIKE '%pay rate accept%'
      )
  ) THEN
    RAISE EXCEPTION 'Agreed pay is locked for a sent or accepted offer.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_accepted_offer_pay() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER protect_accepted_offer_pay BEFORE UPDATE OF hourly_rate, pay_rate_period ON public.worker
  FOR EACH ROW EXECUTE FUNCTION public.protect_accepted_offer_pay();
