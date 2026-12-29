-- Separate configurable Client Admin from the existing read-only Client role.
-- Forward fix for the three deployed People/Time migrations; no business data changes.
BEGIN;
CREATE OR REPLACE FUNCTION facility_private.limit_manager_grants() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
 IF NEW.role_key IN ('facility_manager','client_portal') OR
   (NEW.role_key='client_admin' AND left(NEW.resource_key,7)<>'client_') THEN
   NEW.can_view:=false; NEW.can_edit:=false; NEW.can_delete:=false;
 END IF;
 RETURN NEW;
END $$;
INSERT INTO public.staff_roles(key,label,storage_key,is_admin,is_staff,is_assignable,sort_order)
 VALUES('client_admin','Client Admin','client_admin',false,true,true,53)
 ON CONFLICT(key) DO NOTHING;
INSERT INTO public.permission_resources(key,label,description,kind,sort_order) VALUES
('client_dashboard','Client dashboard','View assigned facilities and the client dashboard','module',1000),
('client_schedule','Client schedule','View published coverage for assigned facilities','module',1001),
('client_download','Client downloads','Download authorized schedules, profiles and reports','module',1002),
('client_shifts','Client shifts','Create, edit and cancel client shifts within the configured cutoff','module',1003),
('client_assignments','Assignment approvals','Approve or decline proposed assignments','module',1004),
('client_clock_ins','Client clock-ins','View clock activity in assigned facilities','module',1005),
('client_timesheets','Client timesheets','View authorized worked time and weekly details','module',1006),
('client_approvals','Client timesheet approvals','Approve or return submitted timesheets','module',1007),
('client_attendance','Attendance flags','Flag attendance issues for the agency','module',1008),
('client_people','Client people','View submitted candidates and assigned workers','module',1009),
('client_worker_details','Worker credentials','View authorized worker profiles and credentials','module',1010),
('client_ratings','Worker ratings','Rate workers and provide client feedback','module',1011),
('client_requests','Client staffing requests','Create, edit and cancel staffing requests','module',1012),
('client_standing','Standing authorizations','Manage repeat staffing authorizations','module',1013),
('client_placements','Placement approvals','Approve or reject submitted placements','module',1014),
('client_placement_managers','Manager placement approval','Permit the configured Manager placement workflow','module',1015),
('client_interview_feedback','Interview feedback','Record advisory candidate interview feedback','module',1016),
('client_overtime','Overtime authorization','Authorize overtime within configured limits','module',1017),
('client_changes','Extensions and changes','Request or approve assignment changes','module',1018),
('client_invoices','Client invoices','View client invoices','module',1019),
('client_spend','Client spend and bill rates','View authorized billing, spend and budget information','module',1020),
('client_reports','Client reports','View client workforce and hours reports','module',1021),
('client_users','Client contacts and access','View client contacts and assigned access','module',1022),
('client_audit','Client audit log','View client-scoped audit events','module',1023) ON CONFLICT(key) DO NOTHING;
CREATE OR REPLACE FUNCTION facility_private.seed_client_admin_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 INSERT INTO public.tenant_roles(tenant_id,role_key,label,description,is_system,is_admin)
 VALUES(NEW.id,'client_admin','Client Admin','Configurable client portal access to assigned facilities',true,false)
 ON CONFLICT(tenant_id,role_key) DO NOTHING;
 INSERT INTO public.tenant_role_permissions(tenant_id,role_key,resource_key,can_view,can_edit,can_delete)
 SELECT NEW.id,'client_admin',r.key,true,r.key=ANY(ARRAY['client_shifts','client_assignments','client_approvals','client_attendance','client_ratings','client_requests','client_standing','client_placements','client_placement_managers','client_interview_feedback','client_overtime','client_changes']),r.key=ANY(ARRAY['client_shifts','client_assignments','client_approvals','client_attendance','client_ratings','client_requests','client_standing','client_placements','client_placement_managers','client_interview_feedback','client_overtime','client_changes'])
 FROM public.permission_resources r WHERE left(r.key,7)='client_'
 ON CONFLICT(tenant_id,role_key,resource_key) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION facility_private.seed_client_admin_role() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER seed_client_admin_role AFTER INSERT ON public.tenants FOR EACH ROW EXECUTE FUNCTION facility_private.seed_client_admin_role();
INSERT INTO public.tenant_roles(tenant_id,role_key,label,description,is_system,is_admin)
 SELECT id,'client_admin','Client Admin','Configurable client portal access to assigned facilities',true,false FROM public.tenants
 ON CONFLICT(tenant_id,role_key) DO NOTHING;
INSERT INTO public.tenant_role_permissions(tenant_id,role_key,resource_key,can_view,can_edit,can_delete)
 SELECT t.id,'client_admin',r.key,true,r.key=ANY(ARRAY['client_shifts','client_assignments','client_approvals','client_attendance','client_ratings','client_requests','client_standing','client_placements','client_placement_managers','client_interview_feedback','client_overtime','client_changes']),r.key=ANY(ARRAY['client_shifts','client_assignments','client_approvals','client_attendance','client_ratings','client_requests','client_standing','client_placements','client_placement_managers','client_interview_feedback','client_overtime','client_changes'])
 FROM public.tenants t CROSS JOIN public.permission_resources r WHERE left(r.key,7)='client_'
 ON CONFLICT(tenant_id,role_key,resource_key) DO NOTHING;
CREATE OR REPLACE FUNCTION public.client_admin_feature_allowed(p_actor uuid,p_tenant uuid,p_resource text,p_action text DEFAULT 'view')
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_action IN ('view','edit','delete') AND left(p_resource,7)='client_' AND EXISTS (
 SELECT 1 FROM public.users u JOIN public.tenants t ON t.id=p_tenant AND t.is_active
 LEFT JOIN public.user_roles m ON m.user_id=u.id AND m.tenant_id=p_tenant
 JOIN public.staff_roles s ON s.key='client_admin' AND s.is_active
 JOIN public.tenant_role_permissions g ON g.tenant_id=p_tenant AND g.role_key='client_admin' AND g.resource_key=p_resource
 WHERE u.id=p_actor AND u.is_active AND NOT coalesce(u.must_change_password,false)
 AND coalesce(m.role,CASE WHEN u.tenant_id=p_tenant THEN u.role END)='client_admin'
 AND (m.is_active IS TRUE OR (m.user_id IS NULL AND u.tenant_id=p_tenant))
 AND (m.access_expires_at IS NULL OR m.access_expires_at>now())
 AND g.can_view AND CASE p_action WHEN 'edit' THEN g.can_edit WHEN 'delete' THEN g.can_delete ELSE true END);
$$;
REVOKE ALL ON FUNCTION public.client_admin_feature_allowed(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.client_admin_feature_allowed(uuid,uuid,text,text) TO service_role;
CREATE OR REPLACE FUNCTION facility_private.is_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.users WHERE id = (SELECT auth.uid()) AND role IN ('facility_manager','client_portal','client_admin'))
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid()) AND role IN ('facility_manager','client_portal','client_admin'))
  );
$function$
;
CREATE OR REPLACE FUNCTION facility_private.revoke_membership_access()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN
  IF OLD.role IN ('facility_manager','client_portal','client_admin') AND (TG_OP='DELETE' OR NEW.role IS DISTINCT FROM OLD.role OR NOT NEW.is_active) THEN
    DELETE FROM public.facility_manager_accounts WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
  END IF;
  RETURN coalesce(NEW,OLD);
