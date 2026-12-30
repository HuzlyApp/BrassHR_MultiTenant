-- Per-tenant Admin Scheduling Rules (FSD 4.0a / 5.7.2a / 5.13.3).

CREATE TABLE IF NOT EXISTS public.tenant_scheduling_rules (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants (id) ON DELETE CASCADE,
  availability_feeds_auto_fill boolean NOT NULL DEFAULT true,
  require_approved_credentials boolean NOT NULL DEFAULT true,
  availability_changes_immediate boolean NOT NULL DEFAULT true,
  max_hours_per_week_default integer NOT NULL DEFAULT 40
    CHECK (max_hours_per_week_default BETWEEN 8 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tenant_scheduling_rules IS
  'Per-tenant scheduling rules configured in Admin Settings -> Scheduling & Time -> Scheduling rules.';

CREATE INDEX IF NOT EXISTS tenant_scheduling_rules_updated_idx
  ON public.tenant_scheduling_rules (updated_at DESC);

DROP TRIGGER IF EXISTS trg_tenant_scheduling_rules_set_updated_at
  ON public.tenant_scheduling_rules;
CREATE TRIGGER trg_tenant_scheduling_rules_set_updated_at
BEFORE UPDATE ON public.tenant_scheduling_rules
FOR EACH ROW
EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.tenant_scheduling_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_scheduling_rules FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_scheduling_rules_staff_select ON public.tenant_scheduling_rules;
CREATE POLICY tenant_scheduling_rules_staff_select
  ON public.tenant_scheduling_rules
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  );

DROP POLICY IF EXISTS tenant_scheduling_rules_staff_write ON public.tenant_scheduling_rules;
CREATE POLICY tenant_scheduling_rules_staff_write
  ON public.tenant_scheduling_rules
  FOR ALL TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  )
  WITH CHECK (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_staff(tenant_id))
  );

REVOKE ALL ON TABLE public.tenant_scheduling_rules FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tenant_scheduling_rules TO authenticated;
GRANT ALL ON TABLE public.tenant_scheduling_rules TO service_role;

INSERT INTO public.tenant_scheduling_rules (
  tenant_id,
  availability_feeds_auto_fill,
  require_approved_credentials,
  availability_changes_immediate,
  max_hours_per_week_default
)
SELECT t.id, true, true, true, 40
FROM public.tenants t
WHERE NOT EXISTS (
  SELECT 1
  FROM public.tenant_scheduling_rules r
  WHERE r.tenant_id = t.id
);

NOTIFY pgrst, 'reload schema';
