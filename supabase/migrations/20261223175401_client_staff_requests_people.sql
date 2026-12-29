-- Client intake is separate from publication: no rates or workflow defaults are required.
-- Existing explicit facility grants remain the authorization boundary.
BEGIN;
ALTER TABLE public.job_requisitions ADD COLUMN client_portal_client_id uuid;
ALTER TABLE public.job_requisitions ADD CONSTRAINT job_client_portal_owner_fk
  FOREIGN KEY (tenant_id, client_portal_client_id) REFERENCES public.clients(tenant_id,id);
UPDATE public.job_requisitions j SET client_portal_client_id=f.client_id
  FROM public.facility f WHERE f.id=j.facility_id AND f.tenant_id=j.tenant_id;
CREATE INDEX job_client_portal_owner_idx ON public.job_requisitions(tenant_id,client_portal_client_id,facility_id);

CREATE FUNCTION facility_private.capture_job_client() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' OR OLD.client_portal_client_id IS NULL THEN
    SELECT f.client_id INTO NEW.client_portal_client_id FROM public.facility f
      WHERE f.id=NEW.facility_id AND f.tenant_id=NEW.tenant_id AND f.archived_at IS NULL;
  ELSE
    NEW.client_portal_client_id:=OLD.client_portal_client_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION facility_private.capture_job_client() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER capture_job_client BEFORE INSERT OR UPDATE ON public.job_requisitions
  FOR EACH ROW EXECUTE FUNCTION facility_private.capture_job_client();

CREATE TABLE public.client_staff_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  client_id uuid NOT NULL,
  facility_id uuid NOT NULL REFERENCES public.facility(id) ON DELETE CASCADE,
  position text NOT NULL CHECK(length(trim(position)) BETWEEN 1 AND 200),
  workers_count integer NOT NULL CHECK(workers_count BETWEEN 1 AND 999),
  start_date date,
  end_date date CHECK(end_date IS NULL OR (start_date IS NOT NULL AND end_date>=start_date)),
  notes text NOT NULL DEFAULT '' CHECK(length(notes)<=5000),
  status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','in_progress','filled','cancelled')),
  job_requisition_id uuid UNIQUE REFERENCES public.job_requisitions(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,client_id) REFERENCES public.clients(tenant_id,id),
  UNIQUE(tenant_id,id)
);
CREATE INDEX client_staff_requests_scope_idx ON public.client_staff_requests(tenant_id,client_id,facility_id,created_at DESC,id);
CREATE INDEX client_staff_requests_facility_idx ON public.client_staff_requests(facility_id);
CREATE INDEX client_staff_requests_creator_idx ON public.client_staff_requests(created_by);
CREATE INDEX client_staff_requests_updater_idx ON public.client_staff_requests(updated_by);

