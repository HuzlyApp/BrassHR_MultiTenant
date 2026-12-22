-- Manual rollback; restores the exact 48 reviewed predicates. Roles/commands are unchanged.
ALTER POLICY "account_checklist_insert_own" ON "public"."account_checklist" WITH CHECK ((auth.uid() = user_id));

ALTER POLICY "account_checklist_select_own" ON "public"."account_checklist" USING ((auth.uid() = user_id));

ALTER POLICY "account_checklist_update_own" ON "public"."account_checklist" USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

ALTER POLICY "account_settings_insert_own" ON "public"."account_settings" WITH CHECK ((auth.uid() = user_id));

ALTER POLICY "account_settings_select_own" ON "public"."account_settings" USING ((auth.uid() = user_id));

ALTER POLICY "account_settings_update_own" ON "public"."account_settings" USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

ALTER POLICY "analytics_user_sessions_self_insert" ON "public"."analytics_user_sessions" WITH CHECK (((user_id = auth.uid()) AND (( SELECT is_god_admin_user() AS is_god_admin_user) OR ( SELECT user_is_tenant_staff(analytics_user_sessions.tenant_id) AS user_is_tenant_staff))));

ALTER POLICY "analytics_user_sessions_self_update" ON "public"."analytics_user_sessions" USING (((user_id = auth.uid()) AND (( SELECT is_god_admin_user() AS is_god_admin_user) OR ( SELECT user_is_tenant_staff(analytics_user_sessions.tenant_id) AS user_is_tenant_staff)))) WITH CHECK (((user_id = auth.uid()) AND (( SELECT is_god_admin_user() AS is_god_admin_user) OR ( SELECT user_is_tenant_staff(analytics_user_sessions.tenant_id) AS user_is_tenant_staff))));

ALTER POLICY "applicant_messages_insert_applicant" ON "public"."applicant_messages" WITH CHECK ((approved_applicant_owns_worker(worker_id) AND (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE (w.id = applicant_messages.worker_id))) AND (sender_role = 'applicant'::text) AND (sender_user_id = auth.uid())));

ALTER POLICY "applicant_messages_insert_staff" ON "public"."applicant_messages" WITH CHECK ((user_is_tenant_staff(tenant_id) AND (sender_role = 'recruiter'::text) AND (sender_user_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = applicant_messages.worker_id) AND (w.tenant_id = applicant_messages.tenant_id))))));

ALTER POLICY "applicant_profiles_self" ON "public"."applicant_profiles" USING ((auth_user_id = auth.uid()));

ALTER POLICY "applicant_skill_answers_own" ON "public"."applicant_skill_assessment_answers" USING ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = applicant_skill_assessment_answers.applicant_id) AND (w.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = applicant_skill_assessment_answers.applicant_id) AND (w.user_id = auth.uid())))));

ALTER POLICY "applicant_workflow_step_records_self" ON "public"."applicant_workflow_step_records" USING ((EXISTS ( SELECT 1
   FROM (applicant_workflow_instances wi
     JOIN job_applications a ON ((a.id = wi.application_id)))
  WHERE ((wi.id = applicant_workflow_step_records.workflow_instance_id) AND (a.applicant_auth_user_id = auth.uid())))));

ALTER POLICY "application_screening_answers_self" ON "public"."application_screening_answers" USING ((EXISTS ( SELECT 1
   FROM job_applications a
  WHERE ((a.id = application_screening_answers.application_id) AND (a.applicant_auth_user_id = auth.uid())))));

ALTER POLICY "client_hire_placements_staff_all" ON "public"."client_hire_placements" USING (user_is_tenant_staff(auth.uid())) WITH CHECK (user_is_tenant_staff(auth.uid()));

ALTER POLICY "faqs_select_applicant" ON "public"."faqs" USING (((tenant_id IS NULL) OR (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (lower(TRIM(BOTH FROM COALESCE(w.status, ''::text))) = 'approved'::text))
 LIMIT 1))));

