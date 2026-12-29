
SET lock_timeout='5s';
CREATE FUNCTION workforce_private.actor_role(p_tenant uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; m public.user_roles%ROWTYPE; v_role text;
BEGIN
 IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RETURN NULL; END IF;
 SELECT * INTO u FROM public.users WHERE id=auth.uid() AND is_active AND NOT must_change_password;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenants WHERE id=p_tenant AND is_active) THEN RETURN NULL; END IF;
 IF u.god_admin THEN RETURN 'god_admin'; END IF;
 SELECT * INTO m FROM public.user_roles WHERE tenant_id=p_tenant AND user_id=u.id;
 IF FOUND THEN
  IF NOT m.is_active OR m.access_expires_at<=now() THEN RETURN NULL; END IF;
  v_role:=m.role;
 ELSE
  IF u.tenant_id IS DISTINCT FROM p_tenant THEN RETURN NULL; END IF;
  v_role:=u.role;
 END IF;
 IF EXISTS(SELECT 1 FROM public.tenant_roles WHERE tenant_id=p_tenant AND tenant_roles.role_key=v_role AND is_admin) THEN RETURN 'admin'; END IF;
 SELECT sr.key INTO v_role FROM public.staff_roles sr WHERE sr.is_active AND (sr.key=v_role OR sr.storage_key=v_role OR v_role=ANY(sr.aliases)) ORDER BY sr.is_admin DESC LIMIT 1;
 RETURN coalesce(v_role,m.role,u.role);
END $$;
CREATE FUNCTION workforce_private.staff_allowed(p_tenant uuid,p_facility uuid DEFAULT NULL,p_write boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN
 IF r IN ('admin','god_admin') THEN RETURN true; END IF;
 IF r IS NULL OR r NOT IN ('manager','scheduler') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_role_permissions rp WHERE rp.tenant_id=p_tenant AND rp.role_key=r AND rp.resource_key='scheduling' AND rp.can_view AND (NOT p_write OR rp.can_edit)) THEN RETURN false; END IF;
 IF p_facility IS NULL THEN RETURN true; END IF;
 RETURN EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=p_facility AND
 (EXISTS(SELECT 1 FROM public.external_user_scopes s WHERE s.tenant_id=p_tenant AND s.user_id=auth.uid() AND s.scope_type='location' AND s.scope_value=f.id::text)
 OR EXISTS(SELECT 1 FROM public.facility_manager_facilities a WHERE a.tenant_id=p_tenant AND a.user_id=auth.uid() AND a.facility_id=f.id)));
END $$;
CREATE FUNCTION workforce_private.worker_allowed(p_tenant uuid,p_worker uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT workforce_private.actor_role(p_tenant) IS NOT NULL AND EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
 WHERE w.tenant_id=p_tenant AND w.id=p_worker AND c.user_id=auth.uid() AND w.status='active' AND w.archived_at IS NULL);
$$;
CREATE FUNCTION workforce_private.client_allowed(p_tenant uuid,p_client uuid,p_facility uuid,p_capability text DEFAULT 'view') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE perm public.client_portal_permissions%ROWTYPE; r text:=workforce_private.actor_role(p_tenant); owner_client boolean;
BEGIN
 IF r IS NULL OR r NOT IN ('client','client_portal','facility_manager') THEN RETURN false; END IF;
 SELECT EXISTS(SELECT 1 FROM public.clients c WHERE c.tenant_id=p_tenant AND c.id=p_client AND c.user_id=auth.uid() AND c.archived_at IS NULL) INTO owner_client;
 IF NOT owner_client AND NOT EXISTS(SELECT 1 FROM public.facility_manager_accounts a WHERE a.tenant_id=p_tenant AND a.client_id=p_client AND a.user_id=auth.uid()) THEN RETURN false; END IF;
 IF p_facility IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=p_facility AND f.client_id=p_client AND f.archived_at IS NULL) THEN RETURN false; END IF;
 IF NOT owner_client AND (p_facility IS NULL OR NOT EXISTS(SELECT 1 FROM public.facility_manager_facilities a WHERE a.tenant_id=p_tenant AND a.client_id=p_client AND a.user_id=auth.uid() AND a.facility_id=p_facility)) THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing') THEN RETURN false; END IF;
 IF p_capability='view' THEN RETURN true; END IF;
 SELECT * INTO perm FROM public.client_portal_permissions WHERE tenant_id=p_tenant AND client_id=p_client AND user_id=auth.uid();
 IF NOT FOUND OR perm.mode='view_only' THEN RETURN false; END IF;
 IF perm.mode='full' THEN RETURN true; END IF;
 RETURN CASE p_capability WHEN 'shifts' THEN perm.can_manage_shifts WHEN 'assignments' THEN perm.can_approve_assignments
 WHEN 'flags' THEN perm.can_flag_workers WHEN 'timesheets' THEN perm.can_approve_timesheets WHEN 'download' THEN perm.can_download ELSE false END;
