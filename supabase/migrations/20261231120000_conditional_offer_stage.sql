-- Conditional Offer stage (REC 0150).
-- DO NOT apply automatically. Review, then run manually.
--
-- Places a Conditional Offer stage after Submission and before Compliance.
-- Sub-steps:
--   1. Authorization  — moved from Compliance (authorization-esign)
--   2. Conditional Offer — new candidate eSign step
--
-- W2 ZipStaff published workflows are updated. 1099 / RnR keep "Released to client".
-- In-flight candidate snapshots are left unchanged by this SQL. Opening a candidate
-- after apply can still pick up the new published step through the app's existing
-- workflow sync.

-- =====================================================================================
-- 1. Steps Library
-- =====================================================================================

UPDATE public.onboarding_step_library
SET
  default_settings = COALESCE(default_settings, '{}'::jsonb)
    || jsonb_build_object(
      'categoryOrder',
      CASE category_id
        WHEN 'screening-compliance' THEN 6
        WHEN 'offer-agreement' THEN 7
        WHEN 'approval-decision' THEN 8
        WHEN 'communication-notification' THEN 9
        WHEN 'payroll-financial' THEN 10
        WHEN 'team-operational' THEN 11
        WHEN 'training-development' THEN 12
        WHEN 'completion' THEN 13
        ELSE COALESCE((default_settings->>'categoryOrder')::int, 1000)
      END
    ),
  updated_at = now()
WHERE tenant_id IS NULL
  AND category_id IN (
    'screening-compliance',
    'offer-agreement',
    'approval-decision',
    'communication-notification',
    'payroll-financial',
    'team-operational',
    'training-development',
    'completion'
  );

UPDATE public.onboarding_step_library
SET
  category_id = 'conditional-offer',
  category_label = 'Conditional Offer',
  title = 'Authorization',
  description = 'Please review and sign to authorize your drug test and background check.',
  icon_key = 'conditional-offer',
  step_type = 'authorizations',
  sort_order = 1,
  default_settings = COALESCE(default_settings, '{}'::jsonb)
    || '{"phase":"pre_hire","stageName":"Conditional Offer","categoryOrder":5,"completionOwner":"applicant","required":false}'::jsonb,
  is_active = true,
  updated_at = now()
WHERE tenant_id IS NULL
  AND step_key = 'authorization-esign';

INSERT INTO public.onboarding_step_library (
  tenant_id,
  category_id,
  category_label,
  step_key,
  step_type,
  title,
  description,
  icon_key,
  sort_order,
  default_settings,
  is_active
)
SELECT
  NULL,
  'conditional-offer',
  'Conditional Offer',
  'conditional-offer',
  'authorizations',
  'Conditional Offer',
  'The conditional offer sent to the candidate for eSign.',
  'conditional-offer',
  2,
  '{"phase":"pre_hire","stageName":"Conditional Offer","categoryOrder":5,"completionOwner":"applicant","required":false}'::jsonb,
  true
WHERE NOT EXISTS (
  SELECT 1
  FROM public.onboarding_step_library
  WHERE tenant_id IS NULL
    AND step_key = 'conditional-offer'
);

UPDATE public.onboarding_step_library
SET
  sort_order = CASE step_key
    WHEN 'background-check' THEN 1
    WHEN 'drug-test-screening' THEN 2
    WHEN 'oig-exclusion-check' THEN 3
    WHEN 'credential-license-verification' THEN 4
    WHEN 'ssn-identity-verification' THEN 5
    WHEN 'adverse-action-process' THEN 6
    WHEN 'record-selection' THEN 7
    ELSE sort_order
  END,
  updated_at = now()
WHERE tenant_id IS NULL
  AND category_id = 'screening-compliance';

