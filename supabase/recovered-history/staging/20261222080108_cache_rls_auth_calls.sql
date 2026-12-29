-- Cache only row-independent auth.uid() calls; preserve roles, commands and predicates.
-- Refuse unexpected policy drift instead of overwriting authorization changes.
DO $migration$
DECLARE r record; live record; next_qual text; next_check text; statement text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public', 'account_checklist', 'account_checklist_insert_own', NULL, '(auth.uid() = user_id)'),
    ('public', 'account_checklist', 'account_checklist_select_own', '(auth.uid() = user_id)', NULL),
    ('public', 'account_checklist', 'account_checklist_update_own', '(auth.uid() = user_id)', '(auth.uid() = user_id)'),
    ('public', 'account_settings', 'account_settings_insert_own', NULL, '(auth.uid() = user_id)'),
    ('public', 'account_settings', 'account_settings_select_own', '(auth.uid() = user_id)', NULL),
    ('public', 'account_settings', 'account_settings_update_own', '(auth.uid() = user_id)', '(auth.uid() = user_id)'),
    ('public', 'analytics_user_sessions', 'analytics_user_sessions_self_insert', NULL, '((user_id = auth.uid()) AND (( SELECT is_god_admin_user() AS is_god_admin_user) OR ( SELECT user_is_tenant_staff(analytics_user_sessions.tenant_id) AS user_is_tenant_staff)))'),
    ('public', 'analytics_user_sessions', 'analytics_user_sessions_self_update', '((user_id = auth.uid()) AND (( SELECT is_god_admin_user() AS is_god_admin_user) OR ( SELECT user_is_tenant_staff(analytics_user_sessions.tenant_id) AS user_is_tenant_staff)))', '((user_id = auth.uid()) AND (( SELECT is_god_admin_user() AS is_god_admin_user) OR ( SELECT user_is_tenant_staff(analytics_user_sessions.tenant_id) AS user_is_tenant_staff)))'),
    ('public', 'applicant_messages', 'applicant_messages_insert_applicant', NULL, '(approved_applicant_owns_worker(worker_id) AND (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE (w.id = applicant_messages.worker_id))) AND (sender_role = ''applicant''::text) AND (sender_user_id = auth.uid()))'),
    ('public', 'applicant_messages', 'applicant_messages_insert_staff', NULL, '(user_is_tenant_staff(tenant_id) AND (sender_role = ''recruiter''::text) AND (sender_user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = applicant_messages.worker_id) AND (w.tenant_id = applicant_messages.tenant_id)))))'),
    ('public', 'applicant_profiles', 'applicant_profiles_self', '(auth_user_id = auth.uid())', NULL),
    ('public', 'applicant_skill_assessment_answers', 'applicant_skill_answers_own', '(EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = applicant_skill_assessment_answers.applicant_id) AND (w.user_id = auth.uid()))))', '(EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = applicant_skill_assessment_answers.applicant_id) AND (w.user_id = auth.uid()))))'),
    ('public', 'applicant_workflow_step_records', 'applicant_workflow_step_records_self', '(EXISTS ( SELECT 1
   FROM (applicant_workflow_instances wi
     JOIN job_applications a ON ((a.id = wi.application_id)))
  WHERE ((wi.id = applicant_workflow_step_records.workflow_instance_id) AND (a.applicant_auth_user_id = auth.uid()))))', NULL),
    ('public', 'application_screening_answers', 'application_screening_answers_self', '(EXISTS ( SELECT 1
   FROM job_applications a
  WHERE ((a.id = application_screening_answers.application_id) AND (a.applicant_auth_user_id = auth.uid()))))', NULL),
    ('public', 'client_hire_placements', 'client_hire_placements_staff_all', 'user_is_tenant_staff(auth.uid())', 'user_is_tenant_staff(auth.uid())'),
    ('public', 'faqs', 'faqs_select_applicant', '((tenant_id IS NULL) OR (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (lower(TRIM(BOTH FROM COALESCE(w.status, ''''::text))) = ''approved''::text))
 LIMIT 1)))', NULL),
    ('public', 'group_messages', 'group_messages_insert_applicant', NULL, '(applicant_assigned_to_group(group_id) AND (sender_role = ''worker''::text) AND (sender_id = ( SELECT (w.id)::text AS id
   FROM worker w
  WHERE (w.user_id = auth.uid())
 LIMIT 1)))'),
    ('public', 'group_messages', 'group_messages_insert_staff', NULL, '(user_is_tenant_staff(tenant_id) AND (sender_role = ''recruiter''::text) AND (sender_id = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM groups g
  WHERE ((g.id = group_messages.group_id) AND (g.tenant_id = g.tenant_id)))))'),
    ('public', 'groups', 'groups_insert_staff', NULL, '(user_is_tenant_staff(tenant_id) AND (created_by = (auth.uid())::text))'),
    ('public', 'job_applications', 'job_applications_self', '(applicant_auth_user_id = auth.uid())', NULL),
    ('public', 'job_requisition_approvals', 'job_requisition_approvals_staff_all', 'user_is_tenant_staff(auth.uid())', 'user_is_tenant_staff(auth.uid())'),
    ('public', 'msp_clients', 'msp_clients_staff_all', 'user_is_tenant_staff(auth.uid())', 'user_is_tenant_staff(auth.uid())'),
    ('public', 'msp_tenant_associations', 'msp_tenant_associations_staff_all', 'user_is_tenant_staff(auth.uid())', 'user_is_tenant_staff(auth.uid())'),
    ('public', 'msps', 'msps_staff_all', 'user_is_tenant_staff(auth.uid())', 'user_is_tenant_staff(auth.uid())'),
    ('public', 'notifications', 'notifications_select_own', '(user_id = auth.uid())', NULL),
    ('public', 'notifications', 'notifications_update_own', '(user_id = auth.uid())', '(user_id = auth.uid())'),
    ('public', 'recruiter_activity_logs', 'recruiter_activity_logs_staff_insert', NULL, '(user_is_tenant_staff(tenant_id) AND ((recruiter_user_id IS NULL) OR (recruiter_user_id = auth.uid())))'),
    ('public', 'skill_assessments', 'skill_assessments_worker_linked', '((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = skill_assessments.worker_id) AND (w.user_id = auth.uid())))) OR (worker_id = auth.uid()))', '((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = skill_assessments.worker_id) AND (w.user_id = auth.uid())))) OR (worker_id = auth.uid()))'),
    ('public', 'support_ticket_attachments', 'support_ticket_attachments_applicant_insert', NULL, '((uploaded_by = auth.uid()) AND (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_attachments.ticket_id) AND (t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id)))))'),
    ('public', 'support_ticket_attachments', 'support_ticket_attachments_applicant_select', '(EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_attachments.ticket_id) AND ((t.user_id = auth.uid()) OR ((t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id))))))', NULL),
    ('public', 'support_ticket_attachments', 'support_ticket_attachments_staff_insert', NULL, '((uploaded_by = auth.uid()) AND user_is_tenant_staff(tenant_id))'),
    ('public', 'support_ticket_messages', 'support_ticket_messages_applicant_insert', NULL, '((sender_id = auth.uid()) AND (sender_role = ''applicant''::text) AND (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_messages.ticket_id) AND (t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id) AND (t.status <> ''Closed''::text)))))'),
    ('public', 'support_ticket_messages', 'support_ticket_messages_applicant_select', '(EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_messages.ticket_id) AND ((t.user_id = auth.uid()) OR ((t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id))))))', NULL),
    ('public', 'support_ticket_messages', 'support_ticket_messages_staff_insert', NULL, '((sender_id = auth.uid()) AND (sender_role = ''staff''::text) AND user_is_tenant_staff(tenant_id) AND (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_messages.ticket_id) AND (t.tenant_id = support_ticket_messages.tenant_id) AND (t.applicant_id IS NOT NULL)))))'),
    ('public', 'support_tickets', 'support_tickets_applicant_insert', NULL, '((user_id = auth.uid()) AND (applicant_id IS NOT NULL) AND approved_applicant_owns_worker(applicant_id) AND (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE (w.id = support_tickets.applicant_id)
 LIMIT 1)))'),
    ('public', 'support_tickets', 'support_tickets_applicant_select', '((user_id = auth.uid()) OR ((applicant_id IS NOT NULL) AND approved_applicant_owns_worker(applicant_id)))', NULL),
    ('public', 'support_tickets', 'support_tickets_staff_insert', NULL, '((applicant_id IS NOT NULL) AND user_is_tenant_staff(tenant_id) AND (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE (w.id = support_tickets.applicant_id)
 LIMIT 1)) AND ((recruiter_id IS NULL) OR (recruiter_id = auth.uid())))'),
    ('public', 'tenant_onboarding_configs', 'tenant_onboarding_configs_worker_select', '((is_active = true) AND (EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_onboarding_configs.tenant_id)))))', NULL),
    ('public', 'tenant_onboarding_steps', 'tenant_onboarding_steps_read', '((is_enabled = true) AND ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_onboarding_steps.tenant_id)))) OR user_is_tenant_staff(tenant_id)))', NULL),
    ('public', 'tenant_required_documents', 'tenant_required_documents_read', '((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_required_documents.tenant_id)))) OR user_is_tenant_staff(tenant_id))', NULL),
    ('public', 'tenant_skill_assessment_questions', 'tenant_skill_questions_worker_select', '(EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_skill_assessment_questions.tenant_id))))', NULL),
    ('public', 'tenant_skill_assessments', 'tenant_skill_assessments_read', '((is_enabled = true) AND ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_skill_assessments.tenant_id)))) OR user_is_tenant_staff(tenant_id)))', NULL),
    ('public', 'users', 'users_read_own', '(id = auth.uid())', NULL),
    ('public', 'users', 'users_update_own', '(id = auth.uid())', '(id = auth.uid())'),
    ('public', 'worker', 'worker_own_session', '(user_id = auth.uid())', '(user_id = auth.uid())'),
    ('public', 'worker_notes', 'worker_notes_applicant_application_read', '((application_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM job_applications a
  WHERE ((a.id = worker_notes.application_id) AND (a.applicant_auth_user_id = auth.uid())))))', NULL),
    ('public', 'worker_pipeline_checklist_items', 'worker_pipeline_checklist_items_applicant_application_read', '((application_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM job_applications a
  WHERE ((a.id = worker_pipeline_checklist_items.application_id) AND (a.applicant_auth_user_id = auth.uid())))))', NULL),
    ('public', 'worker_references', 'worker_references_own', '(EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = worker_references.worker_id) AND (w.user_id = auth.uid()))))', '(EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = worker_references.worker_id) AND (w.user_id = auth.uid()) AND ((worker_references.tenant_id IS NULL) OR (worker_references.tenant_id = w.tenant_id)))))')
  ) AS policies(schema_name, table_name, policy_name, old_qual, old_check)
  LOOP
    SELECT qual, with_check INTO live FROM pg_catalog.pg_policies
      WHERE schemaname=r.schema_name AND tablename=r.table_name AND policyname=r.policy_name;
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing reviewed policy %.%.%',r.schema_name,r.table_name,r.policy_name; END IF;
    next_qual := replace(r.old_qual,'auth.uid()','(select auth.uid())');
    next_check := replace(r.old_check,'auth.uid()','(select auth.uid())');
    IF (live.qual IS NOT DISTINCT FROM next_qual) AND (live.with_check IS NOT DISTINCT FROM next_check) THEN CONTINUE; END IF;
    IF live.qual IS DISTINCT FROM r.old_qual OR live.with_check IS DISTINCT FROM r.old_check THEN
      RAISE EXCEPTION 'Policy drift: %.%.%',r.schema_name,r.table_name,r.policy_name;
    END IF;
    statement := format('ALTER POLICY %I ON %I.%I',r.policy_name,r.schema_name,r.table_name);
    IF next_qual IS NOT NULL THEN statement := statement || ' USING (' || next_qual || ')'; END IF;
    IF next_check IS NOT NULL THEN statement := statement || ' WITH CHECK (' || next_check || ')'; END IF;
    EXECUTE statement;
  END LOOP;
END
$migration$;
;

