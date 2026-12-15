BEGIN;
DO $$
BEGIN
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.dialpad_contact_links'::regclass), 'Contact links must use RLS';
  ASSERT NOT has_table_privilege('anon', 'public.dialpad_contact_links', 'SELECT'), 'Anonymous users must not read links';
  ASSERT NOT has_table_privilege('authenticated', 'public.dialpad_contact_links', 'SELECT'), 'Read through the tenant-scoped staff API';
  ASSERT NOT has_table_privilege('authenticated', 'public.dialpad_contact_links', 'INSERT'), 'Validate person ownership on the server';
  ASSERT NOT has_table_privilege('service_role', 'public.dialpad_contact_links', 'UPDATE'), 'Shared numbers must not silently reassign history';
  ASSERT has_table_privilege('service_role', 'public.dialpad_contact_links', 'INSERT'), 'Server must be able to save links';
  ASSERT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.dialpad_contact_links'::regclass AND contype = 'p' AND pg_get_constraintdef(oid) = 'PRIMARY KEY (tenant_id, phone)'), 'Phone links must be tenant scoped';
END $$;
ROLLBACK;