END $function$
;
CREATE OR REPLACE FUNCTION public.user_is_tenant_staff(p_tenant_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.users u ON u.id = ur.user_id
    JOIN public.staff_roles sr
      ON sr.is_active
     AND sr.is_staff
     AND sr.key NOT IN ('facility_manager', 'client_portal', 'client_admin')
     AND (sr.key = ur.role OR sr.storage_key = ur.role OR ur.role = ANY (sr.aliases))
    WHERE ur.user_id = (SELECT auth.uid())
      AND ur.tenant_id = p_tenant_id
      AND ur.is_active
      AND u.is_active
      AND (ur.access_expires_at IS NULL OR ur.access_expires_at > clock_timestamp())
  ) OR EXISTS (
    SELECT 1
    FROM public.users u
    JOIN public.staff_roles sr
      ON sr.is_active
     AND sr.is_staff
     AND sr.key NOT IN ('facility_manager', 'client_portal', 'client_admin')
     AND (sr.key = u.role OR sr.storage_key = u.role OR u.role = ANY (sr.aliases))
    WHERE u.id = (SELECT auth.uid())
      AND u.tenant_id = p_tenant_id
      AND u.is_active
      AND NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = u.id
          AND ur.tenant_id = p_tenant_id
      )
  );
$function$
;
CREATE OR REPLACE FUNCTION public.facility_workspace(p_actor uuid, p_tenant uuid, p_facility uuid DEFAULT NULL::uuid, p_action text DEFAULT 'view'::text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  actor_role text; is_god boolean; is_manager boolean; allowed boolean;
  target_client uuid; target_user uuid; target_person uuid; kind text;
  result jsonb; facilities jsonb; people jsonb; managers jsonb; activity jsonb;
  client_users jsonb; current_client uuid; target_role text;
BEGIN
  SELECT coalesce(ur.role, CASE WHEN u.tenant_id = p_tenant THEN u.role END), u.god_admin
    INTO actor_role, is_god
  FROM public.users u LEFT JOIN public.user_roles ur ON ur.user_id = u.id AND ur.tenant_id = p_tenant
  WHERE u.id = p_actor AND u.is_active AND NOT u.must_change_password
    AND (ur.access_expires_at IS NULL OR ur.access_expires_at>now())
    AND (ur.is_active IS TRUE OR (ur.user_id IS NULL AND u.tenant_id = p_tenant) OR u.god_admin);
  IF actor_role IS NULL AND NOT coalesce(is_god, false) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  is_manager := actor_role IN ('facility_manager','client_portal','client_admin') AND NOT coalesce(is_god, false);
  IF actor_role IN ('candidate','worker') AND NOT coalesce(is_god, false) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('brass.facility_actor', p_actor::text, true);
  IF p_action NOT IN ('view','options','assign','unassign','access','set_access','access_options','link_client') THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
  END IF;
  IF actor_role IN ('client_portal','client_admin') AND NOT coalesce(is_god,false) AND p_action <> 'view' THEN
    RAISE EXCEPTION 'Client access is read only' USING ERRCODE='42501';
  END IF;
  IF NOT is_manager AND NOT coalesce(is_god, false) THEN
    SELECT EXISTS (SELECT 1 FROM public.tenant_role_permissions tp
      WHERE tp.tenant_id = p_tenant
      AND tp.role_key = CASE WHEN actor_role = 'client' THEN 'recruiter' WHEN actor_role = 'owner' THEN 'admin' ELSE actor_role END
      AND tp.resource_key = CASE WHEN p_action IN ('access','set_access','access_options') THEN 'settings_company' ELSE 'organization' END
      AND CASE WHEN p_action IN ('view','access','options','access_options') THEN (tp.can_view OR tp.can_edit OR tp.can_delete)
        WHEN p_action = 'unassign' THEN tp.can_delete ELSE tp.can_edit END) INTO allowed;
    IF NOT allowed THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501'; END IF;
  END IF;
  IF is_manager AND p_action IN ('access','set_access','access_options','link_client') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_action IN ('access','set_access','access_options') THEN
    target_user := (p_payload->>'userId')::uuid;
    IF p_action <> 'access_options' AND NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.users u ON u.id = ur.user_id
      WHERE ur.user_id = target_user AND ur.tenant_id = p_tenant AND ur.role IN ('facility_manager','client_portal','client_admin')
        AND u.tenant_id = p_tenant) THEN
      RAISE EXCEPTION 'Facility manager not found in this tenant' USING ERRCODE = '22023';
    END IF;
    SELECT role INTO target_role FROM public.user_roles WHERE user_id=target_user AND tenant_id=p_tenant;
    IF p_action = 'set_access' THEN
      IF target_role IN ('client_portal','client_admin') AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_payload->'facilities') a
        WHERE coalesce((a->>'canManageAssignments')::boolean,false)) THEN
        RAISE EXCEPTION 'Client access is read only' USING ERRCODE='22023';
      END IF;
      target_client := (p_payload->>'clientId')::uuid;
      IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id = target_client AND tenant_id = p_tenant AND archived_at IS NULL) THEN
        RAISE EXCEPTION 'Client not found' USING ERRCODE = '22023';
      END IF;
      IF jsonb_typeof(p_payload->'facilities') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Facilities must be an array' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_payload->'facilities') a
        WHERE NOT EXISTS (SELECT 1 FROM public.facility f WHERE f.id = (a->>'facilityId')::uuid
          AND f.tenant_id = p_tenant AND f.client_id = target_client AND f.archived_at IS NULL)) THEN
        RAISE EXCEPTION 'Facility does not belong to this client' USING ERRCODE = '22023';
      END IF;
      -- Serialize competing replacements for one account.
      PERFORM 1 FROM public.user_roles WHERE tenant_id = p_tenant AND user_id = target_user FOR UPDATE;
      DELETE FROM public.facility_manager_facilities WHERE tenant_id = p_tenant AND user_id = target_user;
      DELETE FROM public.facility_manager_accounts WHERE tenant_id = p_tenant AND user_id = target_user;
      INSERT INTO public.facility_manager_accounts VALUES (p_tenant, target_user, target_client);
      INSERT INTO public.facility_manager_facilities(tenant_id,user_id,client_id,facility_id,can_manage_assignments)
        SELECT p_tenant,target_user,target_client,(a->>'facilityId')::uuid,
          coalesce((a->>'canManageAssignments')::boolean,false)
        FROM jsonb_array_elements(p_payload->'facilities') a;
    END IF;
    RETURN jsonb_build_object('clientId',(SELECT client_id FROM public.facility_manager_accounts WHERE tenant_id=p_tenant AND user_id=target_user),
      'facilities',coalesce((SELECT jsonb_agg(jsonb_build_object('facilityId',facility_id,'canManageAssignments',can_manage_assignments))
        FROM public.facility_manager_facilities WHERE tenant_id=p_tenant AND user_id=target_user),'[]'::jsonb),
      'clients',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'name',company_name)) FROM public.clients WHERE tenant_id=p_tenant AND archived_at IS NULL),'[]'::jsonb),
      'availableFacilities',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'clientId',client_id,'name',name)) FROM public.facility WHERE tenant_id=p_tenant AND archived_at IS NULL),'[]'::jsonb));
  END IF;

  IF p_action='link_client' THEN
    target_client := (p_payload->>'clientId')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id=target_client AND tenant_id=p_tenant AND archived_at IS NULL) THEN
      RAISE EXCEPTION 'Client not found' USING ERRCODE='22023';
    END IF;
    SELECT client_id INTO current_client FROM public.facility WHERE id=p_facility AND tenant_id=p_tenant AND archived_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Facility not found' USING ERRCODE='42501'; END IF;
    IF NOT (p_payload ? 'previousClientId') OR current_client IS DISTINCT FROM (p_payload->>'previousClientId')::uuid THEN
      RAISE EXCEPTION 'Facility client changed; refresh and try again' USING ERRCODE='22023';
    END IF;
    IF current_client IS DISTINCT FROM target_client THEN
      DELETE FROM public.facility_manager_facilities WHERE tenant_id=p_tenant AND facility_id=p_facility;
      SET CONSTRAINTS public.facility_people_tenant_id_client_id_facility_id_fkey DEFERRED;
      UPDATE public.facility SET client_id=target_client WHERE id=p_facility AND tenant_id=p_tenant;
      UPDATE public.facility_people SET client_id=target_client WHERE facility_id=p_facility AND tenant_id=p_tenant;
      SET CONSTRAINTS public.facility_people_tenant_id_client_id_facility_id_fkey IMMEDIATE;
      INSERT INTO public.facility_access_events(tenant_id,facility_id,actor_user_id,action,details)
        VALUES(p_tenant,p_facility,p_actor,'facility.client_changed',jsonb_build_object('previousClientId',current_client,'clientId',target_client));
    END IF;
    RETURN jsonb_build_object('facilityId',p_facility,'clientId',target_client,'linked',true);
  END IF;

  IF p_facility IS NOT NULL THEN
    SELECT f.client_id INTO target_client FROM public.facility f
      JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
      WHERE f.id=p_facility AND f.tenant_id=p_tenant AND f.archived_at IS NULL;
    IF target_client IS NULL THEN RAISE EXCEPTION 'Facility not found' USING ERRCODE = '42501'; END IF;
    IF is_manager THEN
      -- Lock the grant during writes so revocation cannot race an assignment.
      SELECT true INTO allowed FROM public.facility_manager_facilities g
        WHERE g.tenant_id=p_tenant AND g.user_id=p_actor AND g.facility_id=p_facility
          AND g.client_id=target_client AND (p_action='view' OR g.can_manage_assignments) FOR SHARE;
      IF NOT coalesce(allowed,false) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501'; END IF;
    END IF;
  ELSIF p_action <> 'view' THEN RAISE EXCEPTION 'Facility required' USING ERRCODE = '22023';
  END IF;

  IF p_action='assign' THEN
    kind := p_payload->>'kind'; target_person := (p_payload->>'personId')::uuid;
    IF is_manager AND NOT EXISTS (
      SELECT 1 FROM public.facility_people a
      JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.facility_id=a.facility_id AND g.user_id=p_actor
      JOIN public.facility f ON f.id=g.facility_id AND f.tenant_id=g.tenant_id AND f.archived_at IS NULL
      JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
      WHERE a.tenant_id=p_tenant AND ((kind='applicant' AND a.applicant_id=target_person) OR (kind='worker' AND a.worker_id=target_person))
    ) THEN RAISE EXCEPTION 'Person outside assigned facilities' USING ERRCODE = '42501'; END IF;
    IF kind='applicant' THEN
      IF NOT EXISTS (SELECT 1 FROM public.worker WHERE id=target_person AND tenant_id=p_tenant
        AND status <> 'converted') THEN
        RAISE EXCEPTION 'Applicant not found' USING ERRCODE = '22023'; END IF;
      INSERT INTO public.facility_people(tenant_id,client_id,facility_id,applicant_id,assigned_by)
        VALUES(p_tenant,target_client,p_facility,target_person,p_actor) ON CONFLICT(facility_id,applicant_id) DO NOTHING;
    ELSIF kind='worker' THEN
      IF NOT EXISTS (SELECT 1 FROM public.workers WHERE id=target_person AND tenant_id=p_tenant
        AND archived_at IS NULL AND conversion_status='converted') THEN
        RAISE EXCEPTION 'Worker not found' USING ERRCODE = '22023'; END IF;
      INSERT INTO public.facility_people(tenant_id,client_id,facility_id,worker_id,assigned_by)
        VALUES(p_tenant,target_client,p_facility,target_person,p_actor) ON CONFLICT(facility_id,worker_id) DO NOTHING;
    ELSE RAISE EXCEPTION 'Invalid person kind' USING ERRCODE = '22023'; END IF;
  ELSIF p_action='unassign' THEN
    DELETE FROM public.facility_people WHERE id=(p_payload->>'assignmentId')::uuid
      AND tenant_id=p_tenant AND facility_id=p_facility;
  ELSIF p_action='options' THEN
    SELECT coalesce(jsonb_agg(r),'[]'::jsonb) INTO result FROM (
      SELECT id,'applicant' AS kind,first_name,last_name,job_role,status FROM public.worker
        WHERE tenant_id=p_tenant AND status <> 'converted'
          AND (NOT is_manager OR EXISTS (
            SELECT 1 FROM public.facility_people a
            JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.facility_id=a.facility_id AND g.user_id=p_actor
            JOIN public.facility f ON f.id=g.facility_id AND f.tenant_id=g.tenant_id AND f.archived_at IS NULL
            JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
            WHERE a.tenant_id=p_tenant AND a.applicant_id=public.worker.id))
      UNION ALL SELECT id,'worker',first_name,last_name,job_role,status FROM public.workers
        WHERE tenant_id=p_tenant AND archived_at IS NULL AND conversion_status='converted'
          AND (NOT is_manager OR EXISTS (
            SELECT 1 FROM public.facility_people a
            JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.facility_id=a.facility_id AND g.user_id=p_actor
            JOIN public.facility f ON f.id=g.facility_id AND f.tenant_id=g.tenant_id AND f.archived_at IS NULL
            JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
            WHERE a.tenant_id=p_tenant AND a.worker_id=public.workers.id))
    ) r;
    RETURN jsonb_build_object('people',result);
  END IF;

  SELECT coalesce(jsonb_agg(r ORDER BY r.name),'[]'::jsonb) INTO facilities FROM (
    SELECT f.id,f.client_id,f.name,f.address,f.phone,
      CASE WHEN actor_role IN ('client_portal','client_admin') THEN false ELSE coalesce(g.can_manage_assignments,false) END AS can_manage_assignments
    FROM public.facility f JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
    LEFT JOIN public.facility_manager_facilities g ON g.tenant_id=f.tenant_id AND g.facility_id=f.id AND g.user_id=p_actor
    WHERE f.tenant_id=p_tenant AND f.archived_at IS NULL AND (NOT is_manager OR g.user_id IS NOT NULL)
  ) r;
  IF actor_role IN ('client_portal','client_admin') AND NOT coalesce(is_god,false) THEN
    RETURN jsonb_build_object('client',(SELECT jsonb_build_object('id',c.id,'name',c.company_name)
      FROM public.facility_manager_accounts a JOIN public.clients c ON c.id=a.client_id AND c.tenant_id=a.tenant_id AND c.archived_at IS NULL
      WHERE a.user_id=p_actor AND a.tenant_id=p_tenant),
      'facilities',facilities,'people','[]'::jsonb,'managers','[]'::jsonb,'clientUsers','[]'::jsonb,'activity','[]'::jsonb,'isManager',true,'isClient',true);
  END IF;
  -- Use an allowlist of columns: no notes, contact details, documents, or financial data.
  SELECT coalesce(jsonb_agg(r ORDER BY r.assigned_at DESC),'[]'::jsonb) INTO people FROM (
    SELECT a.id,a.facility_id,coalesce(a.applicant_id,a.worker_id) AS person_id,
      CASE WHEN a.applicant_id IS NOT NULL THEN 'applicant' ELSE 'worker' END AS kind,
      coalesce(w.first_name,e.first_name) AS first_name,coalesce(w.last_name,e.last_name) AS last_name,
      coalesce(w.job_role,e.job_role) AS job_role,coalesce(w.status,e.status) AS status,
      CASE WHEN a.applicant_id IS NOT NULL THEN concat_ws(', ',w.city,w.state) ELSE e.location END AS location,
      a.assigned_at,'assigned'::text AS assignment_status
    FROM public.facility_people a
    JOIN public.facility f ON f.id=a.facility_id AND f.tenant_id=a.tenant_id AND f.archived_at IS NULL
    JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
    LEFT JOIN public.worker w ON w.id=a.applicant_id AND w.tenant_id=a.tenant_id
    LEFT JOIN public.workers e ON e.id=a.worker_id AND e.tenant_id=a.tenant_id AND e.archived_at IS NULL
    WHERE a.tenant_id=p_tenant AND (p_facility IS NULL OR a.facility_id=p_facility)
      AND (w.id IS NOT NULL OR e.id IS NOT NULL)
      AND (NOT is_manager OR EXISTS (SELECT 1 FROM public.facility_manager_facilities g
        WHERE g.tenant_id=a.tenant_id AND g.facility_id=a.facility_id AND g.client_id=a.client_id AND g.user_id=p_actor))
  ) r;
  IF NOT is_manager AND p_facility IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',g.user_id,'first_name',u.first_name,'last_name',u.last_name,
      'can_manage_assignments',g.can_manage_assignments,'assigned_at',g.assigned_at)),'[]'::jsonb) INTO managers
    FROM public.facility_manager_facilities g JOIN public.users u ON u.id=g.user_id
    WHERE g.tenant_id=p_tenant AND g.facility_id=p_facility
      AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id=g.user_id AND ur.tenant_id=g.tenant_id AND ur.role='facility_manager');
    SELECT coalesce(jsonb_agg(jsonb_build_object('user_id',g.user_id,'first_name',u.first_name,'last_name',u.last_name,
      'can_manage_assignments',false,'assigned_at',g.assigned_at)),'[]'::jsonb) INTO client_users
    FROM public.facility_manager_facilities g JOIN public.users u ON u.id=g.user_id
    WHERE g.tenant_id=p_tenant AND g.facility_id=p_facility
      AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id=g.user_id AND ur.tenant_id=g.tenant_id AND ur.role IN ('client_portal','client_admin'));
  END IF;
  -- Manager activity contains current assignments only; historical people lose visibility immediately.
  SELECT coalesce(jsonb_agg(r),'[]'::jsonb) INTO activity FROM (
    SELECT id,facility_id,assigned_at AS occurred_at,'Person assigned'::text AS action
    FROM jsonb_to_recordset(people) AS p(id uuid,facility_id uuid,assigned_at timestamptz)
    ORDER BY assigned_at DESC LIMIT 30
  ) r;
  RETURN jsonb_build_object('facilities',facilities,'people',people,'managers',coalesce(managers,'[]'::jsonb),
    'activity',activity,'clientUsers',coalesce(client_users,'[]'::jsonb),'isManager',is_manager);
