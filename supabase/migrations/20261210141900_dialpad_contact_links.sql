-- Phone links use the canonical candidate ID, retained after conversion to worker.
CREATE TABLE public.dialpad_contact_links (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  phone text NOT NULL CHECK (phone ~ '^\+[0-9]{8,15}$'),
  person_id uuid NOT NULL REFERENCES public.worker(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, phone)
);
CREATE INDEX dialpad_contact_links_person ON public.dialpad_contact_links (tenant_id, person_id);
ALTER TABLE public.dialpad_contact_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dialpad_contact_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.dialpad_contact_links TO service_role;
