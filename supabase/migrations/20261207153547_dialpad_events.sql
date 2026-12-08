-- Append distinct events so late hangups cannot overwrite AI recap fields.
CREATE TABLE public.dialpad_events (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  event_hash text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('call', 'sms', 'transcript')),
  external_id text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, event_hash)
);
CREATE INDEX dialpad_events_recent ON public.dialpad_events (tenant_id, received_at DESC);
CREATE INDEX dialpad_events_call ON public.dialpad_events (tenant_id, external_id, received_at DESC);
ALTER TABLE public.dialpad_events ENABLE ROW LEVEL SECURITY;
-- Staff reads and signed webhook writes use server-side clients after tenant validation.
REVOKE ALL ON public.dialpad_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.dialpad_events TO service_role;