END $function$
;
CREATE OR REPLACE FUNCTION facility_private.time_allowed(p_tenant uuid, p_actor uuid, p_facility uuid, p_review boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    LEFT JOIN public.user_roles m ON m.tenant_id=p_tenant AND m.user_id=u.id
    JOIN public.tenants t ON t.id=p_tenant AND t.is_active
    JOIN public.facility_manager_accounts a ON a.tenant_id=p_tenant AND a.user_id=u.id
    JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.user_id=a.user_id AND g.client_id=a.client_id
    JOIN public.facility f ON f.tenant_id=g.tenant_id AND f.client_id=g.client_id AND f.id=g.facility_id AND f.archived_at IS NULL
    JOIN public.clients c ON c.tenant_id=f.tenant_id AND c.id=f.client_id AND c.archived_at IS NULL
    WHERE u.id=p_actor AND u.is_active AND NOT coalesce(u.must_change_password,false)
      AND (m.is_active IS TRUE OR (m.user_id IS NULL AND u.tenant_id=p_tenant))
      AND ((to_jsonb(m)->>'access_expires_at')::timestamptz IS NULL OR (to_jsonb(m)->>'access_expires_at')::timestamptz>now())
      AND coalesce(m.role,CASE WHEN u.tenant_id=p_tenant THEN u.role END) IN ('client_portal','client_admin','facility_manager')
      AND f.id=p_facility
      AND (NOT p_review OR (coalesce(m.role,u.role)='client_admin' AND public.client_admin_feature_allowed(p_actor,p_tenant,'client_approvals','edit')) OR (coalesce(m.role,u.role)='facility_manager' AND g.can_approve_timesheets))
      AND EXISTS(SELECT 1 FROM public.tenant_categories tc WHERE tc.tenant_id=p_tenant AND lower(tc.category)='staffing')
      AND EXISTS(SELECT 1 FROM public.tenant_effective_features tf WHERE tf.tenant_id=p_tenant AND tf.feature_key='timesheets' AND tf.enabled)
  );
