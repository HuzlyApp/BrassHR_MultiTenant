-- Candidate portal: persist saved/bookmarked jobs per worker + tenant.

CREATE TABLE IF NOT EXISTS public.candidate_saved_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.worker (id) ON DELETE CASCADE,
  job_requisition_id uuid NOT NULL REFERENCES public.job_requisitions (id) ON DELETE CASCADE,
  public_job_token uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT candidate_saved_jobs_unique UNIQUE (tenant_id, worker_id, job_requisition_id)
);

CREATE INDEX IF NOT EXISTS candidate_saved_jobs_worker_idx
  ON public.candidate_saved_jobs (tenant_id, worker_id, created_at DESC);

CREATE INDEX IF NOT EXISTS candidate_saved_jobs_token_idx
  ON public.candidate_saved_jobs (tenant_id, worker_id, public_job_token);

COMMENT ON TABLE public.candidate_saved_jobs IS
  'Candidate portal saved jobs. Scoped by tenant + worker; job identity is job_requisition_id.';

CREATE OR REPLACE FUNCTION public.candidate_saved_jobs_enforce()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_worker_tenant uuid;
  v_job_tenant uuid;
  v_job_token uuid;
BEGIN
  SELECT w.tenant_id
  INTO v_worker_tenant
  FROM public.worker w
  WHERE w.id = NEW.worker_id;

  IF v_worker_tenant IS NULL OR v_worker_tenant IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'Worker does not belong to this tenant';
  END IF;

  SELECT j.tenant_id, j.public_job_token
  INTO v_job_tenant, v_job_token
  FROM public.job_requisitions j
  WHERE j.id = NEW.job_requisition_id;

  IF v_job_tenant IS NULL OR v_job_tenant IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'Job does not belong to this tenant';
  END IF;

  NEW.public_job_token := v_job_token;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_candidate_saved_jobs_enforce ON public.candidate_saved_jobs;
CREATE TRIGGER trg_candidate_saved_jobs_enforce
BEFORE INSERT OR UPDATE OF worker_id, job_requisition_id, tenant_id, public_job_token
ON public.candidate_saved_jobs
FOR EACH ROW
EXECUTE FUNCTION public.candidate_saved_jobs_enforce();

ALTER TABLE public.candidate_saved_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS candidate_saved_jobs_worker_all ON public.candidate_saved_jobs;
CREATE POLICY candidate_saved_jobs_worker_all
  ON public.candidate_saved_jobs
  FOR ALL
  TO authenticated
  USING (public.worker_owns_record(worker_id))
  WITH CHECK (public.worker_owns_record(worker_id));

DROP POLICY IF EXISTS candidate_saved_jobs_staff_read ON public.candidate_saved_jobs;
CREATE POLICY candidate_saved_jobs_staff_read
  ON public.candidate_saved_jobs
  FOR SELECT
  TO authenticated
  USING (public.user_is_tenant_staff(tenant_id));

GRANT SELECT, INSERT, DELETE ON public.candidate_saved_jobs TO authenticated;
GRANT ALL ON public.candidate_saved_jobs TO service_role;
