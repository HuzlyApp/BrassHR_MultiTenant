-- Retain current staging metric semantics while aggregating in Postgres.
-- Replaces up to 50 sequential REST pages plus a duplicate full list query.
CREATE OR REPLACE FUNCTION public.staff_application_metrics(
  p_tenant_id uuid,
  p_job_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH base AS MATERIALIZED (
    SELECT
      ja.id, ja.ai_analyzed_at,
      coalesce(
        nullif(btrim(concat_ws(' ', nullif(btrim(w.first_name), ''), nullif(btrim(w.last_name), ''))), ''),
        nullif(btrim(concat_ws(' ', nullif(btrim(ap.first_name), ''), nullif(btrim(ap.last_name), ''))), ''),
        nullif(btrim(coalesce(w.email, ap.email, '')), '')
      ) AS applicant_name,
      coalesce(ja.submitted_at, ja.created_at) AS list_applied_at,
      CASE
        WHEN coalesce(nullif(btrim(w.email), ''), nullif(btrim(ap.email), ''), '') <> ''
          THEN 'email:' || lower(coalesce(nullif(btrim(w.email), ''), nullif(btrim(ap.email), '')))
        WHEN ja.worker_id IS NOT NULL THEN 'worker:' || ja.worker_id::text
        ELSE 'id:' || ja.id::text
      END AS list_key,
      -- Preserve staging's email / worker / application identity rule.
      CASE WHEN btrim(coalesce(w.email, ap.email, '')) <> ''
        THEN 'email:' || lower(btrim(coalesce(w.email, ap.email, '')))
        WHEN ja.worker_id IS NOT NULL THEN 'worker:' || ja.worker_id::text
        ELSE 'id:' || ja.id::text
      END AS metric_key,
      lower(btrim(coalesce(ja.status, ''))) AS status,
      lower(btrim(coalesce(st.system_key, ja.status, ''))) AS system_key,
      lower(btrim(coalesce(ja.workflow_phase, ''))) AS phase,
      coalesce(ja.submitted_at, ja.created_at, statement_timestamp()) AS applied_at,
      lower(btrim(coalesce(w.status, ''))) <> 'converted'
        AND NOT EXISTS (
          SELECT 1 FROM public.workers emp
          WHERE emp.tenant_id = p_tenant_id AND emp.candidate_id = ja.worker_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.workers emp
          WHERE emp.tenant_id = p_tenant_id AND emp.source_job_application_id = ja.id
        ) AS list_eligible
    FROM public.job_applications ja
    LEFT JOIN public.worker w ON w.id = ja.worker_id AND w.tenant_id = ja.tenant_id
    LEFT JOIN public.applicant_profiles ap ON ap.id = ja.applicant_profile_id AND ap.tenant_id = ja.tenant_id
    LEFT JOIN public.application_statuses st ON st.id = ja.status_id AND st.tenant_id = ja.tenant_id
    WHERE ja.tenant_id = p_tenant_id
      AND (p_job_id IS NULL OR ja.job_requisition_id = p_job_id)
  ), list_representatives AS (
    -- The All tab picks its representative first, then hides archived people.
    SELECT DISTINCT ON (list_key) list_key, status, system_key
    FROM base WHERE list_eligible
    ORDER BY list_key, ai_analyzed_at DESC NULLS LAST,
      list_applied_at DESC NULLS LAST, applicant_name, id
  ), latest_applications AS (
    -- Staging cards use only the newest application per person. Keep this
    -- separate from the All-tab representative, which prefers analyzed rows.
    SELECT DISTINCT ON (metric_key) *
    FROM base WHERE list_eligible
    ORDER BY metric_key, applied_at DESC, id DESC
  ), classified AS (
    SELECT *,
      system_key = 'shortlisted' OR status = 'shortlisted' AS shortlisted,
      system_key = 'hired' OR status = 'hired' OR phase IN ('post_hire', 'completed') AS hired
    FROM latest_applications
    WHERE status NOT IN ('archived', 'withdrawn') AND system_key <> 'archived'
  ), people AS (
    -- A person qualifies for a timeframe when any application in that category
    -- falls inside it. Aggregate once instead of sorting DISTINCT six times.
    SELECT metric_key, max(applied_at) AS applied_at,
      max(applied_at) FILTER (WHERE shortlisted) AS shortlisted_at,
      max(applied_at) FILTER (WHERE hired) AS hired_at,
      max(applied_at) FILTER (
        WHERE NOT shortlisted AND NOT hired
          AND (system_key IN ('reviewing', 'new', 'interviewing')
            OR status IN ('reviewing', 'new', 'submitted', 'in_progress', 'interviewing'))
      ) AS review_at
    FROM classified
    GROUP BY metric_key
  ), timeframes(key, days) AS (
    VALUES ('15_days', 15), ('30_days', 30), ('3_months', 90),
      ('6_months', 180), ('1_year', 365), ('all_time', NULL::integer)
  ), counts AS (
    SELECT tf.key,
      CASE WHEN tf.key = 'all_time'
        THEN (SELECT count(*) FROM list_representatives
          WHERE status <> 'archived' AND system_key <> 'archived')
        ELSE count(c.metric_key)
      END AS total,
      count(c.metric_key) FILTER (WHERE c.shortlisted_at IS NOT NULL
        AND (tf.days IS NULL OR c.shortlisted_at >= statement_timestamp() - tf.days * interval '24 hours')) AS shortlisted,
      count(c.metric_key) FILTER (WHERE c.hired_at IS NOT NULL
        AND (tf.days IS NULL OR c.hired_at >= statement_timestamp() - tf.days * interval '24 hours')) AS hired,
      count(c.metric_key) FILTER (WHERE c.review_at IS NOT NULL
        AND (tf.days IS NULL OR c.review_at >= statement_timestamp() - tf.days * interval '24 hours')) AS review
    FROM timeframes tf
    LEFT JOIN people c ON tf.days IS NULL
      OR c.applied_at >= statement_timestamp() - tf.days * interval '24 hours'
    GROUP BY tf.key
  )
  SELECT jsonb_build_object(
    'countingUnit', 'unique_applicants',
    'timeframes', jsonb_object_agg(key, jsonb_build_object(
      'total', total, 'shortlisted', shortlisted, 'review', review, 'hired', hired
    ))
  ) FROM counts;
$$;

REVOKE ALL ON FUNCTION public.staff_application_metrics(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_application_metrics(uuid, uuid) TO service_role;
COMMENT ON FUNCTION public.staff_application_metrics(uuid, uuid) IS
  'Staff-only tenant-scoped applicant card aggregates, without REST row limits or list sorting.';
