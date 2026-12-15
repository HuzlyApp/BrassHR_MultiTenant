-- Subscription invoices stay private to platform billing. These are client service invoices.
CREATE UNIQUE INDEX facility_tenant_id_key ON public.facility(tenant_id,id);
ALTER TABLE public.job_requisitions ADD COLUMN facility_id uuid;
ALTER TABLE public.job_requisitions ADD CONSTRAINT job_requisitions_facility_tenant_fk
  FOREIGN KEY (tenant_id,facility_id) REFERENCES public.facility(tenant_id,id);
CREATE INDEX job_requisitions_facility_idx ON public.job_requisitions(tenant_id,facility_id);

-- Resolve existing job forms' facility names only when unambiguous in the tenant.
CREATE FUNCTION public.resolve_requisition_facility() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE matches uuid[];
BEGIN
 IF NEW.facility_id IS NULL OR (TG_OP='UPDATE' AND NEW.facility_id IS NOT DISTINCT FROM OLD.facility_id
    AND (NEW.facility IS DISTINCT FROM OLD.facility OR NEW.facility_name IS DISTINCT FROM OLD.facility_name)) THEN
  SELECT array_agg(f.id) INTO matches FROM public.facility f
  WHERE f.tenant_id=NEW.tenant_id AND f.archived_at IS NULL
   AND (lower(trim(f.name)) IN (lower(trim(NEW.facility)),lower(trim(NEW.facility_name)))
     OR f.id::text IN (NEW.facility,NEW.facility_name));
  NEW.facility_id := CASE WHEN cardinality(matches)=1 THEN matches[1] ELSE NULL END;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.resolve_requisition_facility() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER resolve_requisition_facility BEFORE INSERT OR UPDATE OF facility,facility_name,facility_id
 ON public.job_requisitions FOR EACH ROW EXECUTE FUNCTION public.resolve_requisition_facility();
UPDATE public.job_requisitions SET facility_id=NULL WHERE facility_id IS NULL AND (facility IS NOT NULL OR facility_name IS NOT NULL);

CREATE TABLE public.client_billing_invoices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, client_id uuid NOT NULL,
 invoice_number text NOT NULL CHECK (length(trim(invoice_number))>0),
 service_start date NOT NULL, service_end date NOT NULL CHECK (service_end>=service_start),
 issued_at date NOT NULL, due_at date NOT NULL CHECK (due_at>=issued_at),
 currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','paid','disputed','void')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,client_id,id), UNIQUE(tenant_id,invoice_number),
 FOREIGN KEY(tenant_id,client_id) REFERENCES public.clients(tenant_id,id)
);
CREATE INDEX client_billing_invoices_client_idx ON public.client_billing_invoices(tenant_id,client_id,issued_at);
CREATE TABLE public.client_billing_invoice_lines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, client_id uuid NOT NULL,
 invoice_id uuid NOT NULL, facility_id uuid NOT NULL,
 description text NOT NULL, service_date date NOT NULL,
 quantity numeric(12,4) NOT NULL CHECK (quantity>=0), unit_rate numeric(12,2) NOT NULL CHECK (unit_rate>=0),
 amount numeric(14,2) GENERATED ALWAYS AS (round(quantity*unit_rate,2)) STORED,
 FOREIGN KEY(tenant_id,client_id,invoice_id) REFERENCES public.client_billing_invoices(tenant_id,client_id,id),
 FOREIGN KEY(tenant_id,client_id,facility_id) REFERENCES public.facility(tenant_id,client_id,id)
);
CREATE INDEX client_billing_lines_facility_idx ON public.client_billing_invoice_lines(tenant_id,facility_id,service_date);
CREATE INDEX client_billing_lines_invoice_idx ON public.client_billing_invoice_lines(tenant_id,client_id,invoice_id);
CREATE TABLE public.facility_monthly_budgets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, client_id uuid NOT NULL, facility_id uuid NOT NULL,
 month date NOT NULL CHECK (extract(day FROM month)=1),
 currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
 amount numeric(14,2) NOT NULL CHECK(amount>=0),
 UNIQUE(tenant_id,facility_id,month,currency),
 FOREIGN KEY(tenant_id,client_id,facility_id) REFERENCES public.facility(tenant_id,client_id,id)
);
-- All portal reads pass through the existing actor-validated server workspace.
ALTER TABLE public.client_billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_billing_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_monthly_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_billing_invoices,public.client_billing_invoice_lines,public.facility_monthly_budgets FROM anon,authenticated;
GRANT ALL ON public.client_billing_invoices,public.client_billing_invoice_lines,public.facility_monthly_budgets TO service_role;
