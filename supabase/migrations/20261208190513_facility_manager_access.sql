-- Facility membership is independent of shifts. Never copy a person record.
CREATE UNIQUE INDEX facility_tenant_client_id_key ON public.facility(tenant_id, client_id, id);
CREATE UNIQUE INDEX clients_tenant_id_key ON public.clients(tenant_id, id);
CREATE UNIQUE INDEX worker_tenant_id_key ON public.worker(tenant_id, id);
CREATE UNIQUE INDEX workers_tenant_id_key ON public.workers(tenant_id, id);

CREATE TABLE public.facility_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  client_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  applicant_id uuid,
  worker_id uuid,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  assigned_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  CHECK (num_nonnulls(applicant_id, worker_id) = 1),
  FOREIGN KEY (tenant_id, client_id, facility_id) REFERENCES public.facility(tenant_id, client_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, applicant_id) REFERENCES public.worker(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, worker_id) REFERENCES public.workers(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (facility_id, applicant_id),
  UNIQUE (facility_id, worker_id)
);
CREATE INDEX facility_people_applicant_idx ON public.facility_people(tenant_id, applicant_id);
CREATE INDEX facility_people_worker_idx ON public.facility_people(tenant_id, worker_id);
CREATE INDEX facility_people_actor_idx ON public.facility_people(assigned_by);

CREATE TABLE public.facility_manager_accounts (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  UNIQUE (tenant_id, user_id, client_id),
  FOREIGN KEY (user_id, tenant_id) REFERENCES public.user_roles(user_id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, client_id) REFERENCES public.clients(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX facility_manager_accounts_user_idx ON public.facility_manager_accounts(user_id);
CREATE INDEX facility_manager_accounts_client_idx ON public.facility_manager_accounts(tenant_id, client_id);

CREATE TABLE public.facility_manager_facilities (
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL,
  client_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  can_manage_assignments boolean NOT NULL DEFAULT false,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, facility_id),
  FOREIGN KEY (tenant_id, user_id, client_id) REFERENCES public.facility_manager_accounts(tenant_id, user_id, client_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, client_id, facility_id) REFERENCES public.facility(tenant_id, client_id, id) ON DELETE CASCADE
);
CREATE INDEX facility_manager_facilities_facility_idx ON public.facility_manager_facilities(tenant_id, client_id, facility_id);

CREATE TABLE public.facility_access_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  facility_id uuid,
  actor_user_id uuid,
  action text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  details jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX facility_access_events_facility_idx ON public.facility_access_events(tenant_id, facility_id, occurred_at DESC);

CREATE SCHEMA IF NOT EXISTS facility_private;
REVOKE ALL ON SCHEMA facility_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA facility_private TO anon, authenticated, service_role;

-- A definer lookup avoids recursive users/user_roles RLS. No identity is accepted from callers.
CREATE FUNCTION facility_private.is_manager() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.users WHERE id = (SELECT auth.uid()) AND role = 'facility_manager')
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = (SELECT auth.uid()) AND role = 'facility_manager')
  );
$$;
REVOKE ALL ON FUNCTION facility_private.is_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION facility_private.is_manager() TO authenticated, service_role;

-- Restrictive policies intersect existing permissive policies; internal users keep their policies.
DO $$ DECLARE t record; BEGIN
  FOR t IN SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r' AND c.relrowsecurity
      AND (n.nspname = 'public' OR (n.nspname = 'storage' AND c.relname IN ('objects', 'buckets')))
  LOOP
    EXECUTE format('CREATE POLICY facility_manager_raw_data_deny ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT facility_private.is_manager())) WITH CHECK (NOT (SELECT facility_private.is_manager()))', t.nspname, t.relname);
  END LOOP;
END $$;

-- Also close security-definer RPCs/views, which can bypass RLS. The portal uses the server only.
CREATE FUNCTION facility_private.api_guard() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF facility_private.is_manager() THEN
    RAISE EXCEPTION 'Facility managers must use the facility portal' USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION facility_private.api_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION facility_private.api_guard() TO anon, authenticated, service_role;
