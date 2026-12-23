-- Scheduling completion migration: open shifts, shift claims, shift offers,
-- worker qualifications (client clearances & location trainings),
-- position required credentials + override tracking, and server-side saved views.


-- 1. Open shifts metadata attached to unassigned/callout shifts
CREATE TABLE IF NOT EXISTS public.schedule_open_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  group_id uuid,
  pickup_rule text NOT NULL DEFAULT 'approval'
    CHECK (pickup_rule IN ('auto_confirm', 'approval')),
  incentive_amount numeric(10, 2)
    CHECK (incentive_amount IS NULL OR incentive_amount >= 0),
  incentive_label text
    CHECK (incentive_label IS NULL OR char_length(btrim(incentive_label)) BETWEEN 1 AND 80),
  claim_deadline timestamptz,
  state text NOT NULL DEFAULT 'posted'
    CHECK (state IN ('draft', 'posted', 'notified', 'claimed', 'filled', 'expired')),
  notified_worker_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  notified_at timestamptz,
  posted_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  posted_at timestamptz,
  closed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT schedule_open_shifts_shift_key UNIQUE (shift_id)
);

CREATE INDEX IF NOT EXISTS schedule_open_shifts_tenant_state_idx
  ON public.schedule_open_shifts (tenant_id, state, created_at DESC);

