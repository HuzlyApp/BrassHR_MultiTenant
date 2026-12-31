-- Authorization and Conditional Offer default to optional (REC 0150 client feedback).
-- DO NOT apply automatically. Review, then run manually.
--
-- New inserts stay optional. Admin can mark either step Required in workflow step settings.
-- This update only changes the current default. It does not lock the Required toggle.

CREATE OR REPLACE FUNCTION public.set_offer_stage_steps_optional(p_draft jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_nodes jsonb;
  v_node jsonb;
  v_out jsonb := '[]'::jsonb;
  v_next jsonb;
  v_step text;
BEGIN
  IF p_draft IS NULL OR jsonb_typeof(p_draft) <> 'object' THEN
    RETURN p_draft;
  END IF;

  v_next := p_draft;

  IF jsonb_typeof(p_draft->'nodes') = 'array' THEN
    v_nodes := p_draft->'nodes';
    FOR v_node IN SELECT value FROM jsonb_array_elements(v_nodes)
    LOOP
      v_step := COALESCE(v_node->>'stepId', '');
      IF v_step IN ('authorization-esign', 'conditional-offer') THEN
        v_node := jsonb_set(v_node, '{required}', 'false'::jsonb, true);
        IF jsonb_typeof(v_node->'settings') <> 'object' THEN
          v_node := jsonb_set(v_node, '{settings}', '{}'::jsonb, true);
        END IF;
        v_node := jsonb_set(v_node, '{settings,required}', 'false'::jsonb, true);
      END IF;
      v_out := v_out || jsonb_build_array(v_node);
    END LOOP;
    v_next := jsonb_set(v_next, '{nodes}', v_out, true);
  END IF;

  IF jsonb_typeof(p_draft->'pending_builder_draft') = 'object' THEN
    v_next := jsonb_set(
      v_next,
      '{pending_builder_draft}',
      public.set_offer_stage_steps_optional(p_draft->'pending_builder_draft'),
      true
    );
  END IF;

  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.set_offer_stage_steps_optional(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_offer_stage_steps_optional(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_offer_stage_steps_optional(jsonb) TO service_role;

UPDATE public.onboarding_templates
SET
  builder_draft = public.set_offer_stage_steps_optional(builder_draft),
  updated_at = now()
WHERE builder_draft::text LIKE '%authorization-esign%'
   OR builder_draft::text LIKE '%conditional-offer%';

UPDATE public.onboarding_flows
SET
  builder_draft = public.set_offer_stage_steps_optional(builder_draft),
  published_builder_draft = CASE
    WHEN published_builder_draft IS NULL THEN published_builder_draft
    ELSE public.set_offer_stage_steps_optional(published_builder_draft)
  END,
  updated_at = now()
WHERE COALESCE(builder_draft::text, '') LIKE '%authorization-esign%'
   OR COALESCE(builder_draft::text, '') LIKE '%conditional-offer%'
   OR COALESCE(published_builder_draft::text, '') LIKE '%authorization-esign%'
   OR COALESCE(published_builder_draft::text, '') LIKE '%conditional-offer%';

UPDATE public.onboarding_step_library
SET
  default_settings = COALESCE(default_settings, '{}'::jsonb) || '{"required":false}'::jsonb,
  updated_at = now()
WHERE tenant_id IS NULL
  AND step_key IN ('authorization-esign', 'conditional-offer');

UPDATE public.onboarding_template_steps
SET
  is_required = false,
  settings = COALESCE(settings, '{}'::jsonb) || '{"required":false}'::jsonb,
  updated_at = now()
WHERE step_type IN ('authorization-esign', 'conditional-offer')
   OR metadata->>'library_step_key' IN ('authorization-esign', 'conditional-offer')
   OR metadata->>'workflow_step_id' IN ('authorization-esign', 'conditional-offer');

UPDATE public.onboarding_flow_steps
SET
  is_required = false,
  settings = COALESCE(settings, '{}'::jsonb) || '{"required":false}'::jsonb,
  updated_at = now()
WHERE step_type IN ('authorization-esign', 'conditional-offer')
   OR metadata->>'library_step_key' IN ('authorization-esign', 'conditional-offer')
   OR metadata->>'workflow_step_id' IN ('authorization-esign', 'conditional-offer');

UPDATE public.tenant_onboarding_steps
SET
  is_required = false,
  metadata = COALESCE(metadata, '{}'::jsonb) || '{"allow_skip":true}'::jsonb,
  updated_at = now()
WHERE metadata->>'workflow_step_id' IN ('authorization-esign', 'conditional-offer');

UPDATE public.applicant_workflow_step_records
SET
  is_required = false
WHERE step_type IN ('authorization-esign', 'conditional-offer');