-- Do not silently replace another deployment's pre-request security hook.
DO $$ DECLARE hook text; BEGIN
  SELECT substring(setting FROM length('pgrst.db_pre_request=') + 1) INTO hook
  FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole,
    unnest(s.setconfig) setting
  WHERE r.rolname = 'authenticator' AND setting LIKE 'pgrst.db_pre_request=%' LIMIT 1;
  IF hook IS NOT NULL AND hook <> '' AND hook <> 'facility_private.api_guard' THEN
    RAISE EXCEPTION 'Compose existing PostgREST pre-request hook (%) with facility_private.api_guard before deploying', hook;
  END IF;
END $$;
ALTER ROLE authenticator SET pgrst.db_pre_request = 'facility_private.api_guard';

CREATE FUNCTION facility_private.audit_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE row_data jsonb := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
BEGIN
  -- Tenant deletion cascades remove this tenant's audit history too.
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id=(row_data->>'tenant_id')::uuid) THEN
    RETURN coalesce(NEW,OLD);
  END IF;
  INSERT INTO public.facility_access_events(tenant_id, facility_id, actor_user_id, action, details)
  VALUES ((row_data->>'tenant_id')::uuid, (row_data->>'facility_id')::uuid,
    coalesce(nullif(current_setting('brass.facility_actor', true), '')::uuid, auth.uid()),
    TG_TABLE_NAME || '.' || lower(TG_OP),
    jsonb_build_object('before', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
      'after', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END));
  RETURN coalesce(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION facility_private.audit_assignment() FROM PUBLIC, anon, authenticated;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['facility_people','facility_manager_accounts','facility_manager_facilities'] LOOP
    EXECUTE format('CREATE TRIGGER audit_facility_access AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION facility_private.audit_assignment()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['facility_people','facility_manager_accounts','facility_manager_facilities','facility_access_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- All portal data and mutations are authorized again in one database transaction.
-- Only the trusted server can supply the verified actor; browser roles cannot call this RPC.
CREATE FUNCTION public.facility_workspace(p_actor uuid, p_tenant uuid,
  p_facility uuid DEFAULT NULL, p_action text DEFAULT 'view', p_payload jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  actor_role text; is_god boolean; is_manager boolean; allowed boolean;
  target_client uuid; target_user uuid; target_person uuid; kind text;
  result jsonb; facilities jsonb; people jsonb; managers jsonb; activity jsonb;
BEGIN
  SELECT coalesce(ur.role, CASE WHEN u.tenant_id = p_tenant THEN u.role END), u.god_admin
    INTO actor_role, is_god
  FROM public.users u LEFT JOIN public.user_roles ur ON ur.user_id = u.id AND ur.tenant_id = p_tenant
  WHERE u.id = p_actor AND u.is_active AND NOT u.must_change_password
    AND (ur.is_active IS TRUE OR (ur.user_id IS NULL AND u.tenant_id = p_tenant) OR u.god_admin);
  IF actor_role IS NULL AND NOT coalesce(is_god, false) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  is_manager := actor_role = 'facility_manager' AND NOT coalesce(is_god, false);
  IF actor_role IN ('candidate','worker') AND NOT coalesce(is_god, false) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('brass.facility_actor', p_actor::text, true);
  IF p_action NOT IN ('view','options','assign','unassign','access','set_access','access_options') THEN
    RAISE EXCEPTION 'Invalid action' USING ERRCODE = '22023';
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
  IF is_manager AND p_action IN ('access','set_access','access_options') THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;

  IF p_action IN ('access','set_access','access_options') THEN
    target_user := (p_payload->>'userId')::uuid;
    IF p_action <> 'access_options' AND NOT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.users u ON u.id = ur.user_id
      WHERE ur.user_id = target_user AND ur.tenant_id = p_tenant AND ur.role = 'facility_manager'
        AND u.tenant_id = p_tenant) THEN
      RAISE EXCEPTION 'Facility manager not found in this tenant' USING ERRCODE = '22023';
    END IF;
    IF p_action = 'set_access' THEN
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
      coalesce(g.can_manage_assignments,false) AS can_manage_assignments
    FROM public.facility f JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id AND c.archived_at IS NULL
    LEFT JOIN public.facility_manager_facilities g ON g.tenant_id=f.tenant_id AND g.facility_id=f.id AND g.user_id=p_actor
    WHERE f.tenant_id=p_tenant AND f.archived_at IS NULL AND (NOT is_manager OR g.user_id IS NOT NULL)
  ) r;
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
    WHERE g.tenant_id=p_tenant AND g.facility_id=p_facility;
  END IF;
  -- Manager activity contains current assignments only; historical people lose visibility immediately.
  SELECT coalesce(jsonb_agg(r),'[]'::jsonb) INTO activity FROM (
    SELECT id,facility_id,assigned_at AS occurred_at,'Person assigned'::text AS action
    FROM jsonb_to_recordset(people) AS p(id uuid,facility_id uuid,assigned_at timestamptz)
    ORDER BY assigned_at DESC LIMIT 30
  ) r;
  RETURN jsonb_build_object('facilities',facilities,'people',people,'managers',coalesce(managers,'[]'::jsonb),
    'activity',activity,'isManager',is_manager);
END $$;
REVOKE ALL ON FUNCTION public.facility_workspace(uuid,uuid,uuid,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.facility_workspace(uuid,uuid,uuid,text,jsonb) TO service_role;

-- Catalog rows are used by both User Management and Roles & Permissions.
UPDATE public.permission_resources SET
  page_prefixes = array_append(page_prefixes, '/admin_recruiter/my-facilities'),
  api_prefixes = array_append(api_prefixes, '/api/admin/facility-portal') WHERE key='organization';
INSERT INTO public.staff_roles(key,label,storage_key,is_admin,is_staff,is_assignable,sort_order)
  VALUES('facility_manager','Facility Manager','facility_manager',false,true,true,55);
INSERT INTO public.tenant_roles(tenant_id,role_key,label,description,is_system,is_admin)
  SELECT id,'facility_manager','Facility Manager','Explicit facility access only',true,false FROM public.tenants;
-- Prevent the generic non-admin seeder from granting this external role internal modules.
CREATE FUNCTION facility_private.limit_manager_grants() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$ BEGIN
  IF NEW.role_key='facility_manager' THEN
    NEW.can_view := false; NEW.can_edit := false; NEW.can_delete := false;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION facility_private.limit_manager_grants() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER limit_facility_manager_grants BEFORE INSERT OR UPDATE ON public.tenant_role_permissions
  FOR EACH ROW EXECUTE FUNCTION facility_private.limit_manager_grants();

CREATE FUNCTION facility_private.revoke_membership_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN
  IF OLD.role='facility_manager' AND (TG_OP='DELETE' OR NEW.role <> 'facility_manager' OR NOT NEW.is_active) THEN
    DELETE FROM public.facility_manager_accounts WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
  END IF;
  RETURN coalesce(NEW,OLD);
END $$;
REVOKE ALL ON FUNCTION facility_private.revoke_membership_access() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER revoke_facility_manager_membership AFTER UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION facility_private.revoke_membership_access();

-- External managers must never qualify for existing tenant-wide staff RPCs or future staff policies.
CREATE OR REPLACE FUNCTION public.user_is_tenant_staff(p_tenant_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur JOIN public.users u ON u.id=ur.user_id
    JOIN public.staff_roles sr ON sr.is_active AND sr.is_staff AND sr.key <> 'facility_manager'
      AND (sr.key=ur.role OR sr.storage_key=ur.role OR ur.role=ANY(sr.aliases))
    WHERE ur.user_id=(SELECT auth.uid()) AND ur.tenant_id=p_tenant_id AND ur.is_active AND u.is_active
  ) OR EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.staff_roles sr ON sr.is_active AND sr.is_staff AND sr.key <> 'facility_manager'
      AND (sr.key=u.role OR sr.storage_key=u.role OR u.role=ANY(sr.aliases))
    WHERE u.id=(SELECT auth.uid()) AND u.tenant_id=p_tenant_id AND u.is_active
      AND NOT EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id=u.id AND ur.tenant_id=p_tenant_id)
  );
$$;
REVOKE ALL ON FUNCTION public.user_is_tenant_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_is_tenant_staff(uuid) TO authenticated, service_role;
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
