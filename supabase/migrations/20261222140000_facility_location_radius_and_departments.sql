-- Location records keep every existing facility column.
-- New scheduling fields from the Locations screen: clock-in radius and
-- the departments and positions configured at each location.

ALTER TABLE public.facility
  ADD COLUMN IF NOT EXISTS clock_in_radius_meters integer NOT NULL DEFAULT 150;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'facility_clock_in_radius_allowed'
      AND conrelid = 'public.facility'::regclass
  ) THEN
    ALTER TABLE public.facility
      ADD CONSTRAINT facility_clock_in_radius_allowed
      CHECK (clock_in_radius_meters IN (100, 150, 200, 300, 500));
  END IF;
END $$;

COMMENT ON COLUMN public.facility.clock_in_radius_meters IS
  'Clock-in geofence radius in meters for this location.';

CREATE TABLE IF NOT EXISTS public.facility_departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  facility_id uuid NOT NULL REFERENCES public.facility (id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES public.departments (id) ON DELETE CASCADE,
  positions text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT facility_departments_facility_department_key UNIQUE (facility_id, department_id)
);

COMMENT ON TABLE public.facility_departments IS
  'Departments and positions configured at one location. The department catalog stays tenant-wide.';

CREATE INDEX IF NOT EXISTS facility_departments_tenant_facility_idx
  ON public.facility_departments (tenant_id, facility_id);

DROP TRIGGER IF EXISTS trg_facility_departments_set_updated_at ON public.facility_departments;
CREATE TRIGGER trg_facility_departments_set_updated_at
  BEFORE UPDATE ON public.facility_departments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.assert_facility_department_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_facility_tenant uuid;
  v_department_tenant uuid;
BEGIN
  SELECT tenant_id INTO v_facility_tenant
  FROM public.facility
  WHERE id = NEW.facility_id;

  SELECT tenant_id INTO v_department_tenant
  FROM public.departments
  WHERE id = NEW.department_id;

  IF v_facility_tenant IS NULL OR v_facility_tenant IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'Location does not belong to this organization';
  END IF;

  IF v_department_tenant IS NULL OR v_department_tenant IS DISTINCT FROM NEW.tenant_id THEN
    RAISE EXCEPTION 'Department does not belong to this organization';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.assert_facility_department_scope() IS
  'Rejects a location department link whose location or department belongs to another tenant.';

REVOKE ALL ON FUNCTION public.assert_facility_department_scope() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.assert_facility_department_scope() FROM anon;
GRANT EXECUTE ON FUNCTION public.assert_facility_department_scope() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_facility_departments_assert_scope ON public.facility_departments;
CREATE TRIGGER trg_facility_departments_assert_scope
  BEFORE INSERT OR UPDATE OF tenant_id, facility_id, department_id ON public.facility_departments
  FOR EACH ROW
  EXECUTE FUNCTION public.assert_facility_department_scope();

ALTER TABLE public.facility_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_departments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS facility_departments_staff_select ON public.facility_departments;
CREATE POLICY facility_departments_staff_select
  ON public.facility_departments
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  );

DROP POLICY IF EXISTS facility_departments_staff_write ON public.facility_departments;
CREATE POLICY facility_departments_staff_write
  ON public.facility_departments
  FOR ALL
  TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  )
  WITH CHECK (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  );

REVOKE ALL ON TABLE public.facility_departments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.facility_departments TO authenticated;
GRANT ALL ON TABLE public.facility_departments TO service_role;

NOTIFY pgrst, 'reload schema';
