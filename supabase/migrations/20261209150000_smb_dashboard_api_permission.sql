-- Allow staff to load the SMB owner dashboard API (always-granted dashboard module).
-- Staff authorization reads permission_resources, so code catalog changes alone are not enough.
UPDATE public.permission_resources
SET api_prefixes = coalesce(api_prefixes, ARRAY[]::text[]) || ARRAY['/api/admin/smb-dashboard']::text[]
WHERE key = 'dashboard'
  AND NOT (
    '/api/admin/smb-dashboard' = ANY (coalesce(api_prefixes, ARRAY[]::text[]))
  );
