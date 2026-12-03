-- Existing duplicate rows remain intact; serialize and reject new duplicate names.
CREATE INDEX IF NOT EXISTS clients_tenant_company_name_normalized_idx
  ON public.clients (tenant_id, lower(btrim(company_name)));

CREATE OR REPLACE FUNCTION public.guard_client_company_name_uniqueness()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  normalized_name text := pg_catalog.lower(pg_catalog.btrim(NEW.company_name));
BEGIN
  IF normalized_name IS NULL OR normalized_name = '' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id
      AND normalized_name IS NOT DISTINCT FROM pg_catalog.lower(pg_catalog.btrim(OLD.company_name)) THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Repeatable Read cannot refresh the duplicate lookup after another writer commits.
  IF pg_catalog.current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION USING ERRCODE = '40001',
      MESSAGE = 'Retry client name changes using Read Committed or Serializable isolation.';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'brasshr:client-company:' || NEW.tenant_id::text || ':' || normalized_name, 0));
  IF EXISTS (
    SELECT 1 FROM public.clients AS c
    WHERE c.tenant_id = NEW.tenant_id
      AND pg_catalog.lower(pg_catalog.btrim(c.company_name)) = normalized_name
      AND c.id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23505',
      CONSTRAINT = 'clients_tenant_company_name_guard',
      MESSAGE = 'A client with this company name already exists. Open the existing client or choose a different name.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_client_company_name_uniqueness() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_client_company_name_uniqueness ON public.clients;
CREATE TRIGGER guard_client_company_name_uniqueness
  BEFORE INSERT OR UPDATE OF company_name, tenant_id ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.guard_client_company_name_uniqueness();
