-- Complete event sources and durable delivery. Only the service-role worker may process jobs.
ALTER TABLE public.notifications ADD COLUMN event_key text, ADD COLUMN push_enabled boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX notifications_event_key_idx ON public.notifications(tenant_id,user_id,event_key) WHERE event_key IS NOT NULL;
ALTER TABLE public.notification_preferences ADD COLUMN digest_frequency text NOT NULL DEFAULT 'daily' CHECK (digest_frequency IN ('daily','weekly'));
ALTER TABLE public.job_requisitions ADD COLUMN cancelled_at timestamptz, ADD COLUMN cancellation_reason text;

CREATE TABLE public.notification_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  keys jsonb NOT NULL CHECK (keys ? 'auth' AND keys ? 'p256dh'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,user_id,endpoint)
);
CREATE INDEX notification_push_subscriptions_user_idx ON public.notification_push_subscriptions(user_id);
ALTER TABLE public.notification_push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_push_subscriptions FROM anon,authenticated;
GRANT ALL ON public.notification_push_subscriptions TO service_role;

CREATE TABLE public.notification_delivery_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_id uuid REFERENCES public.notifications(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK(channel IN ('push','digest')),
  dedupe_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','sent','skipped','failed')),
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,user_id,channel,dedupe_key)
);
CREATE INDEX notification_delivery_jobs_pending_idx ON public.notification_delivery_jobs(available_at) WHERE status IN ('pending','processing');
CREATE INDEX notification_delivery_jobs_notification_idx ON public.notification_delivery_jobs(notification_id);
CREATE INDEX notification_delivery_jobs_user_idx ON public.notification_delivery_jobs(user_id);
ALTER TABLE public.notification_delivery_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_delivery_jobs FROM anon,authenticated;
GRANT ALL ON public.notification_delivery_jobs TO service_role;

-- Extend the existing email/chat stores with a client anchor rather than duplicating messaging.
ALTER TABLE public.candidate_communications ADD COLUMN client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.candidate_communications ALTER COLUMN worker_id DROP NOT NULL;
ALTER TABLE public.candidate_communications ADD CONSTRAINT communications_contact_required CHECK(worker_id IS NOT NULL OR client_id IS NOT NULL);
ALTER TABLE public.applicant_messages ADD COLUMN client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE;
ALTER TABLE public.applicant_messages ALTER COLUMN worker_id DROP NOT NULL;
ALTER TABLE public.applicant_messages ADD CONSTRAINT applicant_messages_contact_required CHECK(worker_id IS NOT NULL OR client_id IS NOT NULL);
CREATE INDEX candidate_communications_client_idx ON public.candidate_communications(tenant_id,client_id,created_at) WHERE client_id IS NOT NULL;
CREATE INDEX applicant_messages_client_idx ON public.applicant_messages(tenant_id,client_id,created_at) WHERE client_id IS NOT NULL;

CREATE FUNCTION notification_private.assert_client_message_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF NEW.client_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.clients c WHERE c.id=NEW.client_id AND c.tenant_id=NEW.tenant_id) THEN
    RAISE EXCEPTION 'Client does not belong to this organization';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.assert_client_message_scope() FROM PUBLIC;
CREATE TRIGGER assert_client_message_scope BEFORE INSERT OR UPDATE ON public.candidate_communications FOR EACH ROW EXECUTE FUNCTION notification_private.assert_client_message_scope();
CREATE TRIGGER assert_client_message_scope BEFORE INSERT OR UPDATE ON public.applicant_messages FOR EACH ROW EXECUTE FUNCTION notification_private.assert_client_message_scope();

