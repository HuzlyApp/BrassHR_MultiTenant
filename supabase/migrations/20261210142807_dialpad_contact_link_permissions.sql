-- Supabase default privileges can otherwise retain broader service-role grants.
REVOKE ALL ON public.dialpad_contact_links FROM service_role;
GRANT SELECT, INSERT ON public.dialpad_contact_links TO service_role;