END $$;
CREATE FUNCTION workforce_private.sheet_allowed(p_tenant uuid,p_sheet uuid,p_write boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(workforce_private.staff_allowed(p_tenant,NULL,p_write),false) THEN RETURN false; END IF;
 IF workforce_private.actor_role(p_tenant) IN ('admin','god_admin') THEN RETURN EXISTS(SELECT 1 FROM public.timesheets WHERE tenant_id=p_tenant AND id=p_sheet); END IF;
 RETURN EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
 AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet AND (e.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,p_write)));
END $$;
CREATE FUNCTION workforce_private.period_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; t uuid; day_from date; day_to date;
BEGIN
 IF TG_OP='DELETE' THEN d:=to_jsonb(OLD); ELSE d:=to_jsonb(NEW); END IF;
 t:=(d->>'tenant_id')::uuid;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(t::text,210021));
 IF TG_TABLE_NAME='pay_periods' THEN
  IF EXISTS(SELECT 1 FROM public.pay_periods p WHERE p.tenant_id=t AND p.id IS DISTINCT FROM (d->>'id')::uuid AND daterange(p.period_start,p.period_end,'[]') && daterange((d->>'period_start')::date,(d->>'period_end')::date,'[]')) THEN
    RAISE EXCEPTION 'Pay periods cannot overlap' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='timesheets' THEN day_from:=(d->>'period_start')::date; day_to:=(d->>'period_end')::date;
 ELSE day_from:=coalesce((d->>'work_date')::date,(d->>'attendance_date')::date); day_to:=day_from; END IF;
 IF EXISTS(SELECT 1 FROM public.pay_periods p WHERE p.tenant_id=t AND p.status IN ('locked','exported') AND daterange(p.period_start,p.period_end,'[]') && daterange(day_from,day_to,'[]')) THEN
  RAISE EXCEPTION 'Pay period is locked' USING ERRCODE='P0001'; END IF;
 IF TG_OP='UPDATE' THEN
  d:=to_jsonb(OLD);
  day_from:=coalesce((d->>'work_date')::date,(d->>'attendance_date')::date,(d->>'period_start')::date); day_to:=coalesce((d->>'period_end')::date,day_from);
  IF EXISTS(SELECT 1 FROM public.pay_periods p WHERE p.tenant_id=t AND p.status IN ('locked','exported') AND daterange(p.period_start,p.period_end,'[]') && daterange(day_from,day_to,'[]')) THEN
   RAISE EXCEPTION 'Original pay period is locked' USING ERRCODE='P0001'; END IF;
 END IF;
 IF TG_TABLE_NAME='timesheets' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS NOT NULL AND ROW(NEW.regular_minutes,NEW.overtime_minutes,NEW.break_minutes,NEW.status) IS DISTINCT FROM ROW(OLD.regular_minutes,OLD.overtime_minutes,OLD.break_minutes,OLD.status) THEN
    RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001'; END IF;
  ELSIF TG_OP='DELETE' AND (d->>'locked_at') IS NOT NULL THEN RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001';
  END IF;
 END IF;
 IF TG_TABLE_NAME='employee_timesheet_entries' AND EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=t AND s.id=(d->>'timesheet_id')::uuid AND s.locked_at IS NOT NULL) THEN RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fsd21_period_overlap BEFORE INSERT OR UPDATE ON public.pay_periods FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();
CREATE TRIGGER aa_fsd21_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();
CREATE TRIGGER aa_fsd21_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.applicant_attendance_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();
CREATE TRIGGER aa_fsd21_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.timesheets FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();

CREATE FUNCTION workforce_private.audit_time_entry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; old_d jsonb; t uuid; sheet uuid;
BEGIN
 IF TG_OP<>'INSERT' THEN old_d:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN d:=to_jsonb(NEW); ELSE d:=old_d; END IF;
 IF TG_OP='UPDATE' AND (d-'updated_at')=(old_d-'updated_at') THEN RETURN NULL; END IF;
 t:=(d->>'tenant_id')::uuid; sheet:=(d->>'timesheet_id')::uuid;
 INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,entry_id,actor_id,action,reason,before_data,after_data)
 VALUES(t,CASE WHEN EXISTS(SELECT 1 FROM public.timesheets WHERE tenant_id=t AND id=sheet) THEN sheet ELSE NULL END,CASE WHEN TG_OP='DELETE' THEN NULL ELSE (d->>'id')::uuid END,auth.uid(),lower(TG_OP),coalesce(nullif(current_setting('workforce.edit_reason',true),''),'System time synchronization'),old_d,CASE WHEN TG_OP='DELETE' THEN NULL ELSE d END);
 RETURN NULL;