-- =====================================================================================
-- 2. Draft rewrite helper (idempotent)
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.rewrite_draft_for_conditional_offer(p_draft jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_nodes jsonb := COALESCE(p_draft->'nodes', '[]'::jsonb);
  v_edges jsonb := COALESCE(p_draft->'edges', '[]'::jsonb);
  v_out jsonb := '[]'::jsonb;
  v_new_edges jsonb := '[]'::jsonb;
  v_node jsonb;
  v_edge jsonb;
  v_step text;
  v_has_offer boolean := false;
  v_inserted boolean := false;
  v_order integer := 0;
  v_auth jsonb;
  v_offer jsonb;
  v_auth_id text;
  v_offer_id text;
  v_has_link boolean := false;
BEGIN
  IF p_draft IS NULL OR jsonb_typeof(p_draft) <> 'object' OR jsonb_typeof(v_nodes) <> 'array' THEN
    RETURN p_draft;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_nodes) AS n(node)
    WHERE n.node->>'stepId' = 'conditional-offer'
  )
  INTO v_has_offer;

  FOR v_node IN SELECT value FROM jsonb_array_elements(v_nodes)
  LOOP
    v_step := COALESCE(v_node->>'stepId', '');
    IF v_step = 'authorization-esign' THEN
      v_auth := v_node;
      v_auth := jsonb_set(v_auth, '{label}', '"Authorization"'::jsonb, true);
      v_auth := jsonb_set(
        v_auth,
        '{description}',
        '"Please review and sign to authorize your drug test and background check."'::jsonb,
        true
      );
      IF jsonb_typeof(v_auth->'settings') <> 'object' THEN
        v_auth := jsonb_set(v_auth, '{settings}', '{}'::jsonb, true);
      END IF;
      v_auth := jsonb_set(v_auth, '{settings,stageName}', '"Conditional Offer"'::jsonb, true);
      v_auth := jsonb_set(v_auth, '{settings,completionOwner}', '"applicant"'::jsonb, true);
      v_order := v_order + 1;
      v_auth := jsonb_set(v_auth, '{settings,stepOrder}', to_jsonb(v_order), true);
      IF jsonb_typeof(v_auth->'position') <> 'object' THEN
        v_auth := jsonb_set(v_auth, '{position}', '{"x":120,"y":40}'::jsonb, true);
      END IF;
      v_auth := jsonb_set(v_auth, '{position,y}', to_jsonb(40 + ((v_order - 1) * 140)), true);
      v_out := v_out || jsonb_build_array(v_auth);

      IF NOT v_has_offer THEN
        v_order := v_order + 1;
        v_offer := jsonb_build_object(
          'id', COALESCE(v_auth->>'id', 'conditional-offer') || '-offer',
          'stepId', 'conditional-offer',
          'label', 'Conditional Offer',
          'description', 'The conditional offer sent to the candidate for eSign.',
          'position', jsonb_build_object('x', COALESCE((v_auth->'position'->>'x')::int, 120), 'y', 40 + ((v_order - 1) * 140)),
          'day', COALESCE((v_auth->>'day')::int, 1),
          'required', false,
          'settings', COALESCE(v_auth->'settings', '{}'::jsonb)
            || jsonb_build_object(
              'phase', 'pre_hire',
              'stageName', 'Conditional Offer',
              'stepOrder', v_order,
              'required', false,
              'completionOwner', 'applicant',
              'firmaRecruiterTemplateId', '',
              'firmaRecruiterTemplateName', ''
            )
        );
        v_out := v_out || jsonb_build_array(v_offer);
        v_inserted := true;
      END IF;
    ELSE
      IF v_step = 'conditional-offer' THEN
        v_node := jsonb_set(v_node, '{label}', '"Conditional Offer"'::jsonb, true);
        IF jsonb_typeof(v_node->'settings') <> 'object' THEN
          v_node := jsonb_set(v_node, '{settings}', '{}'::jsonb, true);
        END IF;
        v_node := jsonb_set(v_node, '{settings,stageName}', '"Conditional Offer"'::jsonb, true);
      END IF;
      v_order := v_order + 1;
      IF jsonb_typeof(v_node->'settings') <> 'object' THEN
        v_node := jsonb_set(v_node, '{settings}', '{}'::jsonb, true);
      END IF;
      v_node := jsonb_set(v_node, '{settings,stepOrder}', to_jsonb(v_order), true);
      IF jsonb_typeof(v_node->'position') <> 'object' THEN
        v_node := jsonb_set(v_node, '{position}', '{"x":120,"y":40}'::jsonb, true);
      END IF;
      v_node := jsonb_set(v_node, '{position,y}', to_jsonb(40 + ((v_order - 1) * 140)), true);
      v_out := v_out || jsonb_build_array(v_node);
    END IF;
  END LOOP;

  IF NOT v_inserted AND NOT v_has_offer THEN
    RETURN p_draft;
  END IF;

  SELECT n.node->>'id'
  INTO v_auth_id
  FROM jsonb_array_elements(v_out) AS n(node)
  WHERE n.node->>'stepId' = 'authorization-esign'
  LIMIT 1;

  SELECT n.node->>'id'
  INTO v_offer_id
  FROM jsonb_array_elements(v_out) AS n(node)
  WHERE n.node->>'stepId' = 'conditional-offer'
  LIMIT 1;

  IF v_auth_id IS NOT NULL
     AND v_offer_id IS NOT NULL
     AND jsonb_typeof(v_edges) = 'array'
     AND jsonb_array_length(v_edges) > 0 THEN
    FOR v_edge IN SELECT value FROM jsonb_array_elements(v_edges)
    LOOP
      IF v_edge->>'source' = v_auth_id
         AND COALESCE(v_edge->>'target', '') <> v_offer_id THEN
        v_edge := jsonb_set(v_edge, '{source}', to_jsonb(v_offer_id), true);
        v_edge := jsonb_set(
          v_edge,
          '{id}',
          to_jsonb('e-' || v_offer_id || '-' || COALESCE(v_edge->>'target', 'next')),
          true
        );
      END IF;
      IF v_edge->>'source' = v_auth_id AND v_edge->>'target' = v_offer_id THEN
        v_has_link := true;
      END IF;
      v_new_edges := v_new_edges || jsonb_build_array(v_edge);
    END LOOP;

    IF NOT v_has_link THEN
      v_new_edges := v_new_edges || jsonb_build_array(
        jsonb_build_object(
          'id', 'e-' || v_auth_id || '-' || v_offer_id,
          'source', v_auth_id,
          'target', v_offer_id
        )
      );
    END IF;
    v_edges := v_new_edges;
  END IF;

  RETURN p_draft || jsonb_build_object('nodes', v_out, 'edges', v_edges);