-- Preserve the original event preference mapping; push and desktop are separate delivery decisions.
ALTER FUNCTION notification_private.apply_preferences() RENAME TO apply_preferences_base;
CREATE FUNCTION notification_private.apply_preferences() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE prefs jsonb; category_id text; event_id text := NEW.type;
BEGIN
  event_id := CASE event_id WHEN 'profession_document_expired' THEN 'document_expiring' WHEN 'candidate_agreement_signed' THEN 'contract_agreement_updates' ELSE event_id END;
  category_id := CASE
    WHEN event_id=ANY(ARRAY['new_application','application_status_changed','interview_scheduled','interview_rescheduled_canceled','offer_sent','offer_accepted','offer_declined','candidate_withdrawn']) THEN 'recruitment'
    WHEN event_id=ANY(ARRAY['new_worker_onboarded','assignment_start_end','schedule_updates','clock_in_out_alerts','time_off_requests','no_show_late_alerts','certification_expiring','document_expiring']) THEN 'workers'
    WHEN event_id=ANY(ARRAY['new_client_added','new_job_order','job_order_status_update','facility_updates','job_order_filled','job_order_canceled','client_message','contract_agreement_updates']) THEN 'client_orders'
    WHEN event_id=ANY(ARRAY['certification_expiring_soon','background_check_completed','compliance_document_uploaded','i9_verification_completed']) THEN 'compliance'
    ELSE NULL END;
  SELECT settings INTO prefs FROM public.notification_preferences WHERE tenant_id=NEW.tenant_id AND user_id=NEW.user_id;
  NEW.in_app_enabled := category_id IS NULL OR (coalesce((prefs#>>ARRAY['inApp','categoriesEnabled',category_id])::boolean,true) AND coalesce((prefs#>>ARRAY['inApp','events',event_id])::boolean,true));
  NEW.push_enabled := coalesce((prefs->>'pushEnabled')::boolean,true) AND (category_id IS NULL OR (coalesce((prefs#>>ARRAY['push','categoriesEnabled',category_id])::boolean,true) AND coalesce((prefs#>>ARRAY['push','events',event_id])::boolean,true)));
  NEW.desktop_enabled := NEW.push_enabled AND coalesce((prefs->>'desktopPush')::boolean,true);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.apply_preferences() FROM PUBLIC;
DROP TRIGGER notifications_apply_preferences ON public.notifications;
CREATE TRIGGER notifications_apply_preferences BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION notification_private.apply_preferences();

CREATE FUNCTION notification_private.queue_push() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.push_enabled AND EXISTS(SELECT 1 FROM public.notification_push_subscriptions s WHERE s.tenant_id=NEW.tenant_id AND s.user_id=NEW.user_id) THEN
    INSERT INTO public.notification_delivery_jobs(tenant_id,user_id,notification_id,channel,dedupe_key)
    VALUES(NEW.tenant_id,NEW.user_id,NEW.id,'push',NEW.id::text) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.queue_push() FROM PUBLIC;
CREATE TRIGGER notifications_queue_push AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION notification_private.queue_push();

CREATE FUNCTION notification_private.emit_event(tid uuid,event_id text,event_title text,event_link text,dedupe text DEFAULT NULL,event_body text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SET search_path='' AS $$
DECLARE n integer;
BEGIN
  INSERT INTO public.notifications(tenant_id,user_id,type,title,body,link,is_read,event_key)
  SELECT tid,recipients.id,event_id,event_title,event_body,event_link,false,dedupe FROM (
    SELECT u.id FROM public.users u JOIN public.staff_roles s ON (s.storage_key=u.role::text OR s.key=u.role::text OR u.role::text=ANY(s.aliases)) AND s.is_staff AND s.is_active
      WHERE u.tenant_id=tid AND u.is_active IS DISTINCT FROM false
    UNION
    SELECT r.user_id FROM public.user_roles r JOIN public.staff_roles s ON (s.storage_key=r.role::text OR s.key=r.role::text OR r.role::text=ANY(s.aliases)) AND s.is_staff AND s.is_active
      JOIN public.users u ON u.id=r.user_id AND u.is_active IS DISTINCT FROM false WHERE r.tenant_id=tid AND r.is_active IS DISTINCT FROM false
  ) recipients ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.emit_event(uuid,text,text,text,text,text) FROM PUBLIC;
GRANT USAGE ON SCHEMA notification_private TO service_role;
GRANT EXECUTE ON FUNCTION notification_private.emit_event(uuid,text,text,text,text,text) TO service_role;

ALTER FUNCTION notification_private.events_for_change(text,jsonb,jsonb) RENAME TO events_for_change_base;
CREATE FUNCTION notification_private.events_for_change(source text,previous jsonb,current_row jsonb)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE events text[] := notification_private.events_for_change_base(source,previous,current_row);
BEGIN
  IF source='job_requisitions' AND current_row->>'cancelled_at' IS NOT NULL AND previous->>'cancelled_at' IS DISTINCT FROM current_row->>'cancelled_at' THEN events:=array_append(events,'job_order_canceled'); END IF;
  IF source='applicant_workflow_step_records' AND current_row->>'status'='completed'
    AND current_row->>'review_decision' IN ('complete','approve','verify')
    AND (previous->>'review_decision' IS DISTINCT FROM current_row->>'review_decision' OR previous->>'status' IS DISTINCT FROM 'completed')
    AND (current_row->>'step_type' ILIKE '%i9%' OR current_row->>'snapshot_step_id' ILIKE '%i9%' OR current_row->>'title' ILIKE '%I-9%')
    THEN events:=array_append(events,'i9_verification_completed'); END IF;
  IF source IN ('applicant_messages','candidate_communications') AND previous IS NULL AND current_row->>'client_id' IS NOT NULL
    AND ((source='applicant_messages' AND current_row->>'sender_role'='applicant') OR (source='candidate_communications' AND current_row->>'direction'='inbound'))
    THEN events:=array_append(events,'client_message'); END IF;
  IF source='legal_documents' AND current_row->>'is_published'='true'
    AND (previous IS NULL OR (previous-ARRAY['updated_at','updated_by']) IS DISTINCT FROM (current_row-ARRAY['updated_at','updated_by']))
    THEN events:=array_append(events,'contract_agreement_updates'); END IF;
  RETURN events;
END;
$$;
REVOKE ALL ON FUNCTION notification_private.events_for_change(text,jsonb,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION notification_private.notify_source_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE row_data jsonb:=to_jsonb(NEW); old_data jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) ELSE NULL END; event_id text; path text; wid uuid;
BEGIN
  IF row_data->>'tenant_id' IS NULL THEN RETURN NEW; END IF;
  wid:=nullif(row_data->>'worker_id','')::uuid;
  IF TG_TABLE_NAME='applicant_workflow_step_records' THEN
    SELECT worker_id INTO wid FROM public.applicant_workflow_instances WHERE id=NEW.workflow_instance_id AND tenant_id=NEW.tenant_id;
  END IF;
  path:=CASE TG_TABLE_NAME
    WHEN 'job_applications' THEN '/admin_recruiter/applications' WHEN 'application_status_history' THEN '/admin_recruiter/applications'
    WHEN 'interview_schedules' THEN '/admin_recruiter/calendar' WHEN 'clients' THEN '/admin_recruiter/clients'
    WHEN 'facility' THEN '/admin_recruiter/facilities' WHEN 'job_requisitions' THEN '/admin_recruiter/jobs/'||(row_data->>'id')
    WHEN 'applicant_attendance_logs' THEN '/admin_recruiter/attendance' WHEN 'workers' THEN '/admin_recruiter/workers'
    WHEN 'candidate_communications' THEN '/admin_recruiter/clients/'||(row_data->>'client_id')
    WHEN 'applicant_messages' THEN '/admin_recruiter/clients/'||(row_data->>'client_id')
    WHEN 'legal_documents' THEN '/admin_recruiter/legal-documents' ELSE '/admin_recruiter/scheduling' END;
  IF TG_TABLE_NAME IN ('compliance_checks','worker_credentials','worker_portal_documents','worker_profession_document_uploads','worker_onboarding_step_progress','applicant_workflow_step_records') THEN
    path:='/admin_recruiter/candidates/'||wid::text||'/hire-journey';
  END IF;
  FOREACH event_id IN ARRAY notification_private.events_for_change(TG_TABLE_NAME,old_data,row_data) LOOP
    PERFORM notification_private.emit_event((row_data->>'tenant_id')::uuid,event_id,initcap(replace(event_id,'_',' ')),path,NULL,'A record was updated in your organization.');
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE TRIGGER notify_staff_change AFTER INSERT OR UPDATE ON public.applicant_workflow_step_records FOR EACH ROW EXECUTE FUNCTION notification_private.notify_source_change();
CREATE TRIGGER notify_staff_change AFTER INSERT OR UPDATE ON public.candidate_communications FOR EACH ROW EXECUTE FUNCTION notification_private.notify_source_change();
CREATE TRIGGER notify_staff_change AFTER INSERT OR UPDATE ON public.applicant_messages FOR EACH ROW EXECUTE FUNCTION notification_private.notify_source_change();
CREATE TRIGGER notify_staff_change AFTER INSERT OR UPDATE ON public.legal_documents FOR EACH ROW EXECUTE FUNCTION notification_private.notify_source_change();

-- Service-only scheduler: 30-day credential/document warnings, 7-day compliance warnings,
-- attendance 15 minutes late / 60 minutes no-show, and recorded assignment dates. Same Eastern clock as attendance UI.
CREATE FUNCTION public.enqueue_scheduled_notifications(p_now timestamptz DEFAULT now(),p_tenant_id uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r record; today date:=(p_now AT TIME ZONE 'America/New_York')::date; n integer:=0; start_at timestamptz; first_clock timestamptz; event_name text; key text;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtext('notification-scheduler')) THEN RETURN 0; END IF;
  FOR r IN
    SELECT 'credential' AS source,id,tenant_id,worker_id,expiry_date AS expiry,license_name AS title FROM public.worker_credentials
      WHERE (p_tenant_id IS NULL OR tenant_id=p_tenant_id) AND expiry_date BETWEEN today AND today+30 AND status NOT IN ('rejected','needs_revision')
    UNION ALL
    SELECT 'license',id,tenant_id,worker_id,expires_at,coalesce(certification_name,license_type) FROM public.worker_license_records
      WHERE (p_tenant_id IS NULL OR tenant_id=p_tenant_id) AND expires_at BETWEEN today AND today+30 AND status NOT IN ('rejected','needs_revision')
    UNION ALL
    SELECT 'document',id,tenant_id,worker_id,expiry_date,coalesce(original_file_name,'Document') FROM public.worker_profession_document_uploads
      WHERE (p_tenant_id IS NULL OR tenant_id=p_tenant_id) AND expiry_date BETWEEN today AND today+30 AND status<>'rejected'
  LOOP
    event_name:=CASE WHEN r.source='document' THEN 'document_expiring' ELSE 'certification_expiring' END;
    key:=r.source||':'||r.id||':'||r.expiry;
    n:=n+notification_private.emit_event(r.tenant_id,event_name,'Expiring: '||r.title,'/admin_recruiter/candidates/'||r.worker_id||'/hire-journey',event_name||':'||key,'Expires on '||r.expiry);
    IF r.source<>'document' AND r.expiry<=today+7 THEN
      n:=n+notification_private.emit_event(r.tenant_id,'certification_expiring_soon','Certification expiring soon','/admin_recruiter/candidates/'||r.worker_id||'/hire-journey','certification_expiring_soon:'||key,'Expires on '||r.expiry);
    END IF;
  END LOOP;
  FOR r IN SELECT s.*,w.candidate_id FROM public.employee_schedule_shifts s JOIN public.workers w ON w.id=s.worker_id AND w.tenant_id=s.tenant_id
    WHERE (p_tenant_id IS NULL OR s.tenant_id=p_tenant_id) AND s.work_date BETWEEN today-1 AND today
  LOOP
    start_at:=(r.work_date+r.start_time) AT TIME ZONE 'America/New_York';
    IF p_now<start_at+interval '15 minutes' OR p_now>start_at+interval '24 hours' THEN CONTINUE; END IF;
    SELECT min(clock_in_at) INTO first_clock FROM public.applicant_attendance_logs WHERE tenant_id=r.tenant_id AND worker_id=r.candidate_id
      AND clock_in_at BETWEEN start_at-interval '4 hours' AND start_at+interval '24 hours'
      AND (facility_id IS NULL OR r.facility_id IS NULL OR facility_id=r.facility_id);
    IF first_clock IS NOT NULL AND first_clock<=start_at+interval '15 minutes' THEN CONTINUE; END IF;
    event_name:=CASE WHEN first_clock IS NULL AND p_now>=start_at+interval '60 minutes' THEN 'No show' ELSE 'Late arrival' END;
    n:=n+notification_private.emit_event(r.tenant_id,'no_show_late_alerts',event_name,'/admin_recruiter/attendance','attendance:'||r.id||':'||event_name,r.title);
  END LOOP;
  FOR r IN SELECT * FROM public.worker_shift_assignments WHERE (p_tenant_id IS NULL OR tenant_id=p_tenant_id)
    AND status NOT IN ('cancelled','canceled','declined') AND (start_date=today OR end_date=today)
  LOOP
    IF r.start_date=today THEN n:=n+notification_private.emit_event(r.tenant_id,'assignment_start_end','Assignment starts today','/admin_recruiter/scheduling','assignment:start:'||r.id||':'||today); END IF;
    IF r.end_date=today THEN n:=n+notification_private.emit_event(r.tenant_id,'assignment_start_end','Assignment ends today','/admin_recruiter/scheduling','assignment:end:'||r.id||':'||today); END IF;
  END LOOP;
  -- Snapshot the preceding digest window once a day (or Monday for weekly) at 08:00 in account timezone.
  INSERT INTO public.notification_delivery_jobs(tenant_id,user_id,channel,dedupe_key,created_at)
  SELECT p.tenant_id,p.user_id,'digest',to_char(p_now AT TIME ZONE coalesce(a.timezone,'America/New_York'),'YYYY-MM-DD'),p_now
    FROM public.notification_preferences p JOIN public.users u ON u.id=p.user_id AND u.is_active IS DISTINCT FROM false
    LEFT JOIN public.account_settings a ON a.user_id=p.user_id
    WHERE (p_tenant_id IS NULL OR p.tenant_id=p_tenant_id) AND coalesce((p.settings->>'emailDigest')::boolean,false)
      AND extract(hour FROM p_now AT TIME ZONE coalesce(a.timezone,'America/New_York'))>=8
      AND (p.digest_frequency='daily' OR extract(isodow FROM p_now AT TIME ZONE coalesce(a.timezone,'America/New_York'))=1)
      AND (EXISTS(SELECT 1 FROM public.users m WHERE m.id=p.user_id AND m.tenant_id=p.tenant_id AND m.is_active IS DISTINCT FROM false)
        OR EXISTS(SELECT 1 FROM public.user_roles m WHERE m.user_id=p.user_id AND m.tenant_id=p.tenant_id AND m.is_active IS DISTINCT FROM false))
  ON CONFLICT DO NOTHING;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.enqueue_scheduled_notifications(timestamptz,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_scheduled_notifications(timestamptz,uuid) TO service_role;

CREATE FUNCTION public.claim_notification_delivery_jobs(p_limit integer DEFAULT 50,p_tenant_id uuid DEFAULT NULL)
RETURNS SETOF public.notification_delivery_jobs LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  UPDATE public.notification_delivery_jobs SET status='processing',locked_at=now(),attempts=attempts+1
  WHERE id IN (SELECT id FROM public.notification_delivery_jobs
    WHERE (p_tenant_id IS NULL OR tenant_id=p_tenant_id) AND attempts<5
      AND ((status='pending' AND available_at<=now()) OR (status='processing' AND locked_at<now()-interval '10 minutes'))
    ORDER BY available_at LIMIT least(greatest(p_limit,1),100) FOR UPDATE SKIP LOCKED)
  RETURNING *;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_delivery_jobs(integer,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_delivery_jobs(integer,uuid) TO service_role;
