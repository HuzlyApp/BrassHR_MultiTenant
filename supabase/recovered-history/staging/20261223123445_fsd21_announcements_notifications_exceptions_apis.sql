
CREATE FUNCTION workforce_private.announcement_visible(p_tenant uuid,p_audience text,p_client uuid,p_facility uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN
 IF r IS NULL THEN RETURN false; END IF;
 IF workforce_private.staff_allowed(p_tenant,p_facility) AND (p_facility IS NOT NULL OR r IN ('admin','god_admin')) THEN RETURN true; END IF;
 IF p_audience IN ('all','clients') THEN
  IF p_facility IS NOT NULL AND workforce_private.client_allowed(p_tenant,p_client,p_facility,'view') THEN RETURN true; END IF;
  IF p_facility IS NULL AND EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND (p_client IS NULL OR f.client_id=p_client) AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,'view')) THEN RETURN true; END IF;
 END IF;
 IF p_audience IN ('all','workers') AND EXISTS(SELECT 1 FROM public.workers w WHERE w.tenant_id=p_tenant AND workforce_private.worker_allowed(p_tenant,w.id)
 AND ((p_facility IS NULL AND p_client IS NULL) OR EXISTS(SELECT 1 FROM public.employee_schedule_shifts s JOIN public.facility f ON f.tenant_id=s.tenant_id AND f.id=s.facility_id
 WHERE s.tenant_id=p_tenant AND s.worker_id=w.id AND s.is_published AND s.cancelled_at IS NULL AND s.work_date BETWEEN current_date-30 AND current_date+90
 AND (p_facility IS NULL OR s.facility_id=p_facility) AND (p_client IS NULL OR f.client_id=p_client)))) THEN RETURN true; END IF;
 RETURN false;
END $$;
CREATE FUNCTION workforce_private.announcements_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; a public.announcements%ROWTYPE; f uuid:=(p_payload->>'facility_id')::uuid; c uuid:=(p_payload->>'client_id')::uuid;
BEGIN
 IF p_action='list' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.published_at DESC,t.id),'[]') INTO result FROM (
   SELECT * FROM public.announcements an WHERE an.tenant_id=p_tenant AND an.published_at<=now() AND (an.expires_at IS NULL OR an.expires_at>now())
    AND workforce_private.announcement_visible(p_tenant,an.audience,an.client_id,an.facility_id)
    ORDER BY an.published_at DESC,an.id LIMIT 100 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))t; RETURN result;
 ELSIF p_action='create' THEN
  IF NOT workforce_private.staff_allowed(p_tenant,f,true) OR f IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Announcement posting denied; managers must select a scoped facility' USING ERRCODE='42501'; END IF;
  IF f IS NOT NULL THEN SELECT client_id INTO c FROM public.facility WHERE tenant_id=p_tenant AND id=f; END IF;
  INSERT INTO public.announcements(tenant_id,title,body,audience,client_id,facility_id,published_at,expires_at,created_by)
  VALUES(p_tenant,p_payload->>'title',p_payload->>'body',coalesce(p_payload->>'audience','all'),c,f,coalesce((p_payload->>'published_at')::timestamptz,now()),(p_payload->>'expires_at')::timestamptz,auth.uid())
  RETURNING to_jsonb(announcements) INTO result; RETURN result;
 ELSIF p_action='expire' THEN
  SELECT * INTO a FROM public.announcements WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Announcement management denied' USING ERRCODE='42501'; END IF;
  UPDATE public.announcements SET expires_at=greatest(clock_timestamp(),published_at+interval '1 microsecond') WHERE tenant_id=p_tenant AND id=a.id RETURNING to_jsonb(announcements) INTO result; RETURN result;
 ELSE RAISE EXCEPTION 'Unknown announcement action' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION workforce_private.notifications_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; n integer;
BEGIN
 IF p_action='list' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.sent_at DESC,t.id),'[]') INTO result FROM (
   SELECT id,type,title,body,is_read,sent_at,link FROM public.notifications WHERE tenant_id=p_tenant AND user_id=auth.uid() AND in_app_enabled
   ORDER BY sent_at DESC,id LIMIT 100 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))t;
 ELSIF p_action='mark_read' THEN
  UPDATE public.notifications SET is_read=true WHERE tenant_id=p_tenant AND user_id=auth.uid() AND id=(p_payload->>'id')::uuid
   RETURNING jsonb_build_object('id',id,'is_read',is_read,'link',link) INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'Notification not found' USING ERRCODE='P0002'; END IF;
 ELSIF p_action='mark_all_read' THEN
  UPDATE public.notifications SET is_read=true WHERE tenant_id=p_tenant AND user_id=auth.uid() AND NOT is_read;
  GET DIAGNOSTICS n=ROW_COUNT; result:=jsonb_build_object('updated',n);
 ELSE RAISE EXCEPTION 'Unknown notification action' USING ERRCODE='22023'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION workforce_private.exceptions_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; e public.employee_timesheet_entries%ROWTYPE; te public.time_exceptions%ROWTYPE; why text;
BEGIN
 IF p_action='list' THEN
 SELECT coalesce(jsonb_agg(t ORDER BY t.created_at DESC,t.id),'[]') INTO result FROM (
  SELECT * FROM public.time_exceptions WHERE tenant_id=p_tenant AND workforce_private.staff_allowed(p_tenant,facility_id)
   AND (facility_id IS NOT NULL OR r IN ('admin','god_admin')) ORDER BY created_at DESC,id LIMIT 500)t; RETURN result;
 ELSIF p_action='create' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=(p_payload->>'entry_id')::uuid;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Exception entry denied' USING ERRCODE='42501'; END IF;
  INSERT INTO public.time_exceptions(tenant_id,worker_id,entry_id,facility_id,exception_type,details,created_by)
   VALUES(p_tenant,e.worker_id,e.id,e.facility_id,p_payload->>'exception_type',p_payload->>'details',auth.uid())
   RETURNING to_jsonb(time_exceptions) INTO result; RETURN result;
 ELSIF p_action='resolve' THEN
  why:=workforce_private.reason(p_payload);
  UPDATE public.time_exceptions SET status=p_payload->>'status',resolved_by=auth.uid(),resolved_at=now(),resolution_notes=why
   WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid AND status='open'
   AND p_payload->>'status' IN ('resolved','dismissed') AND workforce_private.staff_allowed(p_tenant,facility_id,true)
   AND (facility_id IS NOT NULL OR r IN ('admin','god_admin')) RETURNING to_jsonb(time_exceptions) INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'Exception unavailable or outside permitted scope' USING ERRCODE='42501'; END IF; RETURN result;
 ELSE RAISE EXCEPTION 'Unknown time exception action' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.workforce_announcements(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.announcements_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_announcements(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_announcements(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.announcements_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.announcements_api(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.workforce_notifications(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.notifications_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_notifications(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_notifications(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.notifications_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.notifications_api(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.workforce_time_exceptions(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.exceptions_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_time_exceptions(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_time_exceptions(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.exceptions_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.exceptions_api(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.announcement_visible(uuid,text,uuid,uuid) FROM PUBLIC,anon;
NOTIFY pgrst,'reload schema';;

