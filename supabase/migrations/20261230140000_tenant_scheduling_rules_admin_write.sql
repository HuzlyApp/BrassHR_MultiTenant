-- Restrict tenant scheduling-rule writes to tenant admins / god admins.

DROP POLICY IF EXISTS tenant_scheduling_rules_staff_write ON public.tenant_scheduling_rules;
CREATE POLICY tenant_scheduling_rules_admin_write
  ON public.tenant_scheduling_rules
  FOR ALL TO authenticated
  USING (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_admin(tenant_id))
  )
  WITH CHECK (
    (SELECT public.is_god_admin_user())
    OR (SELECT public.user_is_tenant_admin(tenant_id))
  );
