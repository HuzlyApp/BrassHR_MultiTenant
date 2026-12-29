-- Drop only exact, non-constraint duplicates; retain a valid equivalent index.
SET lock_timeout = '1s';
DO $migration$
DECLARE pair record; old_oid oid; keep_oid oid; old_index record; keep_index record;
BEGIN
 FOR pair IN SELECT * FROM (VALUES
 ('idx_support_ticket_messages_ticket','support_ticket_messages_ticket_created_idx'),
 ('idx_support_tickets_tenant_status','support_tickets_tenant_status_idx'),
 ('idx_tenant_onboarding_steps_config_sort','tenant_onboarding_steps_config_sort_idx'),
 ('idx_users_tenant','idx_users_tenant_id'),
 ('idx_worker_tenant','idx_worker_tenant_id'),
 ('idx_worker_tenant_status','worker_tenant_worker_status_idx')
 ) AS pairs(remove_name,keep_name)
 LOOP
  old_oid := to_regclass(format('public.%I',pair.remove_name));
  keep_oid := to_regclass(format('public.%I',pair.keep_name));
  IF old_oid IS NULL THEN CONTINUE; END IF;
  IF keep_oid IS NULL THEN RAISE EXCEPTION 'Missing retained index %',pair.keep_name; END IF;
  SELECT * INTO old_index FROM pg_catalog.pg_index WHERE indexrelid=old_oid;
  SELECT * INTO keep_index FROM pg_catalog.pg_index WHERE indexrelid=keep_oid;
  IF old_index.indisprimary OR old_index.indisunique OR old_index.indisreplident
    OR NOT keep_index.indisvalid OR NOT keep_index.indisready
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conindid=old_oid)
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_depend WHERE objid=old_oid AND deptype='e')
    OR (to_jsonb(old_index)-'indexrelid') IS DISTINCT FROM (to_jsonb(keep_index)-'indexrelid')
    OR (SELECT relam FROM pg_catalog.pg_class WHERE oid=old_oid) IS DISTINCT FROM (SELECT relam FROM pg_catalog.pg_class WHERE oid=keep_oid)
    OR (SELECT reloptions FROM pg_catalog.pg_class WHERE oid=old_oid) IS DISTINCT FROM (SELECT reloptions FROM pg_catalog.pg_class WHERE oid=keep_oid)
  THEN RAISE EXCEPTION 'Index equivalence/dependency drift: %',pair.remove_name; END IF;
  EXECUTE format('DROP INDEX public.%I',pair.remove_name);
 END LOOP;
END
$migration$;
RESET lock_timeout;
;