ALTER POLICY "group_messages_insert_applicant" ON "public"."group_messages" WITH CHECK ((applicant_assigned_to_group(group_id) AND (sender_role = 'worker'::text) AND (sender_id = ( SELECT (w.id)::text AS id
   FROM worker w
  WHERE (w.user_id = auth.uid())
 LIMIT 1))));

ALTER POLICY "group_messages_insert_staff" ON "public"."group_messages" WITH CHECK ((user_is_tenant_staff(tenant_id) AND (sender_role = 'recruiter'::text) AND (sender_id = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM groups g
  WHERE ((g.id = group_messages.group_id) AND (g.tenant_id = g.tenant_id))))));

ALTER POLICY "groups_insert_staff" ON "public"."groups" WITH CHECK ((user_is_tenant_staff(tenant_id) AND (created_by = (auth.uid())::text)));

ALTER POLICY "job_applications_self" ON "public"."job_applications" USING ((applicant_auth_user_id = auth.uid()));

ALTER POLICY "job_requisition_approvals_staff_all" ON "public"."job_requisition_approvals" USING (user_is_tenant_staff(auth.uid())) WITH CHECK (user_is_tenant_staff(auth.uid()));

ALTER POLICY "msp_clients_staff_all" ON "public"."msp_clients" USING (user_is_tenant_staff(auth.uid())) WITH CHECK (user_is_tenant_staff(auth.uid()));

ALTER POLICY "msp_tenant_associations_staff_all" ON "public"."msp_tenant_associations" USING (user_is_tenant_staff(auth.uid())) WITH CHECK (user_is_tenant_staff(auth.uid()));

ALTER POLICY "msps_staff_all" ON "public"."msps" USING (user_is_tenant_staff(auth.uid())) WITH CHECK (user_is_tenant_staff(auth.uid()));

ALTER POLICY "notifications_select_own" ON "public"."notifications" USING ((user_id = auth.uid()));

ALTER POLICY "notifications_update_own" ON "public"."notifications" USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

ALTER POLICY "recruiter_activity_logs_staff_insert" ON "public"."recruiter_activity_logs" WITH CHECK ((user_is_tenant_staff(tenant_id) AND ((recruiter_user_id IS NULL) OR (recruiter_user_id = auth.uid()))));

ALTER POLICY "skill_assessments_worker_linked" ON "public"."skill_assessments" USING (((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = skill_assessments.worker_id) AND (w.user_id = auth.uid())))) OR (worker_id = auth.uid()))) WITH CHECK (((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = skill_assessments.worker_id) AND (w.user_id = auth.uid())))) OR (worker_id = auth.uid())));

ALTER POLICY "support_ticket_attachments_applicant_insert" ON "public"."support_ticket_attachments" WITH CHECK (((uploaded_by = auth.uid()) AND (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_attachments.ticket_id) AND (t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id))))));

ALTER POLICY "support_ticket_attachments_applicant_select" ON "public"."support_ticket_attachments" USING ((EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_attachments.ticket_id) AND ((t.user_id = auth.uid()) OR ((t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id)))))));

ALTER POLICY "support_ticket_attachments_staff_insert" ON "public"."support_ticket_attachments" WITH CHECK (((uploaded_by = auth.uid()) AND user_is_tenant_staff(tenant_id)));

ALTER POLICY "support_ticket_messages_applicant_insert" ON "public"."support_ticket_messages" WITH CHECK (((sender_id = auth.uid()) AND (sender_role = 'applicant'::text) AND (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_messages.ticket_id) AND (t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id) AND (t.status <> 'Closed'::text))))));

ALTER POLICY "support_ticket_messages_applicant_select" ON "public"."support_ticket_messages" USING ((EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_messages.ticket_id) AND ((t.user_id = auth.uid()) OR ((t.applicant_id IS NOT NULL) AND approved_applicant_owns_worker(t.applicant_id)))))));

