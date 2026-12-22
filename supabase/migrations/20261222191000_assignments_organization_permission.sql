-- Assignments page/API belong to the Organization module.
-- Staff authorization reads permission_resources, so code catalog changes alone
-- are not enough. Without these prefixes, /admin_recruiter/assignments and
-- /api/admin/assignments are classified as unmapped and return "Page not found".

UPDATE public.permission_resources
SET
  description = 'Manage facilities, clients, locations, and assignments.',
  page_prefixes = (
    SELECT ARRAY(
      SELECT DISTINCT prefix
      FROM unnest(
        coalesce(page_prefixes, ARRAY[]::text[])
        || ARRAY['/admin_recruiter/assignments']::text[]
      ) AS prefix
      ORDER BY prefix
    )
  ),
  api_prefixes = (
    SELECT ARRAY(
      SELECT DISTINCT prefix
      FROM unnest(
        coalesce(api_prefixes, ARRAY[]::text[])
        || ARRAY['/api/admin/assignments']::text[]
      ) AS prefix
      ORDER BY prefix
    )
  )
WHERE key = 'organization';
