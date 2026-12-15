-- Seed a recruiter-side "Approved" application status so the Approve checkmark action
-- resolves cleanly for all new and existing tenants (resolveApproveStatusOption skips MSP/Client labels).

CREATE OR REPLACE FUNCTION public.ensure_default_application_statuses(p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_status record;
  v_has_default boolean;
  v_next_sort integer;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.application_statuses s
    WHERE s.tenant_id = p_tenant_id
      AND s.is_default
  ) INTO v_has_default;

  FOR v_status IN
    SELECT *
    FROM (
      VALUES
        ('new', 'New / Applied', 0, true),
        ('reviewing', 'Screening Complete', 4, false),
        ('shortlisted', 'Qualified', 6, false),
        ('interviewing', 'Interview Scheduled', 5, false),
        ('hired', 'Selected by Client', 11, false),
        ('undecided', 'Talent Pool', 14, false),
        ('withdrawn', 'Withdraw', 15, false),
        ('rejected', 'Not a Fit', 13, false),
        ('archived', 'Position Closed', 18, false)
    ) AS seed(system_key, name, sort_order, wants_default)
  LOOP
    INSERT INTO public.application_statuses (
      tenant_id, name, system_key, sort_order, is_active, is_default
    )
    SELECT
      p_tenant_id,
      v_status.name,
      v_status.system_key,
      v_status.sort_order,
      true,
      v_status.wants_default AND NOT v_has_default
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.application_statuses s
      WHERE s.tenant_id = p_tenant_id
        AND s.system_key = v_status.system_key
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.application_statuses s
      WHERE s.tenant_id = p_tenant_id
        AND lower(btrim(s.name)) = lower(btrim(v_status.name))
    );
  END LOOP;

  FOR v_status IN
    SELECT *
    FROM (
      VALUES
        ('Attempted Contact', 1, NULL::text),
        ('Follow-up Needed', 2, NULL::text),
        ('Unreachable', 3, NULL::text),
        ('Interview Scheduled', 5, NULL::text),
        ('Profile Ready', 7, NULL::text),
        ('Submitted to MSP', 8, 'submitted for msp review'),
        ('Approved by MSP', 9, NULL::text),
        ('Presented to Client', 10, NULL::text),
        ('Selected', 12, NULL::text),
        ('Rejected by MSP', 16, NULL::text),
        ('Rejected by Client', 17, NULL::text)
    ) AS seed(name, sort_order, alias_name)
  LOOP
    INSERT INTO public.application_statuses (
      tenant_id, name, system_key, sort_order, is_active, is_default
    )
    SELECT
      p_tenant_id,
      v_status.name,
      NULL,
      v_status.sort_order,
      true,
      false
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.application_statuses s
      WHERE s.tenant_id = p_tenant_id
        AND lower(btrim(s.name)) IN (
          lower(btrim(v_status.name)),
          lower(btrim(coalesce(v_status.alias_name, v_status.name)))
        )
    )
    AND (
      lower(btrim(v_status.name)) <> 'selected'
      OR NOT EXISTS (
        SELECT 1
        FROM public.application_statuses s
        WHERE s.tenant_id = p_tenant_id
          AND regexp_replace(
            lower(btrim(replace(replace(s.name, chr(8211), '-'), chr(8212), '-'))),
            '\s+',
            ' ',
            'g'
          ) = 'selected'
      )
    );
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM public.application_statuses s
    WHERE s.tenant_id = p_tenant_id
      AND (
        s.system_key = 'approved'
        OR (
          lower(s.name) LIKE '%approv%'
          AND lower(s.name) !~ '\bmsp\b|\bclient\b'
        )
      )
  ) THEN
    SELECT COALESCE(MAX(s.sort_order), -1) + 1
    INTO v_next_sort
    FROM public.application_statuses s
    WHERE s.tenant_id = p_tenant_id;

    INSERT INTO public.application_statuses (
      tenant_id, name, color, system_key, sort_order, is_active, is_default
    )
    VALUES (
      p_tenant_id,
      'Approved',
      '#16A34A',
      NULL,
      v_next_sort,
      true,
      false
    )
    ON CONFLICT DO NOTHING;
  END IF;

  PERFORM public.ensure_default_stage_status_catalog(p_tenant_id);
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_default_application_statuses(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ensure_default_application_statuses(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.ensure_default_application_statuses(uuid) TO service_role;

DO $$
DECLARE
  t record;
  v_next_sort integer;
BEGIN
  FOR t IN
    SELECT DISTINCT s.tenant_id AS id
    FROM public.application_statuses s
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.application_statuses existing
      WHERE existing.tenant_id = s.tenant_id
        AND (
          existing.system_key = 'approved'
          OR (
            lower(existing.name) LIKE '%approv%'
            AND lower(existing.name) !~ '\bmsp\b|\bclient\b'
          )
        )
    )
  LOOP
    SELECT COALESCE(MAX(sort_order), -1) + 1
    INTO v_next_sort
    FROM public.application_statuses
    WHERE tenant_id = t.id;

    INSERT INTO public.application_statuses (
      tenant_id, name, color, system_key, sort_order, is_active, is_default
    )
    VALUES (
      t.id,
      'Approved',
      '#16A34A',
      NULL,
      v_next_sort,
      true,
      false
    )
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;