$function$
;
CREATE OR REPLACE FUNCTION public.client_time_portal(p_actor uuid, p_tenant uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE workspace jsonb; facilities jsonb; result jsonb; role_key text;
  start_day date; end_day date; today date:=(now() AT TIME ZONE 'America/New_York')::date;
  filter_facility uuid:=(p_payload->>'facilityId')::uuid; entity uuid:=(p_payload->>'id')::uuid;
  filter_status text:=nullif(p_payload->>'status',''); term text:=lower(coalesce(p_payload->>'search',''));
  page_no integer:=coalesce((p_payload->>'page')::integer,1); page_size integer:=coalesce((p_payload->>'limit')::integer,25);
  sheet public.timesheets%ROWTYPE; desired text; reason text; prior_claims text; prior_sub text;
BEGIN
  IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR pg_column_size(p_payload)>16384
    OR page_no NOT BETWEEN 1 AND 100000 OR page_size NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid Time input' USING ERRCODE='22023';
  END IF;
  IF p_action NOT IN ('clock-ins','timesheets','approvals','approve','reject') THEN
    RAISE EXCEPTION 'Invalid Time action' USING ERRCODE='22023';
  END IF;
  workspace:=public.facility_workspace(p_actor,p_tenant,NULL,'view','{}');
  SELECT coalesce(m.role,CASE WHEN u.tenant_id=p_tenant THEN u.role END) INTO role_key
    FROM public.users u LEFT JOIN public.user_roles m ON m.user_id=u.id AND m.tenant_id=p_tenant WHERE u.id=p_actor;
  IF role_key IS NULL OR role_key NOT IN ('client_portal','client_admin','facility_manager') THEN
    RAISE EXCEPTION 'Client Time access denied' USING ERRCODE='42501';
  END IF;
  IF role_key='client_admin' AND NOT public.client_admin_feature_allowed(p_actor,p_tenant,
    CASE p_action WHEN 'clock-ins' THEN 'client_clock_ins' WHEN 'timesheets' THEN 'client_timesheets' ELSE 'client_approvals' END,
    CASE WHEN p_action IN ('approve','reject') THEN 'edit' ELSE 'view' END) THEN
    RAISE EXCEPTION 'Client feature disabled' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing')
    OR NOT EXISTS(SELECT 1 FROM public.tenant_effective_features WHERE tenant_id=p_tenant AND feature_key='timesheets' AND enabled) THEN
    RAISE EXCEPTION 'Client Time unavailable' USING ERRCODE='42501';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,
    'canApprove',facility_private.time_allowed(p_tenant,p_actor,f.id,true)) ORDER BY f.name,f.id),'[]') INTO facilities
    FROM public.facility f WHERE f.tenant_id=p_tenant AND facility_private.time_allowed(p_tenant,p_actor,f.id);
  IF filter_facility IS NOT NULL AND NOT facility_private.time_allowed(p_tenant,p_actor,filter_facility) THEN
    RAISE EXCEPTION 'Facility access denied' USING ERRCODE='42501';
  END IF;

  IF p_action IN ('approve','reject') THEN
    -- Share the existing workforce mutation lock, then lock the records whose
    -- revocation could otherwise race this review. Client IDs never come from JSON.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
    PERFORM 1 FROM public.users WHERE id=p_actor FOR SHARE;
    PERFORM 1 FROM public.user_roles WHERE tenant_id=p_tenant AND user_id=p_actor FOR SHARE;
    PERFORM 1 FROM public.facility_manager_accounts WHERE tenant_id=p_tenant AND user_id=p_actor FOR SHARE;
    PERFORM 1 FROM public.facility_manager_facilities WHERE tenant_id=p_tenant AND user_id=p_actor FOR SHARE;
    PERFORM 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id IN
      (SELECT g.facility_id FROM public.facility_manager_facilities g WHERE g.tenant_id=p_tenant AND g.user_id=p_actor) FOR SHARE;
    PERFORM 1 FROM public.clients c WHERE c.tenant_id=p_tenant AND c.id IN
      (SELECT a.client_id FROM public.facility_manager_accounts a WHERE a.tenant_id=p_tenant AND a.user_id=p_actor) FOR SHARE;
    SELECT * INTO sheet FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=entity)
      OR EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=entity
        AND NOT facility_private.time_allowed(p_tenant,p_actor,e.facility_id,true)) THEN
      RAISE EXCEPTION 'Timesheet review outside approved facilities' USING ERRCODE='42501';
    END IF;
    IF sheet.updated_at IS DISTINCT FROM (p_payload->>'expectedUpdatedAt')::timestamptz THEN
      RAISE EXCEPTION 'Timesheet changed; refresh before review' USING ERRCODE='40001';
    END IF;
    IF sheet.status<>'submitted' OR sheet.locked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Only submitted unlocked timesheets can be reviewed' USING ERRCODE='40001';
    END IF;
    IF sheet.submitted_by=p_actor OR EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c
      ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id WHERE w.tenant_id=p_tenant AND w.id=sheet.worker_id AND c.user_id=p_actor) THEN
      RAISE EXCEPTION 'Self review is forbidden' USING ERRCODE='42501';
    END IF;
    reason:=btrim(coalesce(p_payload->>'notes',CASE WHEN p_action='approve' THEN 'Approved by client' END));
    IF reason IS NULL OR length(reason) NOT BETWEEN 1 AND 4000 THEN
      RAISE EXCEPTION 'Review reason required (1-4000 characters)' USING ERRCODE='22023';
    END IF;
    -- Only this service-role-only adapter may supply the verified server actor.
    -- Reuse the existing workforce review transaction, locks and audit snapshot.
    prior_claims:=current_setting('request.jwt.claims',true); prior_sub:=current_setting('request.jwt.claim.sub',true);
    PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated','is_anonymous',false)::text,true);
    result:=workforce_private.timesheets_api(p_tenant,CASE WHEN p_action='approve' THEN 'approve' ELSE 'send_back' END,
      jsonb_build_object('id',entity,'reason',reason));
    PERFORM set_config('request.jwt.claim.sub',coalesce(prior_sub,''),true);
    PERFORM set_config('request.jwt.claims',coalesce(prior_claims,''),true);
    INSERT INTO public.activity_logs(tenant_id,user_id,action,entity_type,entity_id,details)
      VALUES(p_tenant,p_actor,'client_time.'||p_action,'timesheet',entity,jsonb_build_object('reason',reason));
    RETURN jsonb_build_object('id',result->'id','status',result->'status','reviewedAt',result->'reviewed_at');
  END IF;

  start_day:=coalesce((p_payload->>'start')::date,CASE WHEN p_action='clock-ins' THEN today ELSE date_trunc('week',today)::date END);
  end_day:=coalesce((p_payload->>'end')::date,CASE WHEN p_action='clock-ins' THEN start_day ELSE start_day+6 END);
  IF end_day<start_day OR end_day-start_day>366 OR length(term)>200 THEN
    RAISE EXCEPTION 'Invalid Time date range or search' USING ERRCODE='22023';
  END IF;
  IF p_action='clock-ins' THEN
    IF filter_status IS NOT NULL AND filter_status NOT IN ('on_shift','on_break','completed','not_clocked_in') THEN
      RAISE EXCEPTION 'Invalid clock status' USING ERRCODE='22023';
    END IF;
    WITH sessions AS (
      SELECT a.id::text AS id,a.facility_id,f.name AS facility_name,a.worker_id AS candidate_id,
        coalesce(nullif(concat_ws(' ',c.first_name,c.last_name),''),'Unnamed worker') AS worker_name,
        a.attendance_date AS work_date,a.clock_in_at,a.clock_out_at,a.break_started_at,
        coalesce(a.break_seconds,0) AS break_seconds,
        greatest(0,coalesce(a.total_seconds,extract(epoch FROM (coalesce(a.clock_out_at,now())-a.clock_in_at))::integer
          -coalesce(a.break_seconds,0)-CASE WHEN a.break_started_at IS NOT NULL THEN extract(epoch FROM(now()-a.break_started_at))::integer ELSE 0 END)) AS worked_seconds,
        CASE WHEN a.status='clocked_out' THEN 'completed' WHEN a.break_started_at IS NOT NULL THEN 'on_break' ELSE 'on_shift' END AS status
      FROM public.applicant_attendance_logs a
      JOIN public.worker c ON c.tenant_id=a.tenant_id AND c.id=a.worker_id
      JOIN public.facility f ON f.tenant_id=a.tenant_id AND f.id=a.facility_id
      WHERE a.tenant_id=p_tenant AND facility_private.time_allowed(p_tenant,p_actor,a.facility_id)
        AND (a.attendance_date BETWEEN start_day AND end_day OR (a.status='clocked_in' AND a.attendance_date=start_day-1))
      UNION ALL
      SELECT 'shift:'||s.id,s.facility_id,f.name,w.candidate_id,
        coalesce(nullif(concat_ws(' ',w.first_name,w.last_name),''),'Unnamed worker'),s.work_date,
        NULL::timestamptz,NULL::timestamptz,NULL::timestamptz,0,0,'not_clocked_in'
      FROM public.employee_schedule_shifts s JOIN public.workers w ON w.tenant_id=s.tenant_id AND w.id=s.worker_id
      JOIN public.facility f ON f.tenant_id=s.tenant_id AND f.id=s.facility_id
      WHERE s.tenant_id=p_tenant AND s.work_date BETWEEN start_day AND end_day AND s.is_published AND s.cancelled_at IS NULL
        AND facility_private.time_allowed(p_tenant,p_actor,s.facility_id)
        AND NOT EXISTS(SELECT 1 FROM public.applicant_attendance_logs a WHERE a.tenant_id=s.tenant_id
          AND a.facility_id=s.facility_id AND (a.shift_id=s.id OR (a.worker_id=w.candidate_id AND a.attendance_date=s.work_date)))
    ), filtered AS (SELECT * FROM sessions WHERE (filter_facility IS NULL OR facility_id=filter_facility)
      AND (term='' OR position(term in lower(worker_name))>0)), selected AS (
      SELECT * FROM filtered WHERE filter_status IS NULL OR status=filter_status)
    SELECT jsonb_build_object('records',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.work_date DESC,r.id) FROM
      (SELECT * FROM selected ORDER BY work_date DESC,id LIMIT page_size OFFSET ((page_no::bigint-1)*page_size)) r),'[]'),
      'total',(SELECT count(*) FROM selected),'summary',jsonb_build_object(
        'onShift',(SELECT count(*) FROM filtered WHERE status='on_shift'),'onBreak',(SELECT count(*) FROM filtered WHERE status='on_break'),
        'completed',(SELECT count(*) FROM filtered WHERE status='completed'),'notClockedIn',(SELECT count(*) FROM filtered WHERE status='not_clocked_in')))
      INTO result;
  ELSE
    IF filter_status IS NOT NULL AND filter_status NOT IN ('draft','submitted','approved','rejected') THEN
      RAISE EXCEPTION 'Invalid timesheet status' USING ERRCODE='22023';
    END IF;
    WITH scoped AS (
      SELECT e.*,t.period_start,t.period_end,t.status,t.updated_at AS sheet_updated_at,t.locked_at,t.submitted_by,
        f.name AS facility_name,coalesce(nullif(concat_ws(' ',w.first_name,w.last_name),''),'Unnamed worker') AS worker_name
      FROM public.employee_timesheet_entries e
      JOIN public.timesheets t ON t.tenant_id=e.tenant_id AND t.id=e.timesheet_id
      JOIN public.workers w ON w.tenant_id=e.tenant_id AND w.id=e.worker_id
      JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
      WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN start_day AND end_day
        AND facility_private.time_allowed(p_tenant,p_actor,e.facility_id)
        AND (filter_facility IS NULL OR e.facility_id=filter_facility) AND (entity IS NULL OR t.id=entity)
    ), grouped AS (
      SELECT timesheet_id,facility_id,facility_name,worker_name,worker_id,period_start,period_end,status,sheet_updated_at,locked_at,submitted_by,
        sum(regular_minutes) AS regular_minutes,sum(overtime_minutes) AS overtime_minutes,sum(break_minutes) AS break_minutes,
        jsonb_agg(jsonb_build_object('id',id,'workDate',work_date,'regularMinutes',regular_minutes,'overtimeMinutes',overtime_minutes,
          'breakMinutes',break_minutes,'clockIn',clock_in,'clockOut',clock_out) ORDER BY work_date,id) AS entries,
        NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries other WHERE other.tenant_id=p_tenant AND other.timesheet_id=scoped.timesheet_id
          AND NOT facility_private.time_allowed(p_tenant,p_actor,other.facility_id,true)) AS full_review_scope
      FROM scoped GROUP BY timesheet_id,facility_id,facility_name,worker_name,worker_id,period_start,period_end,status,sheet_updated_at,locked_at,submitted_by
    ), filtered AS (SELECT *,coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'facilityName',f.name,'workDate',e.work_date,
        'regularMinutes',e.regular_minutes,'overtimeMinutes',e.overtime_minutes,'breakMinutes',e.break_minutes,'clockIn',e.clock_in,'clockOut',e.clock_out)
        ORDER BY e.work_date,e.id) FROM public.employee_timesheet_entries e JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
        WHERE e.tenant_id=p_tenant AND e.timesheet_id=grouped.timesheet_id AND facility_private.time_allowed(p_tenant,p_actor,e.facility_id)),'[]') AS review_entries,
      status='submitted' AND locked_at IS NULL AND full_review_scope AND submitted_by IS DISTINCT FROM p_actor
      AND NOT EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
        WHERE w.tenant_id=p_tenant AND w.id=grouped.worker_id AND c.user_id=p_actor) AS can_review
      FROM grouped WHERE (filter_status IS NULL OR status=filter_status) AND (term='' OR position(term in lower(worker_name))>0))
    SELECT jsonb_build_object('records',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.period_start DESC,r.timesheet_id,r.facility_id) FROM
      (SELECT * FROM filtered ORDER BY period_start DESC,timesheet_id,facility_id LIMIT page_size OFFSET ((page_no::bigint-1)*page_size)) r),'[]'),
      'total',(SELECT count(*) FROM filtered),'summary',jsonb_build_object('regularMinutes',coalesce((SELECT sum(regular_minutes) FROM filtered),0),
      'overtimeMinutes',coalesce((SELECT sum(overtime_minutes) FROM filtered),0),'submitted',(SELECT count(*) FROM filtered WHERE status='submitted'),
      'approved',(SELECT count(*) FROM filtered WHERE status='approved'))) INTO result;
  END IF;
  RETURN result||jsonb_build_object('facilities',facilities,'page',page_no,'limit',page_size,'start',start_day,'end',end_day,
    'role',CASE role_key WHEN 'client_admin' THEN 'client_admin' WHEN 'client_portal' THEN 'client_viewer' ELSE 'manager' END);