CREATE TABLE public.client_staff_request_candidates (
  tenant_id uuid NOT NULL,
  request_id uuid NOT NULL,
  candidate_id uuid NOT NULL,
  relation text NOT NULL CHECK(relation IN ('submitted','matched')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,request_id,candidate_id),
  FOREIGN KEY(tenant_id,request_id) REFERENCES public.client_staff_requests(tenant_id,id) ON DELETE CASCADE,
  FOREIGN KEY(tenant_id,candidate_id) REFERENCES public.worker(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX client_staff_request_candidates_person_idx ON public.client_staff_request_candidates(tenant_id,candidate_id);
-- No browser has table or RPC access, including internal staff. All access uses actor-validated server RPCs.
ALTER TABLE public.client_staff_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_staff_request_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_staff_requests,public.client_staff_request_candidates FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.client_staff_requests,public.client_staff_request_candidates TO service_role;

-- Preserve portal-visible active jobs as linked requests. Drafts and ordinary closed jobs are not client submissions.
INSERT INTO public.client_staff_requests(tenant_id,client_id,facility_id,position,workers_count,start_date,status,job_requisition_id,created_at,updated_at)
SELECT j.tenant_id,f.client_id,f.id,left(coalesce(nullif(trim(j.title),''),'Staff request'),200),
  least(999,greatest(1,coalesce(j.positions_count,1))),j.target_start_date,
  CASE WHEN j.status='filled' THEN 'filled' ELSE 'in_progress' END,j.id,j.created_at,j.updated_at
FROM public.job_requisitions j JOIN public.facility f ON f.id=j.facility_id AND f.tenant_id=j.tenant_id
JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id
WHERE j.status IN ('open','published','paused','filled') AND j.archived_at IS NULL AND f.archived_at IS NULL AND c.archived_at IS NULL;

-- Enforce ownership even for trusted-server mistakes. Facility transfers do not transfer historical requests.
CREATE FUNCTION facility_private.guard_staff_request() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' AND (NEW.tenant_id,NEW.client_id) IS DISTINCT FROM (OLD.tenant_id,OLD.client_id) THEN
    RAISE EXCEPTION 'Request ownership is immutable' USING ERRCODE='42501';
  END IF;
  IF (TG_OP='INSERT' OR NEW.facility_id IS DISTINCT FROM OLD.facility_id) AND NOT EXISTS(SELECT 1 FROM public.facility f JOIN public.clients c ON c.id=f.client_id AND c.tenant_id=f.tenant_id
    WHERE f.id=NEW.facility_id AND f.tenant_id=NEW.tenant_id AND f.client_id=NEW.client_id
      AND f.archived_at IS NULL AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION 'Invalid request facility' USING ERRCODE='23514';
  END IF;
  IF (TG_OP='INSERT' OR NEW.job_requisition_id IS DISTINCT FROM OLD.job_requisition_id OR NEW.facility_id IS DISTINCT FROM OLD.facility_id)
    AND NEW.job_requisition_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.job_requisitions j
    WHERE j.id=NEW.job_requisition_id AND j.tenant_id=NEW.tenant_id AND j.facility_id=NEW.facility_id
      AND j.client_portal_client_id=NEW.client_id AND j.archived_at IS NULL) THEN
    RAISE EXCEPTION 'Invalid request job' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION facility_private.guard_staff_request() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_staff_request BEFORE INSERT OR UPDATE ON public.client_staff_requests
  FOR EACH ROW EXECUTE FUNCTION facility_private.guard_staff_request();

-- Explicit client projection: later internal columns cannot accidentally enter portal responses.
CREATE FUNCTION facility_private.staff_request_json(q public.client_staff_requests) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT jsonb_build_object('id',q.id,'tenant_id',q.tenant_id,'client_id',q.client_id,'facility_id',q.facility_id,
    'position',q.position,'workers_count',q.workers_count,'start_date',q.start_date,'end_date',q.end_date,
    'notes',q.notes,'status',q.status,'job_requisition_id',q.job_requisition_id,'version',q.version,
    'created_at',q.created_at,'updated_at',q.updated_at);
$$;
REVOKE ALL ON FUNCTION facility_private.staff_request_json(public.client_staff_requests) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION facility_private.staff_request_json(public.client_staff_requests) TO service_role;

-- Recruiting remains the job lifecycle owner. Mirror progress without reopening client-cancelled requests.
CREATE FUNCTION facility_private.sync_staff_request_job_status() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE next_status text;
BEGIN
  next_status:=CASE WHEN NEW.status IN ('open','published','paused') THEN 'in_progress'
    WHEN NEW.status='filled' THEN 'filled'
    WHEN NEW.status='closed' AND to_jsonb(NEW)->>'cancelled_at' IS NOT NULL THEN 'cancelled' ELSE NULL END;
  IF next_status IS NOT NULL THEN
    UPDATE public.client_staff_requests r SET status=next_status,version=r.version+1,updated_at=clock_timestamp()
      WHERE r.tenant_id=NEW.tenant_id AND r.job_requisition_id=NEW.id AND r.client_id=NEW.client_portal_client_id
        AND r.facility_id=NEW.facility_id AND r.status IN ('submitted','in_progress') AND r.status<>next_status
        AND EXISTS(SELECT 1 FROM public.facility f WHERE f.id=r.facility_id AND f.tenant_id=r.tenant_id
          AND f.client_id=r.client_id AND f.archived_at IS NULL);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION facility_private.sync_staff_request_job_status() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER sync_staff_request_job_status AFTER UPDATE OF status ON public.job_requisitions
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION facility_private.sync_staff_request_job_status();

CREATE FUNCTION public.client_staffing_portal(p_actor uuid,p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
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
  IF internal_action THEN
    IF actor_role IN ('client_portal','facility_manager','candidate','worker') THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
    SELECT coalesce(actor_god,false) OR EXISTS(SELECT 1 FROM public.tenant_role_permissions tp
      WHERE tp.tenant_id=p_tenant AND tp.role_key=CASE actor_role WHEN 'client' THEN 'recruiter' WHEN 'owner' THEN 'admin' ELSE actor_role END
        AND tp.resource_key='organization' AND tp.can_edit) INTO can_edit;
    IF NOT can_edit THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
  ELSE
    IF actor_role IS DISTINCT FROM 'client_portal' THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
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
    RETURN jsonb_build_object('requests',items,'facilities',facilities,'client',client_info);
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
END $$;
REVOKE ALL ON FUNCTION public.client_staffing_portal(uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.client_staffing_portal(uuid,uuid,text,jsonb) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
