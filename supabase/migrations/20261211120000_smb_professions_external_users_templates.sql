-- SMB Edition FSD S5 (D5), S7 (D4/F8), and P13:
-- 1. Profession responsible-party fields (worker, internal_user, external_user, email_alias).
-- 2. External / third-party user classification, access expiration, and department/location/job/profession scopes.
-- 3. Recruiter document template edition_scope so SMB Offer & Agreement starter sets stay isolated from Staffing.

-- ---------------------------------------------------------------------------
-- 1. Profession responsible party (FSD D5 / S5)
-- ---------------------------------------------------------------------------
ALTER TABLE public.tenant_professions
  ADD COLUMN IF NOT EXISTS responsible_party_type text,
  ADD COLUMN IF NOT EXISTS responsible_party_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS responsible_party_worker_id uuid REFERENCES public.worker (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS responsible_party_email text,
  ADD COLUMN IF NOT EXISTS responsible_party_label text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tenant_professions_responsible_party_type_chk'
      AND conrelid = 'public.tenant_professions'::regclass
  ) THEN
    ALTER TABLE public.tenant_professions
      ADD CONSTRAINT tenant_professions_responsible_party_type_chk CHECK (
        responsible_party_type IS NULL
        OR responsible_party_type IN ('worker', 'internal_user', 'external_user', 'email_alias')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tenant_professions_responsible_party_email_len_chk'
      AND conrelid = 'public.tenant_professions'::regclass
  ) THEN
    ALTER TABLE public.tenant_professions
      ADD CONSTRAINT tenant_professions_responsible_party_email_len_chk CHECK (
        responsible_party_email IS NULL OR char_length(btrim(responsible_party_email)) <= 254
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tenant_professions_responsible_party_label_len_chk'
      AND conrelid = 'public.tenant_professions'::regclass
  ) THEN
    ALTER TABLE public.tenant_professions
      ADD CONSTRAINT tenant_professions_responsible_party_label_len_chk CHECK (
        responsible_party_label IS NULL OR char_length(btrim(responsible_party_label)) <= 200
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tenant_professions_responsible_party_consistency_chk'
      AND conrelid = 'public.tenant_professions'::regclass
  ) THEN
    ALTER TABLE public.tenant_professions
      ADD CONSTRAINT tenant_professions_responsible_party_consistency_chk CHECK (
        (
          responsible_party_type IS NULL
          AND responsible_party_user_id IS NULL
          AND responsible_party_worker_id IS NULL
          AND responsible_party_email IS NULL
        )
        OR (
          responsible_party_type = 'worker'
          AND responsible_party_worker_id IS NOT NULL
          AND responsible_party_user_id IS NULL
          AND responsible_party_email IS NULL
        )
        OR (
          responsible_party_type IN ('internal_user', 'external_user')
          AND responsible_party_user_id IS NOT NULL
          AND responsible_party_worker_id IS NULL
          AND responsible_party_email IS NULL
        )
        OR (
          responsible_party_type = 'email_alias'
          AND responsible_party_email IS NOT NULL
          AND btrim(responsible_party_email) <> ''
          AND responsible_party_user_id IS NULL
          AND responsible_party_worker_id IS NULL
        )
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS tenant_professions_resp_user_idx
  ON public.tenant_professions (tenant_id, responsible_party_user_id)
  WHERE responsible_party_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS tenant_professions_resp_worker_idx
  ON public.tenant_professions (tenant_id, responsible_party_worker_id)
  WHERE responsible_party_worker_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. External / third-party users & scopes (FSD D4 / S7 / Sec 5.6)
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_roles
  ADD COLUMN IF NOT EXISTS user_category text NOT NULL DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS external_role_type text,
  ADD COLUMN IF NOT EXISTS external_firm_name text,
  ADD COLUMN IF NOT EXISTS access_expires_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_roles_user_category_chk'
      AND conrelid = 'public.user_roles'::regclass
  ) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT user_roles_user_category_chk CHECK (user_category IN ('internal', 'external'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_roles_external_role_type_chk'
      AND conrelid = 'public.user_roles'::regclass
  ) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT user_roles_external_role_type_chk CHECK (
        external_role_type IS NULL
        OR external_role_type IN (
          'outsourced_hr_admin',
          'outsourced_recruiter',
          'accounting_assistant',
          'compliance_contact'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_roles_external_firm_len_chk'
      AND conrelid = 'public.user_roles'::regclass
  ) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT user_roles_external_firm_len_chk CHECK (
        external_firm_name IS NULL OR char_length(btrim(external_firm_name)) <= 160
      );
  END IF;
END $$;

ALTER TABLE public.staff_invitations
  ADD COLUMN IF NOT EXISTS user_category text NOT NULL DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS external_role_type text,
  ADD COLUMN IF NOT EXISTS external_firm_name text,
  ADD COLUMN IF NOT EXISTS access_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS external_scopes jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_invitations_user_category_chk'
      AND conrelid = 'public.staff_invitations'::regclass
  ) THEN
    ALTER TABLE public.staff_invitations
      ADD CONSTRAINT staff_invitations_user_category_chk CHECK (user_category IN ('internal', 'external'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_invitations_external_role_type_chk'
      AND conrelid = 'public.staff_invitations'::regclass
  ) THEN
    ALTER TABLE public.staff_invitations
      ADD CONSTRAINT staff_invitations_external_role_type_chk CHECK (
        external_role_type IS NULL
        OR external_role_type IN (
          'outsourced_hr_admin',
          'outsourced_recruiter',
          'accounting_assistant',
          'compliance_contact'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_invitations_external_scopes_array_chk'
      AND conrelid = 'public.staff_invitations'::regclass
  ) THEN
    ALTER TABLE public.staff_invitations
      ADD CONSTRAINT staff_invitations_external_scopes_array_chk CHECK (jsonb_typeof(external_scopes) = 'array');
  END IF;
END $$;

ALTER TABLE public.tenant_roles
  ADD COLUMN IF NOT EXISTS allow_external boolean NOT NULL DEFAULT false;

UPDATE public.tenant_roles
SET allow_external = true
WHERE role_key IN ('hr', 'recruiter', 'finance', 'support')
  AND allow_external = false;

CREATE TABLE IF NOT EXISTS public.external_user_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  scope_type text NOT NULL CHECK (scope_type IN ('department', 'location', 'job', 'profession')),
  scope_value text NOT NULL CHECK (char_length(btrim(scope_value)) > 0 AND char_length(scope_value) <= 200),
  scope_label text CHECK (scope_label IS NULL OR char_length(scope_label) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS external_user_scopes_uidx
  ON public.external_user_scopes (tenant_id, user_id, scope_type, lower(btrim(scope_value)));

CREATE INDEX IF NOT EXISTS external_user_scopes_lookup_idx
  ON public.external_user_scopes (tenant_id, user_id);

ALTER TABLE public.external_user_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_user_scopes FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS external_user_scopes_admin_read ON public.external_user_scopes;
CREATE POLICY external_user_scopes_admin_read
  ON public.external_user_scopes
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.user_is_tenant_admin(tenant_id))
    OR user_id = (SELECT auth.uid())
  );

REVOKE ALL ON TABLE public.external_user_scopes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.external_user_scopes TO authenticated;
GRANT ALL ON TABLE public.external_user_scopes TO service_role;

-- Enforce external access expiration inside tenant staff / admin RLS helpers.
CREATE OR REPLACE FUNCTION public.user_is_tenant_staff(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.users u ON u.id = ur.user_id
    JOIN public.staff_roles sr
      ON sr.is_active
     AND sr.is_staff
     AND sr.key NOT IN ('facility_manager', 'client_portal')
     AND (sr.key = ur.role OR sr.storage_key = ur.role OR ur.role = ANY (sr.aliases))
    WHERE ur.user_id = (SELECT auth.uid())
      AND ur.tenant_id = p_tenant_id
      AND ur.is_active
      AND u.is_active
      AND (ur.access_expires_at IS NULL OR ur.access_expires_at > clock_timestamp())
  ) OR EXISTS (
    SELECT 1
    FROM public.users u
    JOIN public.staff_roles sr
      ON sr.is_active
     AND sr.is_staff
     AND sr.key NOT IN ('facility_manager', 'client_portal')
     AND (sr.key = u.role OR sr.storage_key = u.role OR u.role = ANY (sr.aliases))
    WHERE u.id = (SELECT auth.uid())
      AND u.tenant_id = p_tenant_id
      AND u.is_active
      AND NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = u.id
          AND ur.tenant_id = p_tenant_id
      )
  );
$function$;

CREATE OR REPLACE FUNCTION public.user_is_tenant_admin(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = (SELECT auth.uid())
      AND u.god_admin = true
  )
  OR EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.users u ON u.id = ur.user_id
    JOIN public.staff_roles sr
      ON sr.is_active
     AND sr.is_admin
     AND (sr.key = ur.role OR sr.storage_key = ur.role OR ur.role = ANY (sr.aliases))
    WHERE ur.user_id = (SELECT auth.uid())
      AND ur.tenant_id = p_tenant_id
      AND ur.is_active = true
      AND u.is_active = true
      AND (ur.access_expires_at IS NULL OR ur.access_expires_at > clock_timestamp())
  )
  OR EXISTS (
    SELECT 1
    FROM public.users u
    JOIN public.staff_roles sr
      ON sr.is_active
     AND sr.is_admin
     AND (sr.key = u.role OR sr.storage_key = u.role OR u.role = ANY (sr.aliases))
    WHERE u.id = (SELECT auth.uid())
      AND u.tenant_id = p_tenant_id
      AND u.is_active = true
      AND NOT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = u.id
          AND ur.tenant_id = p_tenant_id
          AND (ur.is_active = false OR (ur.access_expires_at IS NOT NULL AND ur.access_expires_at <= clock_timestamp()))
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.user_is_tenant_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_is_tenant_staff(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.user_is_tenant_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_is_tenant_admin(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Recruiter document template edition scope (FSD P13)
-- ---------------------------------------------------------------------------
ALTER TABLE public.recruiter_templates
  ADD COLUMN IF NOT EXISTS edition_scope text NOT NULL DEFAULT 'both';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'recruiter_templates_edition_scope_chk'
      AND conrelid = 'public.recruiter_templates'::regclass
  ) THEN
    ALTER TABLE public.recruiter_templates
      ADD CONSTRAINT recruiter_templates_edition_scope_chk CHECK (edition_scope IN ('both', 'staffing', 'smb'));
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
