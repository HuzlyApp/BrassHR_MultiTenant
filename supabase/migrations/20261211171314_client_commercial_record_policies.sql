-- These records are served only through the actor-validated facility portal.
CREATE POLICY client_billing_invoices_server_only ON public.client_billing_invoices
 FOR ALL TO anon,authenticated USING(false) WITH CHECK(false);
CREATE POLICY client_billing_lines_server_only ON public.client_billing_invoice_lines
 FOR ALL TO anon,authenticated USING(false) WITH CHECK(false);
CREATE POLICY facility_budgets_server_only ON public.facility_monthly_budgets
 FOR ALL TO anon,authenticated USING(false) WITH CHECK(false);
