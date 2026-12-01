-- Run after migrations against a disposable/local database. All fixture writes roll back.
BEGIN;
DO $$
DECLARE
  t uuid := gen_random_uuid(); w uuid := gen_random_uuid(); other_w uuid := gen_random_uuid();
  profession uuid := gen_random_uuid(); flow uuid := gen_random_uuid(); job uuid := gen_random_uuid(); job2 uuid := gen_random_uuid();
  cfg uuid := gen_random_uuid(); step uuid := gen_random_uuid();
  accepted uuid := gen_random_uuid(); sibling uuid := gen_random_uuid(); unrelated uuid := gen_random_uuid();
  p1 uuid := gen_random_uuid(); p2 uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.tenants(id, name, slug) VALUES(t, 'Offer freeze test', 'offer-test-' || t);
  INSERT INTO public.worker(id, tenant_id, first_name) VALUES(w, t, 'Candidate'), (other_w, t, 'Other');
  INSERT INTO public.professions(id, tenant_id, code, name) VALUES(profession, t, 'offer-test', 'Offer test');
  INSERT INTO public.onboarding_flows(id, tenant_id, name) VALUES(flow, t, 'Offer test');
  INSERT INTO public.job_requisitions(id, tenant_id, profession_id, employment_type, placement_type, source_type, title, public_title)
    VALUES(job, t, profession, 'W2', 'Internal', 'Internal', 'Offer test', 'Offer test'), (job2, t, profession, 'W2', 'Internal', 'Internal', 'Other job', 'Other job');
  INSERT INTO public.tenant_onboarding_configs(id, tenant_id, is_active) VALUES(cfg, t, false);
  INSERT INTO public.tenant_onboarding_steps(id, onboarding_config_id, tenant_id, step_key, title, step_type, sort_order, metadata)
    VALUES(step, cfg, t, 'custom_question', 'Pay Rate Accepted', 'custom_question', 1, '{"workflow_step_id":"offer-acceptance"}');
  INSERT INTO public.job_applications(id, tenant_id, worker_id, job_requisition_id, workflow_id, status)
    VALUES(accepted, t, w, job, flow, 'new'), (sibling, t, w, job2, flow, 'reviewing'),
      (unrelated, t, other_w, job, flow, 'new');
  UPDATE public.job_applications SET status = 'reviewing' WHERE tenant_id = t AND id = sibling;
  INSERT INTO public.worker_onboarding_progress(id, tenant_id, worker_id, onboarding_config_id, application_id)
    VALUES(p1, t, w, cfg, accepted), (p2, t, w, cfg, sibling);
  INSERT INTO public.worker_onboarding_step_progress(worker_onboarding_progress_id, worker_id, tenant_id, onboarding_step_id, status)
    VALUES(p1, w, t, step, 'pending'), (p2, w, t, step, 'pending');

  -- Declining must not freeze another application.
  UPDATE public.worker_onboarding_step_progress SET status = 'completed', data = '{"offer_decision":"declined"}'
    WHERE worker_onboarding_progress_id = p1 AND tenant_id = t;
  IF EXISTS (SELECT 1 FROM public.job_applications WHERE tenant_id = t AND frozen_by_application_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Declining froze an application';
  END IF;
  UPDATE public.worker_onboarding_step_progress SET status = 'completed', data = '{"offer_decision":"accepted"}'
    WHERE worker_onboarding_progress_id = p1 AND tenant_id = t;
  IF NOT EXISTS (SELECT 1 FROM public.job_applications WHERE tenant_id = t AND id = sibling
      AND frozen_by_application_id = accepted AND status = 'reviewing') THEN
    RAISE EXCEPTION 'Sibling was not frozen with its pipeline status preserved';
  END IF;
  IF EXISTS (SELECT 1 FROM public.job_applications WHERE tenant_id = t AND id IN (accepted, unrelated)
      AND frozen_by_application_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Accepted or unrelated application was frozen';
  END IF;
  BEGIN
    UPDATE public.worker_onboarding_step_progress SET status = 'completed', data = '{"offer_decision":"accepted"}'
      WHERE worker_onboarding_progress_id = p2 AND tenant_id = t;
    RAISE EXCEPTION 'A frozen application accepted another offer';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE public.job_applications SET status = 'hired' WHERE tenant_id = t AND id = sibling;
    RAISE EXCEPTION 'A frozen application advanced to hired';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
ROLLBACK;
