-- Pin application functions to trusted, explicit resolution. Keep pure staff
-- display expressions inlineable; they reference only pg_catalog and qualified helpers.
SET lock_timeout = '3s';
ALTER FUNCTION public.application_status_default_group_key(p_name text, p_system_key text) SET search_path = '';
ALTER FUNCTION public.application_status_default_prehire_stage(p_name text, p_system_key text) SET search_path = '';
ALTER FUNCTION public.email_templates_set_updated_at() SET search_path = '';
ALTER FUNCTION public.enforce_open_job_service_area() SET search_path = '';
ALTER FUNCTION public.increment_job_filled_positions(p_requisition_id uuid, p_allow_overfill boolean) SET search_path = '';
ALTER FUNCTION public.legal_documents_set_updated_at() SET search_path = '';
ALTER FUNCTION public.next_job_number() SET search_path = '';
ALTER FUNCTION public.set_generic_updated_at() SET search_path = '';
ALTER FUNCTION public.set_onboarding_flows_updated_at() SET search_path = '';
ALTER FUNCTION public.set_onboarding_libraries_updated_at() SET search_path = '';
ALTER FUNCTION public.set_recruiter_boldsign_templates_updated_at() SET search_path = '';
ALTER FUNCTION public.set_recruiter_templates_updated_at() SET search_path = '';
ALTER FUNCTION public.set_reference_us_timezones_updated_at() SET search_path = '';
ALTER FUNCTION public.set_support_ticket_number() SET search_path = '';
ALTER FUNCTION public.set_support_tickets_updated_at() SET search_path = '';
ALTER FUNCTION public.set_tenant_recruiter_activity_settings_updated_at() SET search_path = '';
ALTER FUNCTION public.set_updated_at() SET search_path = '';
ALTER FUNCTION public.set_worker_call_logs_updated_at() SET search_path = '';
ALTER FUNCTION public.set_worker_legacy_document_reviews_updated_at() SET search_path = '';
ALTER FUNCTION public.set_worker_license_records_updated_at() SET search_path = '';
ALTER FUNCTION public.set_worker_notes_updated_at() SET search_path = '';
ALTER FUNCTION public.set_worker_portal_documents_updated_at() SET search_path = '';
ALTER FUNCTION public.set_worker_profile_skills_updated_at() SET search_path = '';
ALTER FUNCTION public.set_workers_updated_at() SET search_path = '';
ALTER FUNCTION public.set_workflow_templates_updated_at() SET search_path = '';
ALTER FUNCTION public.upsert_default_phase_workflow_presets() SET search_path = '';
ALTER FUNCTION public.upsert_default_rnr_workflow_preset() SET search_path = '';
ALTER FUNCTION public.worker_status_metrics(p_tenant_id uuid) SET search_path = '';
;