-- 2. Worker claims on open shifts
CREATE TABLE IF NOT EXISTS public.schedule_shift_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  open_shift_id uuid REFERENCES public.schedule_open_shifts (id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined', 'withdrawn')),
  note text,
  decision_note text,
  decided_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS schedule_shift_claims_pending_uniq
  ON public.schedule_shift_claims (shift_id, worker_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS schedule_shift_claims_tenant_status_idx
  ON public.schedule_shift_claims (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS schedule_shift_claims_shift_status_idx
  ON public.schedule_shift_claims (shift_id, status);

-- 3. Direct shift offers to top-3 matches (Staffing) or eligible team (SMB)
CREATE TABLE IF NOT EXISTS public.schedule_shift_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  offer_batch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  mode text NOT NULL DEFAULT 'top_3'
    CHECK (mode IN ('top_3', 'team', 'direct')),
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'accepted', 'declined', 'expired', 'withdrawn')),
  message text,
  expires_at timestamptz,
  offered_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS schedule_shift_offers_active_uniq
  ON public.schedule_shift_offers (shift_id, worker_id)
  WHERE status = 'sent';

CREATE INDEX IF NOT EXISTS schedule_shift_offers_tenant_status_idx
  ON public.schedule_shift_offers (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS schedule_shift_offers_shift_idx
  ON public.schedule_shift_offers (shift_id, status);

-- 4. Worker qualifications: Staffing client clearance / SMB location training
CREATE TABLE IF NOT EXISTS public.worker_qualifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients (id) ON DELETE CASCADE,
  facility_id uuid REFERENCES public.facility (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'cleared'
    CHECK (status IN ('cleared', 'pending', 'revoked')),
  cleared_at timestamptz DEFAULT now(),
  cleared_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT worker_qualifications_target_required CHECK (
    client_id IS NOT NULL OR facility_id IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS worker_qualifications_client_uniq
  ON public.worker_qualifications (tenant_id, worker_id, client_id)
  WHERE client_id IS NOT NULL AND facility_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS worker_qualifications_facility_uniq
  ON public.worker_qualifications (tenant_id, worker_id, facility_id)
  WHERE facility_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS worker_qualifications_tenant_worker_idx
  ON public.worker_qualifications (tenant_id, worker_id, status);

-- 5. Required credentials per position (optional location override) + shift override audit columns
CREATE TABLE IF NOT EXISTS public.position_required_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  facility_id uuid REFERENCES public.facility (id) ON DELETE CASCADE,
  position_title text NOT NULL
    CHECK (char_length(btrim(position_title)) BETWEEN 1 AND 120),
  credential_name text NOT NULL
    CHECK (char_length(btrim(credential_name)) BETWEEN 1 AND 160),
  is_mandatory boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS position_required_credentials_uniq
  ON public.position_required_credentials (
    tenant_id,
    COALESCE(facility_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(btrim(position_title)),
    lower(btrim(credential_name))
  );

CREATE INDEX IF NOT EXISTS position_required_credentials_tenant_idx
  ON public.position_required_credentials (tenant_id, position_title);

ALTER TABLE public.employee_schedule_shifts
  ADD COLUMN IF NOT EXISTS credential_override boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS credential_override_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS credential_override_at timestamptz,
  ADD COLUMN IF NOT EXISTS credential_override_reason text;

-- 6. Server-side persisted schedule saved views (per user per tenant)
CREATE TABLE IF NOT EXISTS public.schedule_saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  name text NOT NULL
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  gaps boolean NOT NULL DEFAULT false,
  range_mode text NOT NULL DEFAULT 'week'
    CHECK (range_mode IN ('day', 'week')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS schedule_saved_views_user_name_uniq
  ON public.schedule_saved_views (tenant_id, user_id, lower(btrim(name)));

CREATE INDEX IF NOT EXISTS schedule_saved_views_tenant_user_idx
  ON public.schedule_saved_views (tenant_id, user_id, updated_at DESC);

-- Tenant isolation validation trigger across new scheduling tables
CREATE OR REPLACE FUNCTION public.assert_schedule_feature_row_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  IF TG_TABLE_NAME = 'schedule_open_shifts' THEN
    SELECT tenant_id INTO v_tenant FROM public.employee_schedule_shifts WHERE id = NEW.shift_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Shift does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME = 'schedule_shift_claims' THEN
    SELECT tenant_id INTO v_tenant FROM public.employee_schedule_shifts WHERE id = NEW.shift_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Shift does not belong to this organization';
    END IF;
    SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.worker_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME = 'schedule_shift_offers' THEN
    SELECT tenant_id INTO v_tenant FROM public.employee_schedule_shifts WHERE id = NEW.shift_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Shift does not belong to this organization';
    END IF;
    SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.worker_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
  ELSIF TG_TABLE_NAME = 'worker_qualifications' THEN
    SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.worker_id;
    IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Employee does not belong to this organization';
    END IF;
    IF NEW.client_id IS NOT NULL THEN
      SELECT tenant_id INTO v_tenant FROM public.clients WHERE id = NEW.client_id;
      IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'Client does not belong to this organization';
      END IF;
    END IF;
    IF NEW.facility_id IS NOT NULL THEN
      SELECT tenant_id INTO v_tenant FROM public.facility WHERE id = NEW.facility_id;
      IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'Location does not belong to this organization';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'position_required_credentials' THEN
    IF NEW.facility_id IS NOT NULL THEN
      SELECT tenant_id INTO v_tenant FROM public.facility WHERE id = NEW.facility_id;
      IF v_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'Location does not belong to this organization';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_schedule_feature_row_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_schedule_feature_row_scope() TO authenticated, service_role;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'schedule_open_shifts',
    'schedule_shift_claims',
    'schedule_shift_offers',
    'worker_qualifications',
    'position_required_credentials',
    'schedule_saved_views'
  ]
  LOOP
    IF t <> 'schedule_saved_views' THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_assert_scope ON public.%I', t, t);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_assert_scope BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.assert_schedule_feature_row_scope()',
        t, t
      );
    END IF;

    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_set_updated_at ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t, t
    );

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_write', t);

    IF t = 'schedule_saved_views' THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id AND ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id))))',
        t || '_staff_select', t
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id AND ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))) WITH CHECK ((SELECT auth.uid()) = user_id AND ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id))))',
        t || '_staff_write', t
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))',
        t || '_staff_select', t
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id))) WITH CHECK ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))',
        t || '_staff_write', t
      );
    END IF;

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
