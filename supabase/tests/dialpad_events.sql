BEGIN;
DO $$
BEGIN
  ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.dialpad_events'::regclass), 'Dialpad events must use RLS';
  ASSERT NOT has_table_privilege('anon', 'public.dialpad_events', 'SELECT'), 'Anonymous users must not read call content';
  ASSERT NOT has_table_privilege('authenticated', 'public.dialpad_events', 'SELECT'), 'Reads must use the staff API tenant scope';
  ASSERT NOT has_table_privilege('authenticated', 'public.dialpad_events', 'INSERT'), 'Only signed webhooks may write events';
  ASSERT has_table_privilege('service_role', 'public.dialpad_events', 'INSERT'), 'Webhook storage requires insert';
  ASSERT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.dialpad_events'::regclass AND contype = 'f'), 'Tenant foreign key required';
END $$;
ROLLBACK;
