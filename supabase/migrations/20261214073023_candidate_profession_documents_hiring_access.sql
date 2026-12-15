-- Candidate License/Certifications and Documents call /api/admin/profession-documents.
-- That API stayed on company settings, so a recruiter with Hiring access still got 403.
-- Keep the settings grant, and also allow Hiring and People. Authorization accepts any matching grant.
UPDATE public.permission_resources
SET api_prefixes = coalesce(api_prefixes, ARRAY[]::text[]) || ARRAY['/api/admin/profession-documents']::text[]
WHERE key IN ('hiring', 'people')
  AND NOT (
    '/api/admin/profession-documents' = ANY (coalesce(api_prefixes, ARRAY[]::text[]))
  );
