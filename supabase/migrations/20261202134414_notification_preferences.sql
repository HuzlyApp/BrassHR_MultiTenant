-- Preferences belong to an authenticated account within one validated tenant.
CREATE TABLE public.notification_preferences (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);
CREATE INDEX notification_preferences_user_idx ON public.notification_preferences(user_id);
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY notification_preferences_read_own ON public.notification_preferences
  FOR SELECT TO authenticated USING (
    user_id = (SELECT auth.uid()) AND (
      EXISTS (SELECT 1 FROM public.users u WHERE u.id = (SELECT auth.uid()) AND u.tenant_id = notification_preferences.tenant_id AND u.is_active IS DISTINCT FROM false)
      OR EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = (SELECT auth.uid()) AND r.tenant_id = notification_preferences.tenant_id AND r.is_active IS DISTINCT FROM false)
    )
  );
-- All writes go through the staff API, which resolves the tenant on the server.
REVOKE ALL ON public.notification_preferences FROM anon, authenticated;
GRANT SELECT ON public.notification_preferences TO authenticated;
GRANT ALL ON public.notification_preferences TO service_role;

ALTER TABLE public.notifications ADD COLUMN in_app_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.notifications ADD COLUMN desktop_enabled boolean NOT NULL DEFAULT false;

CREATE SCHEMA IF NOT EXISTS notification_private;
REVOKE ALL ON SCHEMA notification_private FROM PUBLIC;

CREATE FUNCTION notification_private.apply_preferences() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  prefs jsonb;
  event_id text := NEW.type;
  category_id text;
