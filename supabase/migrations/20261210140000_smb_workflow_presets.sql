-- SMB Edition FSD (P1, P2, P12, section 3.2): common workflow presets for SMB tenants.
-- SMB companies hire their own employees, so these presets leave out every Staffing-only step:
--   * the Submission stage (submit-to-msp, submit-to-client, manager-facility-approval, release-to-client);
--   * RnR / record-selection (EOR and RnR are Staffing-only);
--   * client facility wording (facility-access-setup);
--   * healthcare-only checks (oig-exclusion-check, health-screening-waiver), because these presets are
--     industry-neutral. Tenants can still add any library step in the builder.
-- Existing Staffing presets are untouched; they are tagged edition = 'staffing'.
-- Steps, titles and phases come from onboarding_step_library, as in 20261017040000.

ALTER TABLE public.onboarding_templates
  ADD COLUMN IF NOT EXISTS edition text NOT NULL DEFAULT 'staffing';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'onboarding_templates_edition_check'
      AND conrelid = 'public.onboarding_templates'::regclass
  ) THEN
    ALTER TABLE public.onboarding_templates
      ADD CONSTRAINT onboarding_templates_edition_check CHECK (edition IN ('staffing', 'smb'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS onboarding_templates_preset_edition_idx
  ON public.onboarding_templates (edition, employment_type)
  WHERE type = 'preset';

DO $$
DECLARE
  spec record;
  new_template_id uuid;
  draft jsonb;
  missing text;
BEGIN
  CREATE TEMP TABLE desired_smb_templates (
    template_name text PRIMARY KEY,
    employment_type text NOT NULL,
    node_prefix text NOT NULL,
    description text NOT NULL,
    steps text[] NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO desired_smb_templates (template_name, employment_type, node_prefix, description, steps)
  VALUES
    (
      'W2 Employee Workflow (SMB)',
      'W2',
      'w2-smb',
      'Direct-hire W2 employee workflow for SMB companies. No MSP or client submission.',
      ARRAY[
        'resume-basic-profile','parameterized-job-application','collect-extra-files','collect-references',
        'recruiter-screening','skill-qualification-assessment','reference-verification',
        'interview-qualification','follow-up-interview','internal-select',
        'authorization-esign','background-check','drug-test-screening','credential-license-verification','ssn-identity-verification','adverse-action-process',
        'pay-rate-hire-date','offer-prep','manager-approval','employee-agreement','i9-right-to-work-verification','offer-acceptance',
        'hr-final-approval','pre-hire-completion-milestone',
        'manager-welcome-call','welcome-packet-esign',
        'payroll-profile-creation','tax-forms','direct-deposit-setup','i9-section-2','benefits-enrollment','401k-enrollment',
        'system-access','badge-equipment-issuance','equipment-badge-acknowledgment','schedule-assignment','benefits-confirmation',
        'orientation-video','policy-acknowledgment','safety-training','training-modules-quiz','compliance-training',
        'post-hire-completion-milestone'
      ]
    ),
    (
      '1099 Contractor Workflow (SMB)',
      '1099',
      '1099-smb',
      'Direct-hire 1099 contractor workflow for SMB companies. No MSP or client submission.',
      ARRAY[
        'resume-basic-profile','parameterized-job-application','collect-extra-files','collect-references',
        'recruiter-screening','skill-qualification-assessment','reference-verification',
        'interview-qualification','follow-up-interview','internal-select',
        'authorization-esign','background-check','drug-test-screening','credential-license-verification','ssn-identity-verification','adverse-action-process',
        'pay-rate-hire-date','offer-prep','manager-approval','employee-agreement','offer-acceptance',
        'hr-final-approval','pre-hire-completion-milestone',
        'manager-welcome-call','welcome-packet-esign',
        'payroll-profile-creation','w9','direct-deposit-setup',
        'system-access','equipment-badge-acknowledgment','schedule-assignment',
        'orientation-video','policy-acknowledgment','compliance-training',
        'post-hire-completion-milestone'
      ]
    );

  SELECT string_agg(DISTINCT needed.step_key, ', ' ORDER BY needed.step_key)
  INTO missing
  FROM (
    SELECT unnest(steps) AS step_key FROM desired_smb_templates
  ) AS needed
  LEFT JOIN public.onboarding_step_library AS library
    ON library.tenant_id IS NULL
   AND library.step_key = needed.step_key
   AND library.is_active = true
  WHERE library.step_key IS NULL;

  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Missing step library keys: %', missing;
  END IF;

  -- Re-runnable: replace only the SMB system presets.
  DELETE FROM public.onboarding_templates
  WHERE type = 'preset'
    AND is_system_preset = true
    AND edition = 'smb';

  FOR spec IN
    SELECT * FROM desired_smb_templates ORDER BY template_name
  LOOP
    SELECT jsonb_build_object(
      'nodes', COALESCE(jsonb_agg(node ORDER BY ordinality), '[]'::jsonb),
      'edges', '[]'::jsonb
    )
    INTO draft
    FROM (
      SELECT
        ordinality,
        jsonb_build_object(
          'id', spec.node_prefix || '-' || lpad(ordinality::text, 2, '0'),
          'stepId', library.step_key,
          'label', library.title,
          'description', COALESCE(library.description, ''),
          'position', jsonb_build_object('x', 80, 'y', 80 + ((ordinality - 1) * 140)),
          'day', CASE WHEN COALESCE(library.default_settings->>'phase', 'pre_hire') = 'post_hire' THEN 2 ELSE 1 END,
          -- FSD P7 / section 3.3: the drug test is used only by some employers, so it is optional.
          'required', library.step_key <> 'drug-test-screening',
          'settings', jsonb_strip_nulls(jsonb_build_object(
            'phase', COALESCE(library.default_settings->>'phase', 'pre_hire'),
            'phaseOrder', CASE COALESCE(library.default_settings->>'phase', 'pre_hire')
              WHEN 'transition' THEN 2
              WHEN 'post_hire' THEN 3
              ELSE 1
            END,
            'stepOrder', ordinality,
            'stageName', library.default_settings->>'stageName',
            'completionOwner', COALESCE(library.default_settings->>'completionOwner', 'applicant')
          ))
        ) AS node
      FROM unnest(spec.steps) WITH ORDINALITY AS ordered(step_key, ordinality)
      JOIN public.onboarding_step_library AS library
        ON library.tenant_id IS NULL
       AND library.step_key = ordered.step_key
       AND library.is_active = true
    ) AS built;

    INSERT INTO public.onboarding_templates (
      tenant_id,
      name,
      description,
      type,
      status,
      flow_name,
      builder_draft,
      employment_type,
      industry_key,
      edition,
      template_type,
      is_system_preset,
      is_editable,
      version
    )
    VALUES (
      NULL,
      spec.template_name,
      spec.description,
      'preset',
      'published',
      spec.template_name,
      draft,
      spec.employment_type,
      NULL,
      'smb',
      'default',
      true,
      false,
      1
    )
    RETURNING id INTO new_template_id;

    INSERT INTO public.onboarding_template_steps (
      template_id, step_type, title, description, position, day, is_required,
      phase, phase_order, step_order, is_conditional, unlock_condition, completion_owner,
      settings, metadata, canvas_node_id
    )
    SELECT
      new_template_id,
      node->>'stepId',
      node->>'label',
      NULLIF(node->>'description', ''),
      ordinality::integer,
      COALESCE((node->>'day')::integer, 1),
      COALESCE((node->>'required')::boolean, true),
      COALESCE(node->'settings'->>'phase', 'pre_hire'),
      COALESCE((node->'settings'->>'phaseOrder')::integer, 1),
      COALESCE((node->'settings'->>'stepOrder')::integer, ordinality::integer),
      false,
      NULL,
      NULLIF(node->'settings'->>'completionOwner', ''),
      COALESCE(node->'settings', '{}'::jsonb),
      jsonb_build_object('library_step_key', node->>'stepId'),
      node->>'id'
    FROM jsonb_array_elements(draft->'nodes') WITH ORDINALITY AS nodes(node, ordinality);
  END LOOP;
END $$;