END $$;
CREATE TRIGGER zz_fsd21_entry_audit AFTER INSERT OR UPDATE OR DELETE ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.audit_time_entry();
CREATE FUNCTION workforce_private.dnr_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid;
BEGIN
 IF NEW.worker_id IS NULL THEN RETURN NEW; END IF;
 SELECT client_id INTO c FROM public.facility WHERE tenant_id=NEW.tenant_id AND id=NEW.facility_id;
 IF EXISTS(SELECT 1 FROM public.do_not_return d WHERE d.tenant_id=NEW.tenant_id AND d.worker_id=NEW.worker_id AND d.client_id=c AND d.active AND (d.facility_id IS NULL OR d.facility_id=NEW.facility_id)) THEN
  RAISE EXCEPTION 'Worker is marked do-not-return for this client or facility' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fsd21_dnr_guard BEFORE INSERT OR UPDATE OF worker_id,facility_id ON public.employee_schedule_shifts FOR EACH ROW EXECUTE FUNCTION workforce_private.dnr_guard();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION workforce_private.actor_role(uuid),workforce_private.staff_allowed(uuid,uuid,boolean),workforce_private.worker_allowed(uuid,uuid),workforce_private.client_allowed(uuid,uuid,uuid,text),workforce_private.sheet_allowed(uuid,uuid,boolean) TO authenticated,service_role;
NOTIFY pgrst,'reload schema';

ALTER TABLE public.punch_edits ALTER COLUMN actor_id DROP NOT NULL;
CREATE FUNCTION workforce_private.audit_punch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid; emp uuid; d jsonb; before_d jsonb;
BEGIN
 before_d:=to_jsonb(OLD); t:=OLD.tenant_id;
 IF TG_OP='UPDATE' THEN
  d:=to_jsonb(NEW);
  IF ROW(OLD.clock_in_at,OLD.clock_out_at,OLD.break_seconds,OLD.status) IS NOT DISTINCT FROM ROW(NEW.clock_in_at,NEW.clock_out_at,NEW.break_seconds,NEW.status) THEN RETURN NULL; END IF;
 ELSE d:='{}'::jsonb; END IF;
 SELECT id INTO emp FROM public.workers WHERE tenant_id=t AND candidate_id=OLD.worker_id;
 IF emp IS NOT NULL THEN
 INSERT INTO public.punch_edits(tenant_id,attendance_id,worker_id,actor_id,reason,before_data,after_data)
 VALUES(t,OLD.id,emp,auth.uid(),coalesce(nullif(current_setting('workforce.edit_reason',true),''),'System clock event'),before_d,d);
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER zz_fsd21_punch_audit AFTER UPDATE OR DELETE ON public.applicant_attendance_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.audit_punch();
CREATE FUNCTION workforce_private.prevent_audit_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Audit and export records are immutable' USING ERRCODE='42501'; END $$;
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.timesheet_edit_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.punch_edits FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.timesheet_approvals FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.export_rows FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.export_batches FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE OR REPLACE FUNCTION workforce_private.validate_row_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW); pair record; ref_tenant uuid; f_client uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN RAISE EXCEPTION 'Tenant identity is immutable' USING ERRCODE='23514'; END IF;
 FOR pair IN SELECT * FROM (VALUES
 ('client_id','clients'),('facility_id','facility'),('department_id','departments'),('worker_id','workers'),
 ('shift_id','employee_schedule_shifts'),('timesheet_id','timesheets'),('entry_id','employee_timesheet_entries'),
 ('attendance_id','applicant_attendance_logs'),('pay_period_id','pay_periods'),('batch_id','export_batches')) x(k,t)
 LOOP
  IF d->>pair.k IS NOT NULL AND NOT
 (TG_TABLE_NAME='punch_edits' AND pair.k='attendance_id' AND d->'after_data'='{}'::jsonb) THEN
   EXECUTE format('SELECT tenant_id FROM public.%I WHERE id=$1 AND tenant_id=$2',pair.t) INTO ref_tenant USING (d->>pair.k)::uuid,NEW.tenant_id;
   IF ref_tenant IS DISTINCT FROM NEW.tenant_id THEN RAISE EXCEPTION 'Reference % does not belong to tenant',pair.k USING ERRCODE='23503'; END IF;
  END IF;
 END LOOP;
 IF d->>'facility_id' IS NOT NULL AND d->>'client_id' IS NOT NULL THEN
  SELECT client_id INTO f_client FROM public.facility WHERE tenant_id=NEW.tenant_id AND id=(d->>'facility_id')::uuid;
  IF f_client IS DISTINCT FROM (d->>'client_id')::uuid THEN RAISE EXCEPTION 'Facility does not belong to client' USING ERRCODE='23514'; END IF;
 END IF;
 IF d->>'shift_id' IS NOT NULL AND d->>'facility_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.employee_schedule_shifts s WHERE s.tenant_id=NEW.tenant_id AND s.id=(d->>'shift_id')::uuid AND s.facility_id=(d->>'facility_id')::uuid) THEN
  RAISE EXCEPTION 'Shift facility mismatch' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=now();
 RETURN NEW;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION workforce_private.actor_role(uuid),workforce_private.staff_allowed(uuid,uuid,boolean),workforce_private.worker_allowed(uuid,uuid),workforce_private.client_allowed(uuid,uuid,uuid,text),workforce_private.sheet_allowed(uuid,uuid,boolean) TO authenticated,service_role;;