ALTER POLICY "support_ticket_messages_staff_insert" ON "public"."support_ticket_messages" WITH CHECK (((sender_id = auth.uid()) AND (sender_role = 'staff'::text) AND user_is_tenant_staff(tenant_id) AND (EXISTS ( SELECT 1
   FROM support_tickets t
  WHERE ((t.id = support_ticket_messages.ticket_id) AND (t.tenant_id = support_ticket_messages.tenant_id) AND (t.applicant_id IS NOT NULL))))));

ALTER POLICY "support_tickets_applicant_insert" ON "public"."support_tickets" WITH CHECK (((user_id = auth.uid()) AND (applicant_id IS NOT NULL) AND approved_applicant_owns_worker(applicant_id) AND (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE (w.id = support_tickets.applicant_id)
 LIMIT 1))));

ALTER POLICY "support_tickets_applicant_select" ON "public"."support_tickets" USING (((user_id = auth.uid()) OR ((applicant_id IS NOT NULL) AND approved_applicant_owns_worker(applicant_id))));

ALTER POLICY "support_tickets_staff_insert" ON "public"."support_tickets" WITH CHECK (((applicant_id IS NOT NULL) AND user_is_tenant_staff(tenant_id) AND (tenant_id = ( SELECT w.tenant_id
   FROM worker w
  WHERE (w.id = support_tickets.applicant_id)
 LIMIT 1)) AND ((recruiter_id IS NULL) OR (recruiter_id = auth.uid()))));

ALTER POLICY "tenant_onboarding_configs_worker_select" ON "public"."tenant_onboarding_configs" USING (((is_active = true) AND (EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_onboarding_configs.tenant_id))))));

ALTER POLICY "tenant_onboarding_steps_read" ON "public"."tenant_onboarding_steps" USING (((is_enabled = true) AND ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_onboarding_steps.tenant_id)))) OR user_is_tenant_staff(tenant_id))));

ALTER POLICY "tenant_required_documents_read" ON "public"."tenant_required_documents" USING (((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_required_documents.tenant_id)))) OR user_is_tenant_staff(tenant_id)));

ALTER POLICY "tenant_skill_questions_worker_select" ON "public"."tenant_skill_assessment_questions" USING ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_skill_assessment_questions.tenant_id)))));

ALTER POLICY "tenant_skill_assessments_read" ON "public"."tenant_skill_assessments" USING (((is_enabled = true) AND ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.user_id = auth.uid()) AND (w.tenant_id = tenant_skill_assessments.tenant_id)))) OR user_is_tenant_staff(tenant_id))));

ALTER POLICY "users_read_own" ON "public"."users" USING ((id = auth.uid()));

ALTER POLICY "users_update_own" ON "public"."users" USING ((id = auth.uid())) WITH CHECK ((id = auth.uid()));

ALTER POLICY "worker_own_session" ON "public"."worker" USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));

ALTER POLICY "worker_notes_applicant_application_read" ON "public"."worker_notes" USING (((application_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM job_applications a
  WHERE ((a.id = worker_notes.application_id) AND (a.applicant_auth_user_id = auth.uid()))))));

ALTER POLICY "worker_pipeline_checklist_items_applicant_application_read" ON "public"."worker_pipeline_checklist_items" USING (((application_id IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM job_applications a
  WHERE ((a.id = worker_pipeline_checklist_items.application_id) AND (a.applicant_auth_user_id = auth.uid()))))));

ALTER POLICY "worker_references_own" ON "public"."worker_references" USING ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = worker_references.worker_id) AND (w.user_id = auth.uid()))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM worker w
  WHERE ((w.id = worker_references.worker_id) AND (w.user_id = auth.uid()) AND ((worker_references.tenant_id IS NULL) OR (worker_references.tenant_id = w.tenant_id))))));
