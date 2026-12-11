-- SMB Edition FSD S4 / Sec 5.6 (Q12):
-- Finalize built-in Manager role permissions for SMB tenants only (Staffing tenants unchanged).
-- An SMB Manager can view/edit Hiring, Jobs, and Scheduling (time/PTO approvals), view People and
-- Work Sites, and manage Personal Settings / Notifications, without destructive deletes or company admin settings.

UPDATE public.tenant_role_permissions trp
SET
  can_view = CASE trp.resource_key
    WHEN 'hiring' THEN true
    WHEN 'jobs' THEN true
    WHEN 'scheduling' THEN true
    WHEN 'people' THEN true
    WHEN 'organization' THEN true
    WHEN 'settings_profile' THEN true
    WHEN 'settings_notifications' THEN true
    ELSE false
  END,
  can_edit = CASE trp.resource_key
    WHEN 'hiring' THEN true
    WHEN 'jobs' THEN true
    WHEN 'scheduling' THEN true
    WHEN 'settings_profile' THEN true
    WHEN 'settings_notifications' THEN true
    ELSE false
  END,
  can_delete = false
FROM public.tenant_categories tc
WHERE tc.tenant_id = trp.tenant_id
  AND tc.category = 'SMB'
  AND trp.role_key = 'manager';

CREATE OR REPLACE FUNCTION public.seed_tenant_role_access(p_tenant_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_smb boolean := false;
BEGIN
  SELECT (tc.category = 'SMB')
  INTO v_is_smb
  FROM public.tenant_categories tc
  WHERE tc.tenant_id = p_tenant_id;

  v_is_smb := coalesce(v_is_smb, false);

  INSERT INTO public.tenant_roles (tenant_id, role_key, label, description, is_system, is_admin, allow_external)
  SELECT
    p_tenant_id,
    sr.key,
    sr.label,
    CASE WHEN sr.key = 'manager' AND v_is_smb THEN 'Department / location supervisor (review candidates, schedule, approve time & PTO).' ELSE '' END,
    true,
    sr.is_admin,
    sr.key IN ('hr', 'recruiter', 'finance', 'support')
  FROM public.staff_roles sr
  WHERE sr.is_active
    AND sr.is_staff
  ON CONFLICT (tenant_id, role_key) DO NOTHING;

  INSERT INTO public.tenant_role_permissions (tenant_id, role_key, resource_key, can_view, can_edit, can_delete)
  SELECT tr.tenant_id, tr.role_key, pr.key, true, true, true
  FROM public.tenant_roles tr
  JOIN public.permission_resources pr ON pr.always_granted = false
  WHERE tr.tenant_id = p_tenant_id
    AND tr.is_system
    AND tr.is_admin
  ON CONFLICT (tenant_id, role_key, resource_key) DO NOTHING;

  -- SMB Manager role: scoped supervisor grants (no delete on modules, no mail/chat/company settings).
  IF v_is_smb THEN
    INSERT INTO public.tenant_role_permissions (tenant_id, role_key, resource_key, can_view, can_edit, can_delete)
    SELECT
      tr.tenant_id,
      tr.role_key,
      pr.key,
      pr.key = ANY (ARRAY['hiring', 'jobs', 'scheduling', 'people', 'organization', 'settings_profile', 'settings_notifications']),
      pr.key = ANY (ARRAY['hiring', 'jobs', 'scheduling', 'settings_profile', 'settings_notifications']),
      false
    FROM public.tenant_roles tr
    JOIN public.permission_resources pr ON pr.always_granted = false
    WHERE tr.tenant_id = p_tenant_id
      AND tr.is_system
      AND tr.role_key = 'manager'
    ON CONFLICT (tenant_id, role_key, resource_key) DO NOTHING;
  END IF;

  INSERT INTO public.tenant_role_permissions (tenant_id, role_key, resource_key, can_view, can_edit, can_delete)
  SELECT tr.tenant_id, tr.role_key, pr.key, true, true, true
  FROM public.tenant_roles tr
  JOIN public.permission_resources pr
    ON pr.always_granted = false
   AND pr.key = ANY (ARRAY[
     'hiring',
     'people',
     'organization',
     'jobs',
     'scheduling',
     'mail',
     'chat',
     'settings_profile',
     'settings_notifications'
   ])
  WHERE tr.tenant_id = p_tenant_id
    AND tr.is_system
    AND NOT tr.is_admin
    AND NOT (v_is_smb AND tr.role_key = 'manager')
  ON CONFLICT (tenant_id, role_key, resource_key) DO NOTHING;

  INSERT INTO public.tenant_role_permissions (tenant_id, role_key, resource_key, can_view, can_edit, can_delete)
  SELECT tr.tenant_id, tr.role_key, pr.key, false, false, false
  FROM public.tenant_roles tr
  JOIN public.permission_resources pr ON pr.always_granted = false
  WHERE tr.tenant_id = p_tenant_id
    AND tr.is_system
    AND NOT tr.is_admin
  ON CONFLICT (tenant_id, role_key, resource_key) DO NOTHING;
END;
$function$;

NOTIFY pgrst, 'reload schema';
