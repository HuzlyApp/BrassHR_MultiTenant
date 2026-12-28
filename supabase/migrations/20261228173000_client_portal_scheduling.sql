-- Client Portal Scheduling schema (Staffing edition):
--   0. Rename legacy fsd21 assignment_approvals / client_portal_permissions out of the way
--   1. client_portal_permissions (+ client_portal_permission_audit)
--   2. assignment_approvals
--   3. client_shift_flag (attendance flags, shift ratings, do-not-return)
--   4. employee_schedule_shifts client-request, cancellation & approval columns
--   5. client_portal_user_scopes: client sub-role (admin / manager / view_only) & department scope
--   6. Tenant scope trigger + RLS
--   7. schedule_changes.change_type accepts client portal actions

-- ---------------------------------------------------------------------------
-- 0. Move aside untracked legacy tables (fsd21 shape) that use the same names.
--    Detected by a column only the legacy shape has; renamed, never dropped.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
  idx record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('assignment_approvals', 'shift_version'),
      ('client_portal_permissions', 'user_id')
    ) AS v(tbl, marker)
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = r.marker
    ) AND to_regclass('public.' || r.tbl || '_fsd21_legacy') IS NULL THEN
      FOR idx IN
        SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = r.tbl
      LOOP
        EXECUTE format('ALTER INDEX public.%I RENAME TO %I', idx.indexname, left(idx.indexname, 50) || '_legacy');
      END LOOP;
      EXECUTE format('ALTER TABLE public.%I RENAME TO %I', r.tbl, r.tbl || '_fsd21_legacy');
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Client portal permissions (agency-configured per client)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_portal_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  can_view boolean NOT NULL DEFAULT true,
  can_download boolean NOT NULL DEFAULT true,
  can_create_shifts boolean NOT NULL DEFAULT false,
  can_edit_shifts boolean NOT NULL DEFAULT false,
  can_cancel_shifts boolean NOT NULL DEFAULT false,
  cancellation_cutoff_hours integer NOT NULL DEFAULT 24
    CHECK (cancellation_cutoff_hours IN (12, 24, 48, 72)),
  approve_assignments_mode text NOT NULL DEFAULT 'off'
    CHECK (approve_assignments_mode IN ('off', 'optional', 'required')),
  auto_approve_hours integer NOT NULL DEFAULT 0
    CHECK (auto_approve_hours IN (0, 4, 12, 24)),
  can_flag_attendance boolean NOT NULL DEFAULT false,
  can_approve_timesheets boolean NOT NULL DEFAULT false,
  worker_details_level text NOT NULL DEFAULT 'name'
    CHECK (worker_details_level IN ('name', 'creds')),
  can_rate_workers boolean NOT NULL DEFAULT false,
  show_bill_rates boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_portal_permissions_tenant_client_key UNIQUE (tenant_id, client_id)
);

CREATE INDEX IF NOT EXISTS client_portal_permissions_client_idx
  ON public.client_portal_permissions (client_id);