END $function$
;
CREATE OR REPLACE FUNCTION public.client_staffing_portal(p_actor uuid, p_tenant uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  actor_role text; actor_god boolean; owner_id uuid; permitted uuid[]; workspace jsonb; facilities jsonb; client_info jsonb;
  r public.client_staff_requests; target_facility uuid; target_request uuid; target_candidate uuid; job_id uuid;
  row_json jsonb; items jsonb; internal_action boolean; can_edit boolean;
BEGIN
  IF p_action NOT IN ('list','read','create','update','cancel','people','process','submit_candidate','remove_candidate') THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE='22023';
  END IF;
  internal_action:=p_action IN ('process','submit_candidate','remove_candidate');
  -- Lock membership/user during the transaction: suspension cannot race a mutation.
  PERFORM 1 FROM public.user_roles WHERE user_id=p_actor AND tenant_id=p_tenant FOR SHARE;
  SELECT coalesce(ur.role,CASE WHEN u.tenant_id=p_tenant THEN u.role END),u.god_admin
    INTO actor_role,actor_god FROM public.users u LEFT JOIN public.user_roles ur ON ur.user_id=u.id AND ur.tenant_id=p_tenant
    WHERE u.id=p_actor AND u.is_active AND NOT u.must_change_password
      AND (ur.is_active IS TRUE OR (ur.user_id IS NULL AND u.tenant_id=p_tenant) OR u.god_admin)
    FOR SHARE OF u;
  IF actor_role IS NULL AND NOT coalesce(actor_god,false) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  IF actor_role='client_portal' AND p_action NOT IN ('list','read','people') THEN
    RAISE EXCEPTION 'Client accounts are view only' USING ERRCODE='42501';
  END IF;
  IF actor_role='client_admin' AND NOT public.client_admin_feature_allowed(p_actor,p_tenant,
    CASE WHEN p_action='people' THEN 'client_people' ELSE 'client_requests' END,
    CASE WHEN p_action IN ('list','read','people') THEN 'view' WHEN p_action='cancel' THEN 'delete' ELSE 'edit' END) THEN
    RAISE EXCEPTION 'Client feature disabled' USING ERRCODE='42501';
  END IF;
  IF internal_action THEN
    IF actor_role IN ('client_portal','client_admin','facility_manager','candidate','worker') THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
    SELECT coalesce(actor_god,false) OR EXISTS(SELECT 1 FROM public.tenant_role_permissions tp
      WHERE tp.tenant_id=p_tenant AND tp.role_key=CASE actor_role WHEN 'client' THEN 'recruiter' WHEN 'owner' THEN 'admin' ELSE actor_role END
        AND tp.resource_key='organization' AND tp.can_edit) INTO can_edit;
    IF NOT can_edit THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  ELSE
    IF actor_role NOT IN ('client_portal','client_admin') THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
    -- Reuse the existing actor-validated workspace and lock grants used by writes.
    workspace:=public.facility_workspace(p_actor,p_tenant);
    SELECT a.client_id INTO owner_id FROM public.facility_manager_accounts a
      JOIN public.clients c ON c.id=a.client_id AND c.tenant_id=a.tenant_id AND c.archived_at IS NULL
      WHERE a.tenant_id=p_tenant AND a.user_id=p_actor FOR SHARE OF a,c;
    IF owner_id IS NULL THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
    PERFORM 1 FROM public.facility_manager_facilities g JOIN public.facility f
      ON f.id=g.facility_id AND f.tenant_id=g.tenant_id AND f.client_id=g.client_id
      WHERE g.tenant_id=p_tenant AND g.client_id=owner_id AND g.user_id=p_actor AND f.archived_at IS NULL FOR SHARE OF g,f;
    SELECT coalesce(array_agg(g.facility_id),'{}'::uuid[]) INTO permitted
      FROM public.facility_manager_facilities g JOIN public.facility f
        ON f.id=g.facility_id AND f.tenant_id=g.tenant_id AND f.client_id=g.client_id
      WHERE g.tenant_id=p_tenant AND g.client_id=owner_id AND g.user_id=p_actor AND f.archived_at IS NULL;
  END IF;

  IF NOT internal_action THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'client_id',f.client_id,'name',f.name,'address',f.address,'phone',f.phone,'can_manage_assignments',false) ORDER BY f.name),'[]')
      INTO facilities FROM public.facility f WHERE f.tenant_id=p_tenant AND f.client_id=owner_id AND f.id=ANY(permitted);
    SELECT jsonb_build_object('id',c.id,'name',c.company_name) INTO client_info FROM public.clients c WHERE c.tenant_id=p_tenant AND c.id=owner_id;
  END IF;
  IF p_action='list' THEN
    SELECT coalesce(jsonb_agg(facility_private.staff_request_json(q) ORDER BY q.created_at DESC,q.id),'[]') INTO items
      FROM public.client_staff_requests q WHERE q.tenant_id=p_tenant AND q.client_id=owner_id AND q.facility_id=ANY(permitted);
    RETURN jsonb_build_object('requests',items,'facilities',facilities,'client',client_info,'canEdit',public.client_admin_feature_allowed(p_actor,p_tenant,'client_requests','edit'),'canDelete',public.client_admin_feature_allowed(p_actor,p_tenant,'client_requests','delete'));
  END IF;
  IF p_action='people' THEN
    IF coalesce(p_payload->>'view','candidates') NOT IN ('candidates','existing-staff','all') THEN RAISE EXCEPTION 'Invalid view' USING ERRCODE='22023'; END IF;
    WITH related AS (
      SELECT a.id::text AS id,a.facility_id,coalesce(a.applicant_id,a.worker_id) AS person_id,
        CASE WHEN a.applicant_id IS NOT NULL THEN 'applicant' ELSE 'worker' END AS kind,
        a.assigned_at,'assigned'::text AS relation,NULL::uuid AS request_id,NULL::uuid AS job_id,NULL::text AS title
      FROM public.facility_people a WHERE a.tenant_id=p_tenant AND a.client_id=owner_id AND a.facility_id=ANY(permitted)
      UNION ALL
      SELECT 'request:'||l.request_id||':'||l.candidate_id,q.facility_id,l.candidate_id,'applicant',l.created_at,l.relation,q.id,q.job_requisition_id,q.position
      FROM public.client_staff_request_candidates l JOIN public.client_staff_requests q ON q.id=l.request_id AND q.tenant_id=l.tenant_id
      WHERE l.tenant_id=p_tenant AND q.client_id=owner_id AND q.facility_id=ANY(permitted) AND q.status<>'cancelled'
      UNION ALL
      SELECT 'application:'||a.id,j.facility_id,a.worker_id,'applicant',coalesce(a.submitted_at,a.created_at),
        CASE WHEN a.source='match' THEN 'matched' ELSE 'submitted' END,q.id,j.id,j.title
      FROM public.job_applications a JOIN public.job_requisitions j ON j.id=a.job_requisition_id AND j.tenant_id=a.tenant_id
      LEFT JOIN public.client_staff_requests q ON q.tenant_id=j.tenant_id AND q.job_requisition_id=j.id AND q.client_id=owner_id
      WHERE a.tenant_id=p_tenant AND j.client_portal_client_id=owner_id AND j.facility_id=ANY(permitted)
        AND j.archived_at IS NULL AND j.status IN ('open','published','paused','filled')
        AND a.worker_id IS NOT NULL AND (a.source='match' OR a.submitted_at IS NOT NULL)
        AND a.status NOT IN ('withdrawn','archived')
    ), safe_people AS (
      SELECT a.id,a.facility_id,a.person_id,a.kind,a.assigned_at,a.relation AS assignment_status,
        a.request_id,a.job_id,a.title AS request_title,coalesce(w.first_name,e.first_name) AS first_name,
        coalesce(w.last_name,e.last_name) AS last_name,coalesce(a.title,w.job_role,e.job_role) AS job_role,
        coalesce(w.status,e.status) AS status,
        CASE WHEN a.kind='applicant' THEN concat_ws(', ',w.city,w.state) ELSE e.location END AS location
      FROM related a
      LEFT JOIN public.worker w ON a.kind='applicant' AND w.id=a.person_id AND w.tenant_id=p_tenant AND w.status<>'converted'
      LEFT JOIN public.workers e ON a.kind='worker' AND e.id=a.person_id AND e.tenant_id=p_tenant AND e.archived_at IS NULL AND e.conversion_status='converted'
      WHERE (w.id IS NOT NULL OR e.id IS NOT NULL)
        AND (p_payload->>'view'='all' OR a.kind=CASE WHEN p_payload->>'view'='existing-staff' THEN 'worker' ELSE 'applicant' END)
    ) SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.assigned_at DESC,s.id),'[]') INTO items FROM safe_people s;
    RETURN jsonb_build_object('people',items,'facilities',facilities,'client',client_info);
  END IF;

  IF p_action='create' THEN
    target_facility:=(p_payload->>'facilityId')::uuid;
    IF NOT target_facility=ANY(permitted) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
    IF p_payload->>'startDate' IS NULL THEN RAISE EXCEPTION 'Start required' USING ERRCODE='22023'; END IF;
    INSERT INTO public.client_staff_requests(tenant_id,client_id,facility_id,position,workers_count,start_date,end_date,notes,created_by,updated_by)
      VALUES(p_tenant,owner_id,target_facility,trim(p_payload->>'position'),(p_payload->>'workersCount')::integer,
        (p_payload->>'startDate')::date,(p_payload->>'endDate')::date,coalesce(p_payload->>'notes',''),p_actor,p_actor) RETURNING * INTO r;
  ELSE
    target_request:=(p_payload->>'requestId')::uuid;
    SELECT q.* INTO r FROM public.client_staff_requests q JOIN public.facility f ON f.id=q.facility_id AND f.tenant_id=q.tenant_id AND f.client_id=q.client_id
      JOIN public.clients c ON c.id=q.client_id AND c.tenant_id=q.tenant_id
      WHERE q.id=target_request AND q.tenant_id=p_tenant AND f.archived_at IS NULL AND c.archived_at IS NULL
        AND (internal_action OR (q.client_id=owner_id AND q.facility_id=ANY(permitted))) FOR UPDATE OF q;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request not found' USING ERRCODE='P0002'; END IF;
    IF p_action IN ('update','cancel','process') AND (p_payload->>'version')::integer IS DISTINCT FROM r.version THEN
      RAISE EXCEPTION 'Request changed' USING ERRCODE='40001';
    END IF;
    IF p_action IN ('update','cancel','process','submit_candidate') AND r.status IN ('filled','cancelled') THEN
      RAISE EXCEPTION 'Request is no longer active' USING ERRCODE='40001';
    END IF;
    IF p_action='update' THEN
      target_facility:=(p_payload->'request'->>'facilityId')::uuid;
      IF NOT target_facility=ANY(permitted) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
      IF p_payload->'request'->>'startDate' IS NULL THEN RAISE EXCEPTION 'Start required' USING ERRCODE='22023'; END IF;
      UPDATE public.client_staff_requests SET facility_id=target_facility,position=trim(p_payload->'request'->>'position'),
        workers_count=(p_payload->'request'->>'workersCount')::integer,start_date=(p_payload->'request'->>'startDate')::date,
        end_date=(p_payload->'request'->>'endDate')::date,notes=coalesce(p_payload->'request'->>'notes',''),
        version=version+1,updated_at=clock_timestamp(),updated_by=p_actor WHERE id=r.id AND tenant_id=p_tenant RETURNING * INTO r;
    ELSIF p_action='cancel' THEN
      UPDATE public.client_staff_requests SET status='cancelled',version=version+1,updated_at=clock_timestamp(),updated_by=p_actor
        WHERE id=r.id AND tenant_id=p_tenant RETURNING * INTO r;
    ELSIF p_action='process' THEN
      IF p_payload->>'status' NOT IN ('in_progress','filled','cancelled') THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE='22023'; END IF;
      job_id:=CASE WHEN p_payload ? 'jobId' THEN (p_payload->>'jobId')::uuid ELSE r.job_requisition_id END;
      UPDATE public.client_staff_requests SET status=p_payload->>'status',job_requisition_id=job_id,
        version=version+1,updated_at=clock_timestamp(),updated_by=p_actor WHERE id=r.id AND tenant_id=p_tenant RETURNING * INTO r;
    ELSIF p_action IN ('submit_candidate','remove_candidate') THEN
      target_candidate:=(p_payload->>'candidateId')::uuid;
      IF p_action='remove_candidate' THEN
        DELETE FROM public.client_staff_request_candidates WHERE tenant_id=p_tenant AND request_id=r.id AND candidate_id=target_candidate;
      ELSE
        IF NOT EXISTS(SELECT 1 FROM public.worker WHERE id=target_candidate AND tenant_id=p_tenant AND status<>'converted') THEN
          RAISE EXCEPTION 'Invalid candidate' USING ERRCODE='22023';
        END IF;
        INSERT INTO public.client_staff_request_candidates(tenant_id,request_id,candidate_id,relation)
          VALUES(p_tenant,r.id,target_candidate,p_payload->>'relation')
          ON CONFLICT(tenant_id,request_id,candidate_id) DO UPDATE SET relation=excluded.relation;
      END IF;
    END IF;
  END IF;
  row_json:=facility_private.staff_request_json(r);
  IF p_action<>'read' THEN
    INSERT INTO public.facility_access_events(tenant_id,facility_id,actor_user_id,action,details)
      VALUES(p_tenant,r.facility_id,p_actor,'staff_request.'||p_action,jsonb_build_object('requestId',r.id));
  END IF;
  RETURN jsonb_build_object('request',row_json);