BEGIN
  -- Existing producers retain their public type and deep links.
  event_id := CASE event_id
    WHEN 'profession_document_expired' THEN 'document_expiring'
    WHEN 'candidate_agreement_signed' THEN 'contract_agreement_updates'
    ELSE event_id END;
  category_id := CASE
    WHEN event_id = ANY(ARRAY['new_application','application_status_changed','interview_scheduled','interview_rescheduled_canceled','offer_sent','offer_accepted','offer_declined','candidate_withdrawn']) THEN 'recruitment'
    WHEN event_id = ANY(ARRAY['new_worker_onboarded','assignment_start_end','schedule_updates','clock_in_out_alerts','time_off_requests','no_show_late_alerts','certification_expiring','document_expiring']) THEN 'workers'
    WHEN event_id = ANY(ARRAY['new_client_added','new_job_order','job_order_status_update','facility_updates','job_order_filled','job_order_canceled','client_message','contract_agreement_updates']) THEN 'client_orders'
    WHEN event_id = ANY(ARRAY['certification_expiring_soon','background_check_completed','compliance_document_uploaded','i9_verification_completed']) THEN 'compliance'
    ELSE NULL END;
  SELECT settings INTO prefs FROM public.notification_preferences
    WHERE tenant_id = NEW.tenant_id AND user_id = NEW.user_id;
  NEW.in_app_enabled := category_id IS NULL OR (
    coalesce((prefs #>> ARRAY['inApp','categoriesEnabled',category_id])::boolean, true)
    AND coalesce((prefs #>> ARRAY['inApp','events',event_id])::boolean, true));
  NEW.desktop_enabled := coalesce((prefs->>'pushEnabled')::boolean, true)
    AND coalesce((prefs->>'desktopPush')::boolean, true)
    AND (category_id IS NULL OR (
      coalesce((prefs #>> ARRAY['push','categoriesEnabled',category_id])::boolean, true)
      AND coalesce((prefs #>> ARRAY['push','events',event_id])::boolean, true)));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.apply_preferences() FROM PUBLIC;
CREATE TRIGGER notifications_apply_preferences BEFORE INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION notification_private.apply_preferences();

-- Classify actual row transitions, so imports and every API writer behave alike.
CREATE FUNCTION notification_private.events_for_change(source text, previous jsonb, current_row jsonb)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  inserted boolean := previous IS NULL;
  status_changed boolean := previous->>'status' IS DISTINCT FROM current_row->>'status';
BEGIN
  CASE source
    WHEN 'job_applications' THEN
      IF (inserted OR previous->>'submitted_at' IS NULL) AND current_row->>'submitted_at' IS NOT NULL THEN RETURN ARRAY['new_application']; END IF;
      IF NOT inserted AND status_changed AND current_row->>'status' = 'withdrawn' THEN RETURN ARRAY['candidate_withdrawn']; END IF;
    WHEN 'application_status_history' THEN
      IF inserted AND (current_row->>'from_status_id' IS DISTINCT FROM current_row->>'to_status_id'
        OR current_row->>'from_status_name' IS DISTINCT FROM current_row->>'to_status_name') THEN RETURN ARRAY['application_status_changed']; END IF;
    WHEN 'interview_schedules' THEN
      IF inserted THEN RETURN ARRAY['interview_scheduled']; END IF;
      IF (status_changed AND current_row->>'status' IN ('rescheduled','cancelled'))
        OR (previous->>'scheduled_date',previous->>'start_time',previous->>'end_time') IS DISTINCT FROM (current_row->>'scheduled_date',current_row->>'start_time',current_row->>'end_time')
      THEN RETURN ARRAY['interview_rescheduled_canceled']; END IF;
    WHEN 'workers' THEN
      IF current_row->>'conversion_status' = 'converted' AND (inserted OR previous->>'conversion_status' IS DISTINCT FROM 'converted') THEN RETURN ARRAY['new_worker_onboarded']; END IF;
    WHEN 'employee_schedule_shifts' THEN
      IF inserted OR (previous - ARRAY['updated_at','created_at']) IS DISTINCT FROM (current_row - ARRAY['updated_at','created_at']) THEN RETURN ARRAY['schedule_updates']; END IF;
    WHEN 'applicant_attendance_logs' THEN
      IF inserted OR previous->>'clock_out_at' IS DISTINCT FROM current_row->>'clock_out_at' THEN RETURN ARRAY['clock_in_out_alerts']; END IF;
    WHEN 'worker_requests' THEN
      IF inserted AND current_row->>'request_type' = 'time_off' THEN RETURN ARRAY['time_off_requests']; END IF;
    WHEN 'worker_onboarding_step_progress' THEN
      IF current_row #>> '{data,offer_decision}' IN ('accepted','declined')
        AND (inserted OR previous #>> '{data,offer_decision}' IS DISTINCT FROM current_row #>> '{data,offer_decision}')
      THEN RETURN ARRAY['offer_' || (current_row #>> '{data,offer_decision}')]; END IF;
    WHEN 'worker_shift_assignments' THEN
      IF inserted OR status_changed THEN RETURN ARRAY['assignment_start_end']; END IF;
    WHEN 'clients' THEN
      IF inserted THEN RETURN ARRAY['new_client_added']; END IF;
    WHEN 'facility' THEN
      IF inserted OR (previous - ARRAY['updated_at','created_at']) IS DISTINCT FROM (current_row - ARRAY['updated_at','created_at']) THEN RETURN ARRAY['facility_updates']; END IF;
    WHEN 'job_requisitions' THEN
      IF inserted THEN RETURN ARRAY['new_job_order']; END IF;
      IF status_changed AND current_row->>'status' = 'filled' THEN RETURN ARRAY['job_order_status_update','job_order_filled']; END IF;
      IF status_changed THEN RETURN ARRAY['job_order_status_update']; END IF;
    WHEN 'compliance_checks' THEN
      IF current_row->>'check_type' = 'background' AND current_row->>'status' IN ('passed','failed') AND (inserted OR status_changed) THEN RETURN ARRAY['background_check_completed']; END IF;
    WHEN 'worker_credentials', 'worker_portal_documents', 'worker_profession_document_uploads' THEN
      IF inserted THEN RETURN ARRAY['compliance_document_uploaded']; END IF;
    ELSE NULL;
  END CASE;
  RETURN ARRAY[]::text[];
END;
$$;
REVOKE ALL ON FUNCTION notification_private.events_for_change(text,jsonb,jsonb) FROM PUBLIC;

CREATE FUNCTION notification_private.notify_source_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  row_data jsonb := to_jsonb(NEW);
  old_data jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
  event_id text;
  path text;
BEGIN
  IF row_data->>'tenant_id' IS NULL THEN RETURN NEW; END IF;
  path := CASE TG_TABLE_NAME
    WHEN 'job_applications' THEN '/admin_recruiter/applications'
    WHEN 'application_status_history' THEN '/admin_recruiter/applications'
    WHEN 'interview_schedules' THEN '/admin_recruiter/calendar'
    WHEN 'clients' THEN '/admin_recruiter/clients'
    WHEN 'facility' THEN '/admin_recruiter/facilities'
    WHEN 'job_requisitions' THEN '/admin_recruiter/jobs'
    WHEN 'applicant_attendance_logs' THEN '/admin_recruiter/attendance'
    WHEN 'workers' THEN '/admin_recruiter/workers'
    WHEN 'worker_onboarding_step_progress' THEN '/admin_recruiter/candidates/' || (row_data->>'worker_id') || '/hire-journey'
    ELSE '/admin_recruiter/scheduling' END;
  IF TG_TABLE_NAME IN ('compliance_checks','worker_credentials','worker_portal_documents','worker_profession_document_uploads') THEN
    path := '/admin_recruiter/candidates/' || (row_data->>'worker_id') || '/hire-journey';
  END IF;
  FOREACH event_id IN ARRAY notification_private.events_for_change(TG_TABLE_NAME,old_data,row_data) LOOP
    INSERT INTO public.notifications(tenant_id,user_id,type,title,body,link,is_read)
    SELECT (row_data->>'tenant_id')::uuid, recipients.id, event_id,
      initcap(replace(event_id,'_',' ')), 'A record was updated in your organization.', path, false
    FROM (
      SELECT u.id FROM public.users u JOIN public.staff_roles s ON (s.storage_key = u.role::text OR s.key = u.role::text OR u.role::text = ANY(s.aliases)) AND s.is_staff AND s.is_active
      WHERE u.tenant_id = (row_data->>'tenant_id')::uuid AND u.is_active IS DISTINCT FROM false
      UNION
      SELECT r.user_id FROM public.user_roles r JOIN public.staff_roles s ON (s.storage_key = r.role::text OR s.key = r.role::text OR r.role::text = ANY(s.aliases)) AND s.is_staff AND s.is_active
      JOIN public.users u ON u.id = r.user_id AND u.is_active IS DISTINCT FROM false
      WHERE r.tenant_id = (row_data->>'tenant_id')::uuid AND r.is_active IS DISTINCT FROM false
    ) recipients;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.notify_source_change() FROM PUBLIC;

DO $$
DECLARE source text;
BEGIN
  FOREACH source IN ARRAY ARRAY['job_applications','application_status_history','interview_schedules','workers','employee_schedule_shifts','applicant_attendance_logs','worker_requests','worker_onboarding_step_progress','worker_shift_assignments','clients','facility','job_requisitions','compliance_checks','worker_credentials','worker_portal_documents','worker_profession_document_uploads'] LOOP
    EXECUTE format('CREATE TRIGGER notify_staff_change AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION notification_private.notify_source_change()',source);
  END LOOP;
END;
$$;
