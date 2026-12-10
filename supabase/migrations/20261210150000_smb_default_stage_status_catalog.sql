-- SMB Edition FSD P4 / section 3.2: SMB default Pre-Hire status catalog.
--
-- Staffing is unchanged: the current seed function is renamed (body untouched) to
-- ensure_default_staffing_stage_status_catalog, and ensure_default_stage_status_catalog
-- now calls it for every tenant that is not SMB.
--
-- SMB tenants get a catalog without the Staffing-only Submission stage and without
-- MSP / client statuses and reason codes. Like the Staffing seed, it only runs for a
-- tenant that has no default stage lanes yet, so existing tenants (and their saved
-- lanes) are never changed (FSD 5.3: existing workflows keep their catalog).
-- Stage keys stay the stored names (Intake, Compliance, Offer & Agreement ...);
-- SMB wording (Applied, Checks, Offer ...) is applied in the UI only.

DO $$
BEGIN
  IF to_regprocedure('public.ensure_default_staffing_stage_status_catalog(uuid)') IS NULL
     AND to_regprocedure('public.ensure_default_stage_status_catalog(uuid)') IS NOT NULL THEN
    ALTER FUNCTION public.ensure_default_stage_status_catalog(uuid)
      RENAME TO ensure_default_staffing_stage_status_catalog;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.ensure_default_staffing_stage_status_catalog(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_default_staffing_stage_status_catalog(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.ensure_default_staffing_stage_status_catalog(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ensure_default_smb_stage_status_catalog(p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  rec record;
  v_status uuid;
  v_sort integer;
BEGIN
  IF p_tenant_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.tenants WHERE id = p_tenant_id
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.application_status_stage_lanes
    WHERE tenant_id = p_tenant_id
      AND workflow_id IS NULL
  ) THEN
    RETURN;
  END IF;

  FOR rec IN
    SELECT *
    FROM (
      VALUES
        ('New/ Applied'),
        ('Resume Verified'),
        ('Documents Verified'),
        ('Application Closed'),
        ('Attempted Contact'),
        ('Screening Complete'),
        ('Follow-up Needed'),
        ('Interview Scheduled'),
        ('Qualified'),
        ('Verification Complete'),
        ('Offer Accepted')
    ) AS seed(name)
  LOOP
    SELECT s.id
    INTO v_status
    FROM public.application_statuses s
    WHERE s.tenant_id = p_tenant_id
      AND regexp_replace(lower(btrim(s.name)), '[^a-z0-9]+', '', 'g')
        = regexp_replace(lower(btrim(rec.name)), '[^a-z0-9]+', '', 'g')
    ORDER BY s.is_active DESC, s.created_at
    LIMIT 1;

    IF v_status IS NULL THEN
      SELECT COALESCE(MAX(sort_order), -1) + 1
      INTO v_sort
      FROM public.application_statuses
      WHERE tenant_id = p_tenant_id;

      INSERT INTO public.application_statuses (
        tenant_id, name, sort_order, is_active, is_default
      )
      VALUES (p_tenant_id, rec.name, v_sort, true, false);
    END IF;
  END LOOP;

  -- Stage keys in board order. SMB shows them as Applied, Screening, Interview, Checks, Offer.
  FOR rec IN
    SELECT *
    FROM (
      VALUES
        ('Intake', 'New/ Applied', 'happy_path', 0),
        ('Intake', 'Resume Verified', 'happy_path', 1),
        ('Intake', 'Documents Verified', 'happy_path', 2),
        ('Intake', 'Application Closed', 'closed', 0),
        ('Screening', 'Attempted Contact', 'happy_path', 0),
        ('Screening', 'Screening Complete', 'happy_path', 1),
        ('Screening', 'Follow-up Needed', 'alternate', 0),
        ('Screening', 'Application Closed', 'closed', 0),
        ('Interview', 'Interview Scheduled', 'happy_path', 0),
        ('Interview', 'Qualified', 'happy_path', 1),
        ('Interview', 'Follow-up Needed', 'alternate', 0),
        ('Interview', 'Application Closed', 'closed', 0),
        ('Compliance', 'Verification Complete', 'happy_path', 0),
        ('Compliance', 'Follow-up Needed', 'alternate', 0),
        ('Compliance', 'Application Closed', 'closed', 0),
        ('Offer & Agreement', 'Offer Accepted', 'happy_path', 0),
        ('Offer & Agreement', 'Follow-up Needed', 'alternate', 0),
        ('Offer & Agreement', 'Application Closed', 'closed', 0)
    ) AS lane_seed(stage_name, status_name, lane, sort_order)
  LOOP
    SELECT s.id
    INTO v_status
    FROM public.application_statuses s
    WHERE s.tenant_id = p_tenant_id
      AND regexp_replace(lower(btrim(s.name)), '[^a-z0-9]+', '', 'g')
        = regexp_replace(lower(btrim(rec.status_name)), '[^a-z0-9]+', '', 'g')
    ORDER BY s.is_active DESC, s.created_at
    LIMIT 1;

    IF v_status IS NULL THEN
      RAISE EXCEPTION 'Missing status % for SMB stage catalog', rec.status_name;
    END IF;

    INSERT INTO public.application_status_stage_lanes (
      tenant_id, stage_name, status_id, lane, sort_order, workflow_id
    )
    VALUES (p_tenant_id, rec.stage_name, v_status, rec.lane, rec.sort_order, NULL)
    ON CONFLICT (tenant_id, stage_name, status_id) WHERE workflow_id IS NULL
    DO UPDATE SET
      lane = EXCLUDED.lane,
      sort_order = EXCLUDED.sort_order;
  END LOOP;

  -- No 'C2C Only', 'Rejected by MSP' or 'Rejected by Client': those are Staffing reasons.
  INSERT INTO public.application_status_stage_reason_codes (
    tenant_id, stage_name, code, sort_order, workflow_id, note
  )
  SELECT p_tenant_id, seed.stage_name, seed.code, seed.sort_order, NULL, seed.note
  FROM (
    VALUES
      ('Intake', 'Not a Fit', 0, 'This stage is before the candidate is contacted, only based on the resume and documents submitted.'),
      ('Screening', 'Unreachable', 0, NULL),
      ('Screening', 'Candidate Withdrew', 1, NULL),
      ('Screening', 'Not a Fit', 2, NULL),
      ('Screening', 'Requires Sponsorship', 3, NULL),
      ('Interview', 'Candidate Withdrew', 0, NULL),
      ('Interview', 'Not a Fit', 1, NULL),
      ('Compliance', 'Verification Failed', 0, NULL),
      ('Compliance', 'Candidate Withdrew', 1, NULL),
      ('Offer & Agreement', 'Offer Declined', 0, NULL),
      ('Offer & Agreement', 'Candidate Withdrew', 1, NULL)
  ) AS seed(stage_name, code, sort_order, note)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.application_status_stage_reason_codes existing
    WHERE existing.tenant_id = p_tenant_id
      AND existing.workflow_id IS NULL
      AND existing.stage_name = seed.stage_name
      AND lower(btrim(existing.code)) = lower(btrim(seed.code))
  );

  INSERT INTO public.application_status_stage_buttons (
    tenant_id, stage_name, workflow_id, show_alternate, show_closed
  )
  SELECT p_tenant_id, seed.stage_name, NULL, seed.show_alternate, true
  FROM (
    VALUES
      ('Intake', false),
      ('Screening', true),
      ('Interview', true),
      ('Compliance', true),
      ('Offer & Agreement', true)
  ) AS seed(stage_name, show_alternate)
  ON CONFLICT (tenant_id, stage_name) WHERE workflow_id IS NULL
  DO UPDATE SET
    show_alternate = EXCLUDED.show_alternate,
    show_closed = EXCLUDED.show_closed;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_default_smb_stage_status_catalog(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_default_smb_stage_status_catalog(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.ensure_default_smb_stage_status_catalog(uuid) TO service_role;

-- Same name and signature as before, so every existing caller keeps working.
CREATE OR REPLACE FUNCTION public.ensure_default_stage_status_catalog(p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.tenant_categories c
    WHERE c.tenant_id = p_tenant_id
      AND upper(btrim(c.category)) = 'SMB'
  ) THEN
    PERFORM public.ensure_default_smb_stage_status_catalog(p_tenant_id);
  ELSE
    PERFORM public.ensure_default_staffing_stage_status_catalog(p_tenant_id);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_default_stage_status_catalog(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_default_stage_status_catalog(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.ensure_default_stage_status_catalog(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