CREATE INDEX IF NOT EXISTS client_portal_permissions_updated_by_idx
  ON public.client_portal_permissions (updated_by)
  WHERE updated_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.client_portal_permission_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.users (id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  what text NOT NULL,
  before_value text NOT NULL,
  after_value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS client_portal_permission_audit_lookup_idx
  ON public.client_portal_permission_audit (tenant_id, client_id, created_at DESC);
CREATE INDEX IF NOT EXISTS client_portal_permission_audit_actor_idx
  ON public.client_portal_permission_audit (actor_user_id)
  WHERE actor_user_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Assignment approvals (client approval of proposed workers)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assignment_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  facility_id uuid NOT NULL REFERENCES public.facility (id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.workers (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined', 'auto_approved')),
  proposed_at timestamptz NOT NULL DEFAULT now(),
  auto_approve_at timestamptz,
  decided_at timestamptz,
  decided_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  decided_by_name text,
  decline_reason text,
  decline_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT assignment_approvals_shift_worker_key UNIQUE (shift_id, worker_id)
);

CREATE INDEX IF NOT EXISTS assignment_approvals_client_status_idx
  ON public.assignment_approvals (tenant_id, client_id, status, proposed_at DESC);
CREATE INDEX IF NOT EXISTS assignment_approvals_facility_idx
  ON public.assignment_approvals (facility_id);
CREATE INDEX IF NOT EXISTS assignment_approvals_worker_idx
  ON public.assignment_approvals (worker_id);
CREATE INDEX IF NOT EXISTS assignment_approvals_decided_by_idx
  ON public.assignment_approvals (decided_by)
  WHERE decided_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Client shift flags, ratings & do-not-return
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_shift_flag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  facility_id uuid NOT NULL REFERENCES public.facility (id) ON DELETE CASCADE,
  shift_id uuid NOT NULL REFERENCES public.employee_schedule_shifts (id) ON DELETE CASCADE,
  worker_id uuid REFERENCES public.workers (id) ON DELETE SET NULL,
  flag_type text NOT NULL
    CHECK (flag_type IN ('late', 'noshow', 'early', 'rating', 'dnr')),
  rating integer CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  do_not_return boolean NOT NULL DEFAULT false,
  reason text,
  note text,
  created_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS client_shift_flag_shift_idx
  ON public.client_shift_flag (tenant_id, shift_id, created_at DESC);
CREATE INDEX IF NOT EXISTS client_shift_flag_client_worker_idx
  ON public.client_shift_flag (tenant_id, client_id, worker_id)
  WHERE worker_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS client_shift_flag_facility_idx
  ON public.client_shift_flag (facility_id);
CREATE INDEX IF NOT EXISTS client_shift_flag_created_by_idx
  ON public.client_shift_flag (created_by)
  WHERE created_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Client request, cancellation & approval fields on employee_schedule_shifts
-- ---------------------------------------------------------------------------
ALTER TABLE public.employee_schedule_shifts
  ADD COLUMN IF NOT EXISTS requested_by_client boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requested_by_user_id uuid REFERENCES public.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS late_cancel boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS client_approval_status text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_schedule_shifts_client_approval_status_check'
      AND conrelid = 'public.employee_schedule_shifts'::regclass
  ) THEN
    ALTER TABLE public.employee_schedule_shifts
      ADD CONSTRAINT employee_schedule_shifts_client_approval_status_check
      CHECK (
        client_approval_status IS NULL
        OR client_approval_status IN ('pending', 'approved', 'declined')
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS employee_schedule_shifts_requested_by_user_idx
  ON public.employee_schedule_shifts (requested_by_user_id)
  WHERE requested_by_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS employee_schedule_shifts_cancelled_by_idx
  ON public.employee_schedule_shifts (cancelled_by)
  WHERE cancelled_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS employee_schedule_shifts_client_approval_idx
  ON public.employee_schedule_shifts (tenant_id, client_approval_status)
  WHERE client_approval_status = 'pending';

-- ---------------------------------------------------------------------------
-- 5. Client sub-roles (admin / manager / view_only) & department scope
--    Kept outside facility_manager_accounts because facility_workspace
--    'set_access' deletes and re-inserts that row on every access change.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_portal_user_scopes (
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients (id) ON DELETE CASCADE,
  portal_role text NOT NULL DEFAULT 'admin'
    CHECK (portal_role IN ('admin', 'manager', 'view_only')),
  department_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  updated_by uuid REFERENCES public.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE INDEX IF NOT EXISTS client_portal_user_scopes_user_idx
  ON public.client_portal_user_scopes (user_id);
CREATE INDEX IF NOT EXISTS client_portal_user_scopes_client_idx
  ON public.client_portal_user_scopes (tenant_id, client_id);
CREATE INDEX IF NOT EXISTS client_portal_user_scopes_updated_by_idx
  ON public.client_portal_user_scopes (updated_by)
  WHERE updated_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Tenant scope trigger + RLS + facility_manager_raw_data_deny
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_client_scheduling_row_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tenant uuid;
BEGIN
  SELECT tenant_id INTO v_tenant FROM public.clients WHERE id = NEW.client_id;
  IF v_tenant IS NULL OR v_tenant IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'Client does not belong to this organization';
  END IF;

  IF TG_TABLE_NAME IN ('assignment_approvals', 'client_shift_flag') THEN
    SELECT tenant_id INTO v_tenant FROM public.facility WHERE id = NEW.facility_id;
    IF v_tenant IS NULL OR v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Facility does not belong to this organization';
    END IF;

    SELECT tenant_id INTO v_tenant FROM public.employee_schedule_shifts WHERE id = NEW.shift_id;
    IF v_tenant IS NULL OR v_tenant IS DISTINCT FROM NEW.tenant_id THEN
      RAISE EXCEPTION 'Shift does not belong to this organization';
    END IF;

    IF NEW.worker_id IS NOT NULL THEN
      SELECT tenant_id INTO v_tenant FROM public.workers WHERE id = NEW.worker_id;
      IF v_tenant IS NULL OR v_tenant IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'Worker does not belong to this organization';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_client_scheduling_row_scope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_client_scheduling_row_scope() TO authenticated, service_role;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'client_portal_permissions',
    'client_portal_permission_audit',
    'assignment_approvals',
    'client_shift_flag',
    'client_portal_user_scopes'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_assert_scope ON public.%I', t, t);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_assert_scope BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.assert_client_scheduling_row_scope()',
      t, t
    );

    IF t <> 'client_portal_permission_audit' THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_set_updated_at ON public.%I', t, t);
      EXECUTE format(
        'CREATE TRIGGER trg_%I_set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
        t, t
      );
    END IF;

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_write', t);
    EXECUTE format('DROP POLICY IF EXISTS facility_manager_raw_data_deny ON public.%I', t);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))',
      t || '_staff_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id))) WITH CHECK ((SELECT public.is_god_admin_user()) OR (SELECT public.user_is_tenant_staff(tenant_id)))',
      t || '_staff_write', t
    );
    EXECUTE format(
      'CREATE POLICY facility_manager_raw_data_deny ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT facility_private.is_manager())) WITH CHECK (NOT (SELECT facility_private.is_manager()))',
      t
    );

    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Allow client portal actions in schedule_changes.change_type
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.schedule_changes'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%change_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.schedule_changes DROP CONSTRAINT %I', c.conname);
  END LOOP;

  ALTER TABLE public.schedule_changes
    ADD CONSTRAINT schedule_changes_change_type_check
    CHECK (change_type IN (
      'added', 'assigned', 'unassigned', 'edited', 'removed', 'call_out', 'posted', 'copied', 'cleared',
      'client_requested', 'client_edited', 'client_cancelled', 'client_approved', 'client_declined',
      'client_attendance_flag', 'client_dnr'
    ));
END $$;

NOTIFY pgrst, 'reload schema';
