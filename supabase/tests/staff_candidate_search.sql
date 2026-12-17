-- Run against a disposable database after migrations. All fixture writes roll back.
BEGIN;
DO $test$
DECLARE
  mismatch_count integer;
BEGIN
  -- The regex must match exactly the same literal, punctuation-insensitive
  -- substring as the old normalizer. User punctuation never becomes regex syntax.
  WITH documents(value) AS (VALUES
    ('Venkata Rao'), ('VENKATA---RAO'), (E' Venkata\t\nRao '),
    ('Ann O''Neil'), ('ann.o_neil@example.com'), ('+1 (555) 123-4567'),
    ('ICU / RN'), ('New York'), ('José NÚÑEZ'), ('İSTANBUL'),
    ('a.*[b](c)?^$|d'), ('100%_match'), ('foo bar baz'), (''), (NULL)
  ), queries(value) AS (VALUES
    ('venkata rao'), ('VENKATA-RAO'), ('kata ra'), ('O''Neil'),
    ('ann.o_neil@example.com'), ('ICU-RN'), ('555 123'), ('new york'),
    ('josé núñez'), ('istanbul'), ('a.*[b](c)?^$|d'), ('%_'),
    ('100%_match'), ('bar'), (''), ('  '), (NULL)
  )
  SELECT count(*) INTO mismatch_count
  FROM documents d CROSS JOIN queries q
  WHERE (public.staff_search_norm(d.value) LIKE '%' || public.staff_search_norm(q.value) || '%')
    IS DISTINCT FROM
    (lower(coalesce(d.value, '')) ~ replace(public.staff_search_norm(q.value), ' ', '[^[:alnum:]]+'));
  IF mismatch_count <> 0 THEN
    RAISE EXCEPTION 'Search normalization changed for % document/query pairs', mismatch_count;
  END IF;
END $test$;

DO $test$
DECLARE
  t uuid := gen_random_uuid(); other_t uuid := gen_random_uuid();
  w uuid := gen_random_uuid(); other_w uuid := gen_random_uuid();
  converted_w uuid := gen_random_uuid(); punctuation_w uuid := gen_random_uuid();
  profession uuid := gen_random_uuid(); job uuid := gen_random_uuid(); job2 uuid := gen_random_uuid();
  other_job uuid := gen_random_uuid(); app uuid := gen_random_uuid(); second_app uuid := gen_random_uuid();
  flow uuid := gen_random_uuid(); other_flow uuid := gen_random_uuid(); profile uuid := gen_random_uuid();
  result jsonb; result2 jsonb;
BEGIN
  INSERT INTO public.tenants(id, name, slug)
    VALUES(t, 'Search fixture', 'search-test-' || t), (other_t, 'Other search fixture', 'search-test-' || other_t);
  INSERT INTO public.worker(id, tenant_id, first_name, last_name, email, phone, state, status)
    VALUES(w, t, 'Venkata', 'Rao', 'venkata@example.test', '+1 (555) 123-4567', 'NY', 'new'),
      (other_w, other_t, 'Venkata', 'Rao', 'venkata@example.test', NULL, NULL, 'new'),
      (converted_w, t, 'Venkata', 'Rao', 'converted@example.test', NULL, NULL, 'converted'),
      (punctuation_w, t, 'Ann', 'O''Neil', 'ann@example.test', NULL, NULL, 'new');
  INSERT INTO public.professions(id, tenant_id, code, name) VALUES(profession, t, 'search-test-' || t, 'Search test');
  INSERT INTO public.job_requisitions(id, tenant_id, profession_id, employment_type, placement_type, source_type, title, public_title)
    VALUES(job, t, profession, 'W2', 'Internal', 'Internal', 'Search test', 'ICU / RN'),
      (job2, t, profession, 'W2', 'Internal', 'Internal', 'Other role', 'Other role'),
      (other_job, other_t, NULL, 'W2', 'Internal', 'Internal', 'Other tenant', 'Other tenant');
  INSERT INTO public.onboarding_flows(id, tenant_id, name) VALUES(flow, t, 'Search test'), (other_flow, other_t, 'Other search test');
  INSERT INTO public.job_applications(id, tenant_id, worker_id, job_requisition_id, workflow_id, status, created_at)
    VALUES(app, t, w, job, flow, 'new', '2026-01-02'),
      (second_app, t, w, job2, flow, 'new', '2026-01-01'),
      (gen_random_uuid(), other_t, other_w, other_job, other_flow, 'new', '2026-01-01'),
      (gen_random_uuid(), t, converted_w, job, flow, 'new', '2026-01-01'),
      (gen_random_uuid(), t, punctuation_w, job, flow, 'new', '2026-01-01');

  result := public.staff_application_list_page(p_tenant_id => t, p_query => 'venkata rao', p_limit => 1);
  IF (result->>'total')::integer <> 1 OR jsonb_array_length(result->'ids') <> 1
    OR result->'ids'->0->>'id' <> app::text OR (result->'ids'->0->>'appliedJobs')::integer <> 2 THEN
    RAISE EXCEPTION 'Search changed tenant isolation, conversion exclusion, deduplication, ordering, or applied-job counts';
  END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'VENKATA---RAO', p_limit => 1);
  IF result <> result2 THEN RAISE EXCEPTION 'Punctuation/case search changed results or metadata'; END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => '5551234567');
  IF (result2->>'total')::integer <> 1 THEN RAISE EXCEPTION 'Digit-only phone fallback stopped matching'; END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'icu rn');
  IF (result2->>'total')::integer <> 2 THEN RAISE EXCEPTION 'Job keyword search stopped matching'; END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'new york');
  IF (result2->>'total')::integer <> 1 THEN RAISE EXCEPTION 'Expanded state search stopped matching'; END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'o.neil');
  IF (result2->>'total')::integer <> 1 THEN RAISE EXCEPTION 'Apostrophe search stopped matching'; END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'venkata rao', p_offset => 1, p_limit => 1);
  IF (result2->>'total')::integer <> 1 OR jsonb_array_length(result2->'ids') <> 0 THEN
    RAISE EXCEPTION 'Search pagination changed';
  END IF;
  INSERT INTO public.applicant_profiles(id, tenant_id, first_name, last_name, email)
    VALUES(profile, t, 'Profile', 'Only', 'profile-only@example.test');
  INSERT INTO public.job_applications(id, tenant_id, applicant_profile_id, job_requisition_id, workflow_id, status)
    VALUES(gen_random_uuid(), t, profile, job, flow, 'new');
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'profile only');
  IF (result2->>'total')::integer <> 1 THEN RAISE EXCEPTION 'Applicant-profile fallback stopped matching'; END IF;
  result2 := public.staff_application_list_page(p_tenant_id => t, p_query => 'missing person');
  IF (result2->>'total')::integer <> 0 OR jsonb_array_length(result2->'ids') <> 0 THEN
    RAISE EXCEPTION 'No-match search returned results';
  END IF;
END $test$;
ROLLBACK;
