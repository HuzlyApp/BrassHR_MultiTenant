-- Migration: 20261130140000_scope_custom_required_documents_to_worker.sql
-- BUG-422: Bind custom applicant document requirements strictly to worker_id
-- so custom "Other" document requirements do not become required slots for every candidate in the tenant.

ALTER TABLE public.tenant_required_documents
  ADD COLUMN IF NOT EXISTS worker_id uuid REFERENCES public.worker (id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS tenant_required_documents_worker_idx
  ON public.tenant_required_documents (tenant_id, worker_id);