END $function$
;
CREATE OR REPLACE FUNCTION workforce_private.client_allowed(p_tenant uuid,p_client uuid,p_facility uuid,p_capability text DEFAULT 'view')
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant); perm public.client_portal_permissions%ROWTYPE; feature text;
BEGIN
 IF r IS NULL OR r NOT IN ('client_portal','client_admin','facility_manager') THEN RETURN false; END IF;
 IF p_facility IS NULL OR NOT EXISTS(SELECT 1 FROM public.facility_manager_accounts a
 JOIN public.facility_manager_facilities g ON g.tenant_id=a.tenant_id AND g.client_id=a.client_id AND g.user_id=a.user_id
 JOIN public.facility f ON f.tenant_id=g.tenant_id AND f.client_id=g.client_id AND f.id=g.facility_id AND f.archived_at IS NULL
 JOIN public.clients c ON c.tenant_id=f.tenant_id AND c.id=f.client_id AND c.archived_at IS NULL
 WHERE a.tenant_id=p_tenant AND a.client_id=p_client AND a.user_id=(SELECT auth.uid()) AND f.id=p_facility) THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing') THEN RETURN false; END IF;
 IF r='client_portal' THEN RETURN p_capability IN ('view','download'); END IF;
 IF r='client_admin' THEN
  feature:=CASE p_capability WHEN 'view' THEN 'client_schedule' WHEN 'download' THEN 'client_download'
   WHEN 'shifts' THEN 'client_shifts' WHEN 'assignments' THEN 'client_assignments' WHEN 'flags' THEN 'client_attendance' WHEN 'timesheets' THEN 'client_approvals' END;
  RETURN feature IS NOT NULL AND public.client_admin_feature_allowed((SELECT auth.uid()),p_tenant,feature,CASE WHEN p_capability IN ('view','download') THEN 'view' ELSE 'edit' END);
 END IF;
 IF p_capability='view' THEN RETURN true; END IF;
 IF p_capability='timesheets' THEN RETURN facility_private.time_allowed(p_tenant,(SELECT auth.uid()),p_facility,true); END IF;
 SELECT * INTO perm FROM public.client_portal_permissions WHERE tenant_id=p_tenant AND client_id=p_client;
 IF NOT FOUND THEN RETURN false; END IF;
 RETURN CASE p_capability WHEN 'download' THEN perm.can_download ELSE false END;
END $$;
REVOKE ALL ON FUNCTION public.client_time_portal(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.client_staffing_portal(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.facility_workspace(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.client_time_portal(uuid,uuid,text,jsonb),public.client_staffing_portal(uuid,uuid,text,jsonb),public.facility_workspace(uuid,uuid,uuid,text,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