END;
$$;

CREATE OR REPLACE FUNCTION public.rewrite_flow_draft_for_conditional_offer(p_draft jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_next jsonb;
BEGIN
  v_next := public.rewrite_draft_for_conditional_offer(p_draft);
  IF p_draft ? 'pending_builder_draft'
     AND jsonb_typeof(p_draft->'pending_builder_draft') = 'object' THEN
    v_next := jsonb_set(
      COALESCE(v_next, p_draft),
      '{pending_builder_draft}',
      public.rewrite_draft_for_conditional_offer(p_draft->'pending_builder_draft'),
      true
    );
  END IF;
  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.rewrite_draft_for_conditional_offer(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rewrite_draft_for_conditional_offer(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.rewrite_draft_for_conditional_offer(jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.rewrite_flow_draft_for_conditional_offer(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rewrite_flow_draft_for_conditional_offer(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.rewrite_flow_draft_for_conditional_offer(jsonb) TO service_role;

-- =====================================================================================
-- 3. System presets: Staffing W2 and SMB (both SMB presets already include authorization)
-- =====================================================================================

UPDATE public.onboarding_templates
SET
  builder_draft = public.rewrite_draft_for_conditional_offer(builder_draft),
  updated_at = now()
WHERE type = 'preset'
  AND COALESCE(is_system_preset, false) = true
  AND (
    employment_type = 'W2'
    OR COALESCE(edition, 'staffing') = 'smb'
  )
  AND builder_draft::text LIKE '%authorization-esign%';

DO $$
DECLARE
  template_rec record;
  auth_step record;
  offer_step_id uuid;
  offer_canvas text;
BEGIN
  FOR template_rec IN
    SELECT template.id
    FROM public.onboarding_templates AS template
    WHERE template.type = 'preset'
      AND COALESCE(template.is_system_preset, false) = true
      AND (
        template.employment_type = 'W2'
        OR COALESCE(template.edition, 'staffing') = 'smb'
      )
  LOOP
    SELECT *
    INTO auth_step
    FROM public.onboarding_template_steps
    WHERE template_id = template_rec.id
      AND (
        step_type = 'authorization-esign'
        OR metadata->>'library_step_key' = 'authorization-esign'
      )
    ORDER BY position
    LIMIT 1;

    IF auth_step.id IS NULL THEN
      CONTINUE;
    END IF;

    UPDATE public.onboarding_template_steps
    SET
      title = 'Authorization',
      description = 'Please review and sign to authorize your drug test and background check.',
      settings = COALESCE(settings, '{}'::jsonb)
        || '{"stageName":"Conditional Offer","completionOwner":"applicant"}'::jsonb,
      updated_at = now()
    WHERE id = auth_step.id;

    offer_canvas := COALESCE(auth_step.canvas_node_id, 'authorization-esign') || '-offer';

    SELECT id
    INTO offer_step_id
    FROM public.onboarding_template_steps
    WHERE template_id = template_rec.id
      AND (
        step_type = 'conditional-offer'
        OR metadata->>'library_step_key' = 'conditional-offer'
      )
    ORDER BY position
    LIMIT 1;

    IF offer_step_id IS NULL THEN
      UPDATE public.onboarding_template_steps
      SET position = position + 1,
          updated_at = now()
      WHERE template_id = template_rec.id
        AND position > auth_step.position;

      INSERT INTO public.onboarding_template_steps (
        template_id,
        step_type,
        title,
        description,
        position,
        parent_step_id,
        day,
        is_required,
        settings,
        metadata,
        canvas_node_id
      )
      VALUES (
        template_rec.id,
        'conditional-offer',
        'Conditional Offer',
        'The conditional offer sent to the candidate for eSign.',
        auth_step.position + 1,
        NULL,
        COALESCE(auth_step.day, 1),
        false,
        COALESCE(auth_step.settings, '{}'::jsonb)
          || '{"phase":"pre_hire","stageName":"Conditional Offer","completionOwner":"applicant","required":false}'::jsonb,
        jsonb_build_object(
          'library_step_key', 'conditional-offer',
          'workflow_step_id', 'conditional-offer'
        ),
        offer_canvas
      );
    END IF;
  END LOOP;
END $$;

-- =====================================================================================
-- 4. ZipStaff published W2 workflows
-- =====================================================================================

UPDATE public.onboarding_flows AS flow
SET
  builder_draft = public.rewrite_flow_draft_for_conditional_offer(flow.builder_draft),
  published_builder_draft = public.rewrite_draft_for_conditional_offer(
    COALESCE(flow.published_builder_draft, flow.builder_draft)
  ),
  updated_at = now()
FROM public.tenants AS tenant
WHERE flow.tenant_id = tenant.id
  AND tenant.slug = 'zipstaff'
  AND flow.status = 'published'
  AND (
    flow.employment_type = 'W2'
    OR flow.name IN ('W2 Employee Workflow', 'IT Professional W2 Workflow')
  );

-- Keep flow step rows aligned with the rewritten published W2 drafts.
DO $$
DECLARE
  flow_rec record;
  auth_step record;
  offer_step record;
  offer_canvas text;
BEGIN
  FOR flow_rec IN
    SELECT flow.id
    FROM public.onboarding_flows AS flow
    JOIN public.tenants AS tenant ON tenant.id = flow.tenant_id
    WHERE tenant.slug = 'zipstaff'
      AND flow.status = 'published'
      AND (
        flow.employment_type = 'W2'
        OR flow.name IN ('W2 Employee Workflow', 'IT Professional W2 Workflow')
      )
  LOOP
    SELECT *
    INTO auth_step
    FROM public.onboarding_flow_steps
    WHERE flow_id = flow_rec.id
      AND (
        step_type = 'authorization-esign'
        OR metadata->>'library_step_key' = 'authorization-esign'
      )
    ORDER BY position
    LIMIT 1;

    IF auth_step.id IS NULL THEN
      CONTINUE;
    END IF;

    UPDATE public.onboarding_flow_steps
    SET
      title = 'Authorization',
      description = 'Please review and sign to authorize your drug test and background check.',
      settings = COALESCE(settings, '{}'::jsonb)
        || '{"stageName":"Conditional Offer","completionOwner":"applicant"}'::jsonb,
      updated_at = now()
    WHERE id = auth_step.id;

    offer_canvas := COALESCE(auth_step.canvas_node_id, 'authorization-esign') || '-offer';

    SELECT *
    INTO offer_step
    FROM public.onboarding_flow_steps
    WHERE flow_id = flow_rec.id
      AND (
        step_type = 'conditional-offer'
        OR metadata->>'library_step_key' = 'conditional-offer'
      )
    ORDER BY position
    LIMIT 1;

    IF offer_step.id IS NULL THEN
      UPDATE public.onboarding_flow_steps
      SET position = position + 1,
          updated_at = now()
      WHERE flow_id = flow_rec.id
        AND position > auth_step.position;

      INSERT INTO public.onboarding_flow_steps (
        flow_id,
        step_type,
        title,
        description,
        position,
        parent_step_id,
        day,
        is_required,
        settings,
        metadata,
        canvas_node_id
      )
      VALUES (
        flow_rec.id,
        'conditional-offer',
        'Conditional Offer',
        'The conditional offer sent to the candidate for eSign.',
        auth_step.position + 1,
        auth_step.id,
        COALESCE(auth_step.day, 1),
        false,
        COALESCE(auth_step.settings, '{}'::jsonb)
          || '{"phase":"pre_hire","stageName":"Conditional Offer","completionOwner":"applicant","required":false}'::jsonb,
        jsonb_build_object(
          'library_step_key', 'conditional-offer',
          'workflow_step_id', 'conditional-offer',
          'parent_canvas_node_id', auth_step.canvas_node_id
        ),
        offer_canvas
      )
      RETURNING * INTO offer_step;
    END IF;

    UPDATE public.onboarding_flow_steps
    SET
      parent_step_id = offer_step.id,
      metadata = COALESCE(metadata, '{}'::jsonb)
        || jsonb_build_object('parent_canvas_node_id', offer_step.canvas_node_id),
      updated_at = now()
    WHERE flow_id = flow_rec.id
      AND id <> offer_step.id
      AND (
        parent_step_id = auth_step.id
        OR metadata->>'parent_canvas_node_id' = auth_step.canvas_node_id
      );
  END LOOP;
END $$;

-- =====================================================================================
-- 5. Status catalog lanes for the new stage (existing tenants keep current lanes)
-- =====================================================================================

ALTER TABLE public.application_status_stage_lanes
  DROP CONSTRAINT IF EXISTS application_status_stage_lanes_stage_chk;
ALTER TABLE public.application_status_stage_lanes
  ADD CONSTRAINT application_status_stage_lanes_stage_chk CHECK (
    stage_name IN (
      'Intake',
      'Screening',
      'Interview',
      'Submission',
      'Conditional Offer',
      'Compliance',
      'Offer & Agreement',
      'Approvals'
    )
  );

ALTER TABLE public.application_status_stage_reason_codes
  DROP CONSTRAINT IF EXISTS application_status_stage_reason_codes_stage_chk;
ALTER TABLE public.application_status_stage_reason_codes
  ADD CONSTRAINT application_status_stage_reason_codes_stage_chk CHECK (
    stage_name IN (
      'Intake',
      'Screening',
      'Interview',
      'Submission',
      'Conditional Offer',
      'Compliance',
      'Offer & Agreement',
      'Approvals'
    )
  );

ALTER TABLE public.application_status_stage_notes
  DROP CONSTRAINT IF EXISTS application_status_stage_notes_stage_chk;
ALTER TABLE public.application_status_stage_notes
  ADD CONSTRAINT application_status_stage_notes_stage_chk CHECK (
    stage_name IN (
      'Intake',
      'Screening',
      'Interview',
      'Submission',
      'Conditional Offer',
      'Compliance',
      'Offer & Agreement',
      'Approvals'
    )
  );

DO $$
BEGIN
  IF to_regclass('public.application_status_stage_buttons') IS NOT NULL THEN
    ALTER TABLE public.application_status_stage_buttons
      DROP CONSTRAINT IF EXISTS application_status_stage_buttons_stage_chk;
    ALTER TABLE public.application_status_stage_buttons
      ADD CONSTRAINT application_status_stage_buttons_stage_chk CHECK (
        stage_name IN (
          'Intake',
          'Screening',
          'Interview',
          'Submission',
          'Conditional Offer',
          'Compliance',
          'Offer & Agreement',
          'Approvals'
        )
      );
  END IF;

  IF to_regclass('public.application_status_group_stage_assignments') IS NOT NULL THEN
    ALTER TABLE public.application_status_group_stage_assignments
      DROP CONSTRAINT IF EXISTS application_status_group_stage_assignments_stage_chk;
    ALTER TABLE public.application_status_group_stage_assignments
      ADD CONSTRAINT application_status_group_stage_assignments_stage_chk CHECK (
        stage_name IN (
          'Intake',
          'Screening',
          'Interview',
          'Submission',
          'Conditional Offer',
          'Compliance',
          'Offer & Agreement',
          'Approvals'
        )
      );
  END IF;

  IF to_regclass('public.application_status_stage_assignments') IS NOT NULL THEN
    ALTER TABLE public.application_status_stage_assignments
      DROP CONSTRAINT IF EXISTS application_status_stage_assignments_stage_chk;
    ALTER TABLE public.application_status_stage_assignments
      ADD CONSTRAINT application_status_stage_assignments_stage_chk CHECK (
        stage_name IN (
          'Intake',
          'Screening',
          'Interview',
          'Submission',
          'Conditional Offer',
          'Compliance',
          'Offer & Agreement',
          'Approvals'
        )
      );
  END IF;
END $$;

INSERT INTO public.application_status_stage_lanes (
  tenant_id, stage_name, status_id, lane, sort_order, workflow_id, note_id, note
)
SELECT
  lane.tenant_id,
  'Conditional Offer',
  lane.status_id,
  lane.lane,
  lane.sort_order,
  lane.workflow_id,
  NULL,
  lane.note
FROM public.application_status_stage_lanes AS lane
WHERE lane.stage_name = 'Compliance'
  AND NOT EXISTS (
    SELECT 1
    FROM public.application_status_stage_lanes AS existing
    WHERE existing.tenant_id = lane.tenant_id
      AND existing.stage_name = 'Conditional Offer'
      AND existing.status_id = lane.status_id
      AND existing.workflow_id IS NOT DISTINCT FROM lane.workflow_id
  );

INSERT INTO public.application_status_stage_reason_codes (
  tenant_id, stage_name, code, sort_order, workflow_id, lane, note
)
SELECT
  reason.tenant_id,
  'Conditional Offer',
  reason.code,
  reason.sort_order,
  reason.workflow_id,
  reason.lane,
  reason.note
FROM public.application_status_stage_reason_codes AS reason
WHERE reason.stage_name = 'Compliance'
  AND NOT EXISTS (
    SELECT 1
    FROM public.application_status_stage_reason_codes AS existing
    WHERE existing.tenant_id = reason.tenant_id
      AND existing.stage_name = 'Conditional Offer'
      AND existing.lane = reason.lane
      AND lower(existing.code) = lower(reason.code)
      AND existing.workflow_id IS NOT DISTINCT FROM reason.workflow_id
  );

DO $$
BEGIN
  IF to_regclass('public.application_status_group_stage_assignments') IS NOT NULL THEN
    INSERT INTO public.application_status_group_stage_assignments (
      tenant_id, stage_name, group_id, sort_order
    )
    SELECT
      assignment.tenant_id,
      'Conditional Offer',
      assignment.group_id,
      assignment.sort_order
    FROM public.application_status_group_stage_assignments AS assignment
    WHERE assignment.stage_name = 'Compliance'
      AND NOT EXISTS (
        SELECT 1
        FROM public.application_status_group_stage_assignments AS existing
        WHERE existing.tenant_id = assignment.tenant_id
          AND existing.stage_name = 'Conditional Offer'
          AND existing.group_id = assignment.group_id
      );
  END IF;

  IF to_regclass('public.application_status_stage_buttons') IS NOT NULL THEN
    INSERT INTO public.application_status_stage_buttons (
      tenant_id, stage_name, show_alternate, show_closed, workflow_id, alternate_label, closed_label
    )
    SELECT
      button.tenant_id,
      'Conditional Offer',
      button.show_alternate,
      button.show_closed,
      button.workflow_id,
      button.alternate_label,
      button.closed_label
    FROM public.application_status_stage_buttons AS button
    WHERE button.stage_name = 'Compliance'
      AND NOT EXISTS (
        SELECT 1
        FROM public.application_status_stage_buttons AS existing
        WHERE existing.tenant_id = button.tenant_id
          AND existing.stage_name = 'Conditional Offer'
          AND existing.workflow_id IS NOT DISTINCT FROM button.workflow_id
      );
  END IF;
END $$;
