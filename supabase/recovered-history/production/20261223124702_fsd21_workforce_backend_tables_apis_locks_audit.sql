-- fsd21_schema_sql
SET lock_timeout='5s';
CREATE SCHEMA IF NOT EXISTS workforce_private;
REVOKE ALL ON SCHEMA workforce_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA workforce_private TO authenticated,service_role;
ALTER TABLE public.employee_schedule_shifts
 ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
 ADD COLUMN IF NOT EXISTS confirmation_requested_at timestamptz,
 ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
 ADD COLUMN IF NOT EXISTS callout_by uuid REFERENCES public.workers(id) ON DELETE SET NULL,
 ADD COLUMN IF NOT EXISTS callout_at timestamptz,
 ADD COLUMN IF NOT EXISTS callout_reason text,
 ADD COLUMN IF NOT EXISTS unpaid_break_minutes integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS bill_rate_per_hour numeric(12,4),
 ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS is_dirty boolean NOT NULL DEFAULT true,
 ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/New_York',
 ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
 ADD COLUMN IF NOT EXISTS cancelled_by uuid,
 ADD COLUMN IF NOT EXISTS cancellation_reason text;
ALTER TABLE public.timesheets ADD COLUMN IF NOT EXISTS locked_at timestamptz, ADD COLUMN IF NOT EXISTS locked_by uuid;
CREATE TABLE IF NOT EXISTS public.worker_weekly_availability(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 worker_id uuid NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE, weekday smallint NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 morning boolean NOT NULL DEFAULT false,afternoon boolean NOT NULL DEFAULT false,evening boolean NOT NULL DEFAULT false,overnight boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(tenant_id,worker_id,weekday));
CREATE TABLE IF NOT EXISTS public.worker_unavailable_dates(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 worker_id uuid NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,unavailable_date date NOT NULL,note text,
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(tenant_id,worker_id,unavailable_date));
CREATE TABLE public.client_portal_permissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,client_id uuid NOT NULL, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 mode text NOT NULL DEFAULT 'view_only' CHECK(mode IN ('full','view_only','custom')),
 can_manage_shifts boolean NOT NULL DEFAULT false, can_approve_assignments boolean NOT NULL DEFAULT false,
 can_flag_workers boolean NOT NULL DEFAULT false, can_approve_timesheets boolean NOT NULL DEFAULT false,
 can_download boolean NOT NULL DEFAULT false, updated_by uuid, UNIQUE(tenant_id,client_id,user_id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX client_portal_permissions_tenant_created_idx ON public.client_portal_permissions(tenant_id,created_at DESC);
CREATE TABLE public.assignment_approvals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,shift_id uuid NOT NULL, worker_id uuid NOT NULL, client_id uuid NOT NULL, facility_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','superseded')),
 proposed_by uuid, decided_by uuid, decided_at timestamptz, reason text CHECK(length(reason)<=4000),
 shift_version integer NOT NULL CHECK(shift_version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX assignment_approvals_tenant_created_idx ON public.assignment_approvals(tenant_id,created_at DESC);
CREATE TABLE public.client_shift_flags(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,shift_id uuid NOT NULL, worker_id uuid NOT NULL, client_id uuid NOT NULL, facility_id uuid NOT NULL,
 rating smallint CHECK(rating BETWEEN 1 AND 5), reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 4000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','dismissed')),
 created_by uuid NOT NULL, reviewed_by uuid, reviewed_at timestamptz, review_notes text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX client_shift_flags_tenant_created_idx ON public.client_shift_flags(tenant_id,created_at DESC);
CREATE TABLE public.timesheet_edit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,timesheet_id uuid, entry_id uuid, actor_id uuid, action text NOT NULL CHECK(action IN ('insert','update','delete','unlock','lock')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 4000), before_data jsonb, after_data jsonb,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX timesheet_edit_logs_tenant_created_idx ON public.timesheet_edit_logs(tenant_id,created_at DESC);
CREATE TABLE public.announcements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 200),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 10000),
 audience text NOT NULL DEFAULT 'all' CHECK(audience IN ('all','workers','clients','staff')),
 client_id uuid, facility_id uuid, published_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz,
 created_by uuid NOT NULL, CHECK(expires_at IS NULL OR expires_at>published_at),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX announcements_tenant_created_idx ON public.announcements(tenant_id,created_at DESC);
CREATE TABLE public.cancellation_fees(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,shift_id uuid NOT NULL, client_id uuid NOT NULL, facility_id uuid NOT NULL,
 amount numeric(12,2) NOT NULL CHECK(amount>=0 AND amount<1000000000), currency text NOT NULL DEFAULT 'USD' CHECK(currency ~ '^[A-Z]{3}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','waived')),
 cancelled_at timestamptz NOT NULL DEFAULT now(), cancellation_window_hours numeric(8,2) NOT NULL CHECK(cancellation_window_hours>=0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 4000), reviewed_by uuid, reviewed_at timestamptz,
 review_notes text, UNIQUE(tenant_id,shift_id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cancellation_fees_tenant_created_idx ON public.cancellation_fees(tenant_id,created_at DESC);
CREATE TABLE public.do_not_return(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,client_id uuid NOT NULL, facility_id uuid, worker_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 4000),
 active boolean NOT NULL DEFAULT true, created_by uuid NOT NULL, reviewed_by uuid, reviewed_at timestamptz,
 UNIQUE NULLS NOT DISTINCT(tenant_id,client_id,facility_id,worker_id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX do_not_return_tenant_created_idx ON public.do_not_return(tenant_id,created_at DESC);
CREATE TABLE public.punch_edits(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,attendance_id uuid NOT NULL, worker_id uuid NOT NULL, actor_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 4000),
 before_data jsonb NOT NULL, after_data jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX punch_edits_tenant_created_idx ON public.punch_edits(tenant_id,created_at DESC);
CREATE TABLE public.time_exceptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,worker_id uuid NOT NULL, entry_id uuid, attendance_id uuid, facility_id uuid,
 exception_type text NOT NULL CHECK(exception_type IN ('missed_punch','late','early_departure','overlap','break','overtime','other')),
 details text NOT NULL CHECK(length(btrim(details)) BETWEEN 1 AND 4000),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
 created_by uuid NOT NULL, resolved_by uuid, resolved_at timestamptz, resolution_notes text,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX time_exceptions_tenant_created_idx ON public.time_exceptions(tenant_id,created_at DESC);
CREATE TABLE public.timesheet_approvals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,timesheet_id uuid NOT NULL, client_id uuid, facility_id uuid,
 decision text NOT NULL CHECK(decision IN ('approved','sent_back')), decided_by uuid NOT NULL,
 reason text CHECK(length(reason)<=4000), snapshot jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX timesheet_approvals_tenant_created_idx ON public.timesheet_approvals(tenant_id,created_at DESC);
CREATE TABLE public.pay_periods(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,period_start date NOT NULL, period_end date NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','locked','exported')),
 locked_by uuid, locked_at timestamptz, lock_reason text,
 CHECK(period_end>=period_start AND period_end-period_start<=366),
 UNIQUE(tenant_id,period_start,period_end),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX pay_periods_tenant_created_idx ON public.pay_periods(tenant_id,created_at DESC);
CREATE TABLE public.export_batches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,pay_period_id uuid NOT NULL, provider text NOT NULL CHECK(length(btrim(provider)) BETWEEN 1 AND 80),
 idempotency_key text NOT NULL CHECK(length(btrim(idempotency_key)) BETWEEN 1 AND 160),
 status text NOT NULL DEFAULT 'completed' CHECK(status IN ('completed')),
 row_count integer NOT NULL DEFAULT 0 CHECK(row_count>=0), generated_by uuid NOT NULL,
 generated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,idempotency_key),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX export_batches_tenant_created_idx ON public.export_batches(tenant_id,created_at DESC);
CREATE TABLE public.export_rows(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,batch_id uuid NOT NULL, entry_id uuid NOT NULL, timesheet_id uuid NOT NULL, worker_id uuid NOT NULL,
 facility_id uuid, department_id uuid, employee_id text NOT NULL, earning_code text NOT NULL,
 earning_type text NOT NULL CHECK(earning_type IN ('regular','overtime')),
 cost_center text NOT NULL, work_date date NOT NULL,
 minutes integer NOT NULL CHECK(minutes>0 AND minutes<=1440), rate numeric(12,4) CHECK(rate>=0),
 UNIQUE(tenant_id,batch_id,entry_id,earning_type),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX export_rows_tenant_created_idx ON public.export_rows(tenant_id,created_at DESC);
CREATE TABLE public.payroll_employee_ids(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,worker_id uuid NOT NULL, provider text NOT NULL CHECK(length(btrim(provider)) BETWEEN 1 AND 80),
 employee_id text NOT NULL CHECK(length(btrim(employee_id)) BETWEEN 1 AND 100),
 updated_by uuid NOT NULL, UNIQUE(tenant_id,provider,worker_id), UNIQUE(tenant_id,provider,employee_id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX payroll_employee_ids_tenant_created_idx ON public.payroll_employee_ids(tenant_id,created_at DESC);
CREATE TABLE public.earnings_code_maps(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,provider text NOT NULL CHECK(length(btrim(provider)) BETWEEN 1 AND 80),
 earning_type text NOT NULL CHECK(earning_type IN ('regular','overtime')),
 earning_code text NOT NULL CHECK(length(btrim(earning_code)) BETWEEN 1 AND 100),
 updated_by uuid NOT NULL, UNIQUE(tenant_id,provider,earning_type),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX earnings_code_maps_tenant_created_idx ON public.earnings_code_maps(tenant_id,created_at DESC);
CREATE TABLE public.cost_center_maps(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,provider text NOT NULL CHECK(length(btrim(provider)) BETWEEN 1 AND 80),
 facility_id uuid NOT NULL, department_id uuid,
 cost_center text NOT NULL CHECK(length(btrim(cost_center)) BETWEEN 1 AND 100),
 updated_by uuid NOT NULL, UNIQUE NULLS NOT DISTINCT(tenant_id,provider,facility_id,department_id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX cost_center_maps_tenant_created_idx ON public.cost_center_maps(tenant_id,created_at DESC);
CREATE TABLE public.timekeeping_settings(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,weekly_overtime_minutes integer NOT NULL DEFAULT 2400 CHECK(weekly_overtime_minutes BETWEEN 60 AND 10080),
 cancellation_window_hours numeric(8,2) NOT NULL DEFAULT 24 CHECK(cancellation_window_hours BETWEEN 0 AND 8760),
 cancellation_fee_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK(cancellation_fee_amount>=0 AND cancellation_fee_amount<1000000000),
 max_shift_minutes integer NOT NULL DEFAULT 960 CHECK(max_shift_minutes BETWEEN 60 AND 1440),
 allow_worker_callout boolean NOT NULL DEFAULT true, require_client_timesheet_approval boolean NOT NULL DEFAULT false,
 timezone text NOT NULL DEFAULT 'America/New_York', updated_by uuid, UNIQUE(tenant_id),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX timekeeping_settings_tenant_created_idx ON public.timekeeping_settings(tenant_id,created_at DESC);
CREATE TABLE public.demand_imports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,idempotency_key text NOT NULL CHECK(length(btrim(idempotency_key)) BETWEEN 1 AND 160),
 source_name text NOT NULL CHECK(length(btrim(source_name)) BETWEEN 1 AND 200),
 status text NOT NULL DEFAULT 'completed' CHECK(status IN ('completed')),
 row_count integer NOT NULL CHECK(row_count BETWEEN 1 AND 500),
 imported_by uuid NOT NULL, shift_ids uuid[] NOT NULL, input_data jsonb NOT NULL,
 UNIQUE(tenant_id,idempotency_key),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX demand_imports_tenant_created_idx ON public.demand_imports(tenant_id,created_at DESC);
CREATE TABLE public.position_rates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,position_title text NOT NULL CHECK(length(btrim(position_title)) BETWEEN 1 AND 120),
 client_id uuid, facility_id uuid, pay_rate numeric(12,4) NOT NULL CHECK(pay_rate>=0 AND pay_rate<1000000000),
 bill_rate numeric(12,4) CHECK(bill_rate>=0 AND bill_rate<1000000000),
 effective_from date NOT NULL, effective_to date, updated_by uuid NOT NULL,
 CHECK(effective_to IS NULL OR effective_to>=effective_from),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX position_rates_tenant_created_idx ON public.position_rates(tenant_id,created_at DESC);
CREATE UNIQUE INDEX assignment_approvals_pending_shift_idx ON public.assignment_approvals(tenant_id,shift_id) WHERE status='pending';
CREATE INDEX do_not_return_active_worker_idx ON public.do_not_return(tenant_id,worker_id,client_id,facility_id) WHERE active;
CREATE INDEX pay_periods_dates_idx ON public.pay_periods(tenant_id,period_start,period_end);
CREATE INDEX export_rows_batch_idx ON public.export_rows(tenant_id,batch_id);
CREATE INDEX timesheet_edit_logs_sheet_idx ON public.timesheet_edit_logs(tenant_id,timesheet_id,created_at DESC);
CREATE INDEX punch_edits_attendance_idx ON public.punch_edits(tenant_id,attendance_id,created_at DESC);
CREATE INDEX timesheet_approvals_sheet_idx ON public.timesheet_approvals(tenant_id,timesheet_id,created_at DESC);

CREATE FUNCTION workforce_private.validate_row_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW); pair record; ref_tenant uuid; f_client uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN RAISE EXCEPTION 'Tenant identity is immutable' USING ERRCODE='23514'; END IF;
 FOR pair IN SELECT * FROM (VALUES
 ('client_id','clients'),('facility_id','facility'),('department_id','departments'),('worker_id','workers'),
 ('shift_id','employee_schedule_shifts'),('timesheet_id','timesheets'),('entry_id','employee_timesheet_entries'),
 ('attendance_id','applicant_attendance_logs'),('pay_period_id','pay_periods'),('batch_id','export_batches')) x(k,t)
 LOOP
  IF d->>pair.k IS NOT NULL THEN
   EXECUTE format('SELECT tenant_id FROM public.%I WHERE id=$1 AND tenant_id=$2',pair.t) INTO ref_tenant USING (d->>pair.k)::uuid,NEW.tenant_id;
   IF ref_tenant IS DISTINCT FROM NEW.tenant_id THEN RAISE EXCEPTION 'Reference % does not belong to tenant',pair.k USING ERRCODE='23503'; END IF;
  END IF;
 END LOOP;
 IF d->>'facility_id' IS NOT NULL AND d->>'client_id' IS NOT NULL THEN
  SELECT client_id INTO f_client FROM public.facility WHERE tenant_id=NEW.tenant_id AND id=(d->>'facility_id')::uuid;
  IF f_client IS DISTINCT FROM (d->>'client_id')::uuid THEN RAISE EXCEPTION 'Facility does not belong to client' USING ERRCODE='23514'; END IF;
 END IF;
 IF d->>'shift_id' IS NOT NULL AND d->>'facility_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.employee_schedule_shifts s WHERE s.tenant_id=NEW.tenant_id AND s.id=(d->>'shift_id')::uuid AND s.facility_id=(d->>'facility_id')::uuid) THEN
  RAISE EXCEPTION 'Shift facility mismatch' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=now();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION workforce_private.validate_row_scope() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.client_portal_permissions FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.client_portal_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_portal_permissions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_portal_permissions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.client_portal_permissions TO authenticated;
GRANT ALL ON public.client_portal_permissions TO service_role;
CREATE POLICY fsd21_admin_read ON public.client_portal_permissions FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.assignment_approvals FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.assignment_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_approvals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.assignment_approvals FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.assignment_approvals TO authenticated;
GRANT ALL ON public.assignment_approvals TO service_role;
CREATE POLICY fsd21_admin_read ON public.assignment_approvals FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.client_shift_flags FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.client_shift_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_shift_flags FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.client_shift_flags FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.client_shift_flags TO authenticated;
GRANT ALL ON public.client_shift_flags TO service_role;
CREATE POLICY fsd21_admin_read ON public.client_shift_flags FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.timesheet_edit_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.timesheet_edit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timesheet_edit_logs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.timesheet_edit_logs FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.timesheet_edit_logs TO authenticated;
GRANT ALL ON public.timesheet_edit_logs TO service_role;
CREATE POLICY fsd21_admin_read ON public.timesheet_edit_logs FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.announcements FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.announcements FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.announcements TO authenticated;
GRANT ALL ON public.announcements TO service_role;
CREATE POLICY fsd21_admin_read ON public.announcements FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.cancellation_fees FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.cancellation_fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cancellation_fees FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.cancellation_fees FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.cancellation_fees TO authenticated;
GRANT ALL ON public.cancellation_fees TO service_role;
CREATE POLICY fsd21_admin_read ON public.cancellation_fees FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.do_not_return FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.do_not_return ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.do_not_return FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.do_not_return FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.do_not_return TO authenticated;
GRANT ALL ON public.do_not_return TO service_role;
CREATE POLICY fsd21_admin_read ON public.do_not_return FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.punch_edits FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.punch_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.punch_edits FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.punch_edits FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.punch_edits TO authenticated;
GRANT ALL ON public.punch_edits TO service_role;
CREATE POLICY fsd21_admin_read ON public.punch_edits FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.time_exceptions FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.time_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_exceptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.time_exceptions FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.time_exceptions TO authenticated;
GRANT ALL ON public.time_exceptions TO service_role;
CREATE POLICY fsd21_admin_read ON public.time_exceptions FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.timesheet_approvals FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.timesheet_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timesheet_approvals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.timesheet_approvals FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.timesheet_approvals TO authenticated;
GRANT ALL ON public.timesheet_approvals TO service_role;
CREATE POLICY fsd21_admin_read ON public.timesheet_approvals FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.pay_periods FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.pay_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pay_periods FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.pay_periods FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.pay_periods TO authenticated;
GRANT ALL ON public.pay_periods TO service_role;
CREATE POLICY fsd21_admin_read ON public.pay_periods FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.export_batches FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.export_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.export_batches FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.export_batches FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.export_batches TO authenticated;
GRANT ALL ON public.export_batches TO service_role;
CREATE POLICY fsd21_admin_read ON public.export_batches FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.export_rows FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.export_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.export_rows FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.export_rows FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.export_rows TO authenticated;
GRANT ALL ON public.export_rows TO service_role;
CREATE POLICY fsd21_admin_read ON public.export_rows FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.payroll_employee_ids FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.payroll_employee_ids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_employee_ids FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.payroll_employee_ids FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.payroll_employee_ids TO authenticated;
GRANT ALL ON public.payroll_employee_ids TO service_role;
CREATE POLICY fsd21_admin_read ON public.payroll_employee_ids FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.earnings_code_maps FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.earnings_code_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.earnings_code_maps FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.earnings_code_maps FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.earnings_code_maps TO authenticated;
GRANT ALL ON public.earnings_code_maps TO service_role;
CREATE POLICY fsd21_admin_read ON public.earnings_code_maps FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.cost_center_maps FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.cost_center_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_center_maps FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.cost_center_maps FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.cost_center_maps TO authenticated;
GRANT ALL ON public.cost_center_maps TO service_role;
CREATE POLICY fsd21_admin_read ON public.cost_center_maps FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.timekeeping_settings FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.timekeeping_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timekeeping_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.timekeeping_settings FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.timekeeping_settings TO authenticated;
GRANT ALL ON public.timekeeping_settings TO service_role;
CREATE POLICY fsd21_admin_read ON public.timekeeping_settings FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.demand_imports FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.demand_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demand_imports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.demand_imports FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.demand_imports TO authenticated;
GRANT ALL ON public.demand_imports TO service_role;
CREATE POLICY fsd21_admin_read ON public.demand_imports FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
CREATE TRIGGER validate_fsd21_row BEFORE INSERT OR UPDATE ON public.position_rates FOR EACH ROW EXECUTE FUNCTION workforce_private.validate_row_scope();
ALTER TABLE public.position_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.position_rates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.position_rates FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.position_rates TO authenticated;
GRANT ALL ON public.position_rates TO service_role;
CREATE POLICY fsd21_admin_read ON public.position_rates FOR SELECT TO authenticated USING((SELECT public.user_is_tenant_admin(tenant_id)));
ALTER TABLE public.worker_weekly_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_unavailable_dates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.worker_weekly_availability,public.worker_unavailable_dates FROM PUBLIC,anon;
GRANT ALL ON public.worker_weekly_availability,public.worker_unavailable_dates TO service_role;
NOTIFY pgrst,'reload schema';

-- fsd21_helpers_sql

SET lock_timeout='5s';
CREATE FUNCTION workforce_private.actor_role(p_tenant uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE u public.users%ROWTYPE; m public.user_roles%ROWTYPE; v_role text;
BEGIN
 IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')='true' THEN RETURN NULL; END IF;
 SELECT * INTO u FROM public.users WHERE id=auth.uid() AND is_active AND NOT must_change_password;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenants WHERE id=p_tenant AND is_active) THEN RETURN NULL; END IF;
 IF u.god_admin THEN RETURN 'god_admin'; END IF;
 SELECT * INTO m FROM public.user_roles WHERE tenant_id=p_tenant AND user_id=u.id;
 IF FOUND THEN
  IF NOT m.is_active OR m.access_expires_at<=now() THEN RETURN NULL; END IF;
  v_role:=m.role;
 ELSE
  IF u.tenant_id IS DISTINCT FROM p_tenant THEN RETURN NULL; END IF;
  v_role:=u.role;
 END IF;
 IF EXISTS(SELECT 1 FROM public.tenant_roles WHERE tenant_id=p_tenant AND tenant_roles.role_key=v_role AND is_admin) THEN RETURN 'admin'; END IF;
 SELECT sr.key INTO v_role FROM public.staff_roles sr WHERE sr.is_active AND (sr.key=v_role OR sr.storage_key=v_role OR v_role=ANY(sr.aliases)) ORDER BY sr.is_admin DESC LIMIT 1;
 RETURN coalesce(v_role,m.role,u.role);
END $$;
CREATE FUNCTION workforce_private.staff_allowed(p_tenant uuid,p_facility uuid DEFAULT NULL,p_write boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN
 IF r IN ('admin','god_admin') THEN RETURN true; END IF;
 IF r IS NULL OR r NOT IN ('manager','scheduler') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_role_permissions rp WHERE rp.tenant_id=p_tenant AND rp.role_key=r AND rp.resource_key='scheduling' AND rp.can_view AND (NOT p_write OR rp.can_edit)) THEN RETURN false; END IF;
 IF p_facility IS NULL THEN RETURN true; END IF;
 RETURN EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=p_facility AND
 (EXISTS(SELECT 1 FROM public.external_user_scopes s WHERE s.tenant_id=p_tenant AND s.user_id=auth.uid() AND s.scope_type='location' AND s.scope_value=f.id::text)
 OR EXISTS(SELECT 1 FROM public.facility_manager_facilities a WHERE a.tenant_id=p_tenant AND a.user_id=auth.uid() AND a.facility_id=f.id)));
END $$;
CREATE FUNCTION workforce_private.worker_allowed(p_tenant uuid,p_worker uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT workforce_private.actor_role(p_tenant) IS NOT NULL AND EXISTS(SELECT 1 FROM public.workers w JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
 WHERE w.tenant_id=p_tenant AND w.id=p_worker AND c.user_id=auth.uid() AND w.status='active' AND w.archived_at IS NULL);
$$;
CREATE FUNCTION workforce_private.client_allowed(p_tenant uuid,p_client uuid,p_facility uuid,p_capability text DEFAULT 'view') RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE perm public.client_portal_permissions%ROWTYPE; r text:=workforce_private.actor_role(p_tenant); owner_client boolean;
BEGIN
 IF r IS NULL OR r NOT IN ('client','client_portal','facility_manager') THEN RETURN false; END IF;
 SELECT EXISTS(SELECT 1 FROM public.clients c WHERE c.tenant_id=p_tenant AND c.id=p_client AND c.user_id=auth.uid() AND c.archived_at IS NULL) INTO owner_client;
 IF NOT owner_client AND NOT EXISTS(SELECT 1 FROM public.facility_manager_accounts a WHERE a.tenant_id=p_tenant AND a.client_id=p_client AND a.user_id=auth.uid()) THEN RETURN false; END IF;
 IF p_facility IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=p_facility AND f.client_id=p_client AND f.archived_at IS NULL) THEN RETURN false; END IF;
 IF NOT owner_client AND (p_facility IS NULL OR NOT EXISTS(SELECT 1 FROM public.facility_manager_facilities a WHERE a.tenant_id=p_tenant AND a.client_id=p_client AND a.user_id=auth.uid() AND a.facility_id=p_facility)) THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing') THEN RETURN false; END IF;
 IF p_capability='view' THEN RETURN true; END IF;
 SELECT * INTO perm FROM public.client_portal_permissions WHERE tenant_id=p_tenant AND client_id=p_client AND user_id=auth.uid();
 IF NOT FOUND OR perm.mode='view_only' THEN RETURN false; END IF;
 IF perm.mode='full' THEN RETURN true; END IF;
 RETURN CASE p_capability WHEN 'shifts' THEN perm.can_manage_shifts WHEN 'assignments' THEN perm.can_approve_assignments
 WHEN 'flags' THEN perm.can_flag_workers WHEN 'timesheets' THEN perm.can_approve_timesheets WHEN 'download' THEN perm.can_download ELSE false END;
END $$;
CREATE FUNCTION workforce_private.sheet_allowed(p_tenant uuid,p_sheet uuid,p_write boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT coalesce(workforce_private.staff_allowed(p_tenant,NULL,p_write),false) THEN RETURN false; END IF;
 IF workforce_private.actor_role(p_tenant) IN ('admin','god_admin') THEN RETURN EXISTS(SELECT 1 FROM public.timesheets WHERE tenant_id=p_tenant AND id=p_sheet); END IF;
 RETURN EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
 AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet AND (e.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,p_write)));
END $$;
CREATE FUNCTION workforce_private.period_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; t uuid; day_from date; day_to date;
BEGIN
 IF TG_OP='DELETE' THEN d:=to_jsonb(OLD); ELSE d:=to_jsonb(NEW); END IF;
 t:=(d->>'tenant_id')::uuid;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(t::text,210021));
 IF TG_TABLE_NAME='pay_periods' THEN
  IF EXISTS(SELECT 1 FROM public.pay_periods p WHERE p.tenant_id=t AND p.id IS DISTINCT FROM (d->>'id')::uuid AND daterange(p.period_start,p.period_end,'[]') && daterange((d->>'period_start')::date,(d->>'period_end')::date,'[]')) THEN
    RAISE EXCEPTION 'Pay periods cannot overlap' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='timesheets' THEN day_from:=(d->>'period_start')::date; day_to:=(d->>'period_end')::date;
 ELSE day_from:=coalesce((d->>'work_date')::date,(d->>'attendance_date')::date); day_to:=day_from; END IF;
 IF EXISTS(SELECT 1 FROM public.pay_periods p WHERE p.tenant_id=t AND p.status IN ('locked','exported') AND daterange(p.period_start,p.period_end,'[]') && daterange(day_from,day_to,'[]')) THEN
  RAISE EXCEPTION 'Pay period is locked' USING ERRCODE='P0001'; END IF;
 IF TG_OP='UPDATE' THEN
  d:=to_jsonb(OLD);
  day_from:=coalesce((d->>'work_date')::date,(d->>'attendance_date')::date,(d->>'period_start')::date); day_to:=coalesce((d->>'period_end')::date,day_from);
  IF EXISTS(SELECT 1 FROM public.pay_periods p WHERE p.tenant_id=t AND p.status IN ('locked','exported') AND daterange(p.period_start,p.period_end,'[]') && daterange(day_from,day_to,'[]')) THEN
   RAISE EXCEPTION 'Original pay period is locked' USING ERRCODE='P0001'; END IF;
 END IF;
 IF TG_TABLE_NAME='timesheets' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.locked_at IS NOT NULL AND NEW.locked_at IS NOT NULL AND ROW(NEW.regular_minutes,NEW.overtime_minutes,NEW.break_minutes,NEW.status) IS DISTINCT FROM ROW(OLD.regular_minutes,OLD.overtime_minutes,OLD.break_minutes,OLD.status) THEN
    RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001'; END IF;
  ELSIF TG_OP='DELETE' AND (d->>'locked_at') IS NOT NULL THEN RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001';
  END IF;
 END IF;
 IF TG_TABLE_NAME='employee_timesheet_entries' AND EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=t AND s.id=(d->>'timesheet_id')::uuid AND s.locked_at IS NOT NULL) THEN RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fsd21_period_overlap BEFORE INSERT OR UPDATE ON public.pay_periods FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();
CREATE TRIGGER aa_fsd21_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();
CREATE TRIGGER aa_fsd21_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.applicant_attendance_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();
CREATE TRIGGER aa_fsd21_period_guard BEFORE INSERT OR UPDATE OR DELETE ON public.timesheets FOR EACH ROW EXECUTE FUNCTION workforce_private.period_guard();

CREATE FUNCTION workforce_private.audit_time_entry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; old_d jsonb; t uuid; sheet uuid;
BEGIN
 IF TG_OP<>'INSERT' THEN old_d:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN d:=to_jsonb(NEW); ELSE d:=old_d; END IF;
 IF TG_OP='UPDATE' AND (d-'updated_at')=(old_d-'updated_at') THEN RETURN NULL; END IF;
 t:=(d->>'tenant_id')::uuid; sheet:=(d->>'timesheet_id')::uuid;
 INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,entry_id,actor_id,action,reason,before_data,after_data)
 VALUES(t,CASE WHEN EXISTS(SELECT 1 FROM public.timesheets WHERE tenant_id=t AND id=sheet) THEN sheet ELSE NULL END,CASE WHEN TG_OP='DELETE' THEN NULL ELSE (d->>'id')::uuid END,auth.uid(),lower(TG_OP),coalesce(nullif(current_setting('workforce.edit_reason',true),''),'System time synchronization'),old_d,CASE WHEN TG_OP='DELETE' THEN NULL ELSE d END);
 RETURN NULL;
END $$;
CREATE TRIGGER zz_fsd21_entry_audit AFTER INSERT OR UPDATE OR DELETE ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.audit_time_entry();
CREATE FUNCTION workforce_private.dnr_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid;
BEGIN
 IF NEW.worker_id IS NULL THEN RETURN NEW; END IF;
 SELECT client_id INTO c FROM public.facility WHERE tenant_id=NEW.tenant_id AND id=NEW.facility_id;
 IF EXISTS(SELECT 1 FROM public.do_not_return d WHERE d.tenant_id=NEW.tenant_id AND d.worker_id=NEW.worker_id AND d.client_id=c AND d.active AND (d.facility_id IS NULL OR d.facility_id=NEW.facility_id)) THEN
  RAISE EXCEPTION 'Worker is marked do-not-return for this client or facility' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fsd21_dnr_guard BEFORE INSERT OR UPDATE OF worker_id,facility_id ON public.employee_schedule_shifts FOR EACH ROW EXECUTE FUNCTION workforce_private.dnr_guard();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION workforce_private.actor_role(uuid),workforce_private.staff_allowed(uuid,uuid,boolean),workforce_private.worker_allowed(uuid,uuid),workforce_private.client_allowed(uuid,uuid,uuid,text),workforce_private.sheet_allowed(uuid,uuid,boolean) TO authenticated,service_role;
NOTIFY pgrst,'reload schema';

ALTER TABLE public.punch_edits ALTER COLUMN actor_id DROP NOT NULL;
CREATE FUNCTION workforce_private.audit_punch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid; emp uuid; d jsonb; before_d jsonb;
BEGIN
 before_d:=to_jsonb(OLD); t:=OLD.tenant_id;
 IF TG_OP='UPDATE' THEN
  d:=to_jsonb(NEW);
  IF ROW(OLD.clock_in_at,OLD.clock_out_at,OLD.break_seconds,OLD.status) IS NOT DISTINCT FROM ROW(NEW.clock_in_at,NEW.clock_out_at,NEW.break_seconds,NEW.status) THEN RETURN NULL; END IF;
 ELSE d:='{}'::jsonb; END IF;
 SELECT id INTO emp FROM public.workers WHERE tenant_id=t AND candidate_id=OLD.worker_id;
 IF emp IS NOT NULL THEN
 INSERT INTO public.punch_edits(tenant_id,attendance_id,worker_id,actor_id,reason,before_data,after_data)
 VALUES(t,OLD.id,emp,auth.uid(),coalesce(nullif(current_setting('workforce.edit_reason',true),''),'System clock event'),before_d,d);
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER zz_fsd21_punch_audit AFTER UPDATE OR DELETE ON public.applicant_attendance_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.audit_punch();
CREATE FUNCTION workforce_private.prevent_audit_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'Audit and export records are immutable' USING ERRCODE='42501'; END $$;
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.timesheet_edit_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.punch_edits FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.timesheet_approvals FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.export_rows FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE TRIGGER aa_fsd21_immutable BEFORE UPDATE OR DELETE ON public.export_batches FOR EACH ROW EXECUTE FUNCTION workforce_private.prevent_audit_mutation();
CREATE OR REPLACE FUNCTION workforce_private.validate_row_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW); pair record; ref_tenant uuid; f_client uuid;
BEGIN
 IF TG_OP='UPDATE' AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN RAISE EXCEPTION 'Tenant identity is immutable' USING ERRCODE='23514'; END IF;
 FOR pair IN SELECT * FROM (VALUES
 ('client_id','clients'),('facility_id','facility'),('department_id','departments'),('worker_id','workers'),
 ('shift_id','employee_schedule_shifts'),('timesheet_id','timesheets'),('entry_id','employee_timesheet_entries'),
 ('attendance_id','applicant_attendance_logs'),('pay_period_id','pay_periods'),('batch_id','export_batches')) x(k,t)
 LOOP
  IF d->>pair.k IS NOT NULL AND NOT
 (TG_TABLE_NAME='punch_edits' AND pair.k='attendance_id' AND d->'after_data'='{}'::jsonb) THEN
   EXECUTE format('SELECT tenant_id FROM public.%I WHERE id=$1 AND tenant_id=$2',pair.t) INTO ref_tenant USING (d->>pair.k)::uuid,NEW.tenant_id;
   IF ref_tenant IS DISTINCT FROM NEW.tenant_id THEN RAISE EXCEPTION 'Reference % does not belong to tenant',pair.k USING ERRCODE='23503'; END IF;
  END IF;
 END LOOP;
 IF d->>'facility_id' IS NOT NULL AND d->>'client_id' IS NOT NULL THEN
  SELECT client_id INTO f_client FROM public.facility WHERE tenant_id=NEW.tenant_id AND id=(d->>'facility_id')::uuid;
  IF f_client IS DISTINCT FROM (d->>'client_id')::uuid THEN RAISE EXCEPTION 'Facility does not belong to client' USING ERRCODE='23514'; END IF;
 END IF;
 IF d->>'shift_id' IS NOT NULL AND d->>'facility_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.employee_schedule_shifts s WHERE s.tenant_id=NEW.tenant_id AND s.id=(d->>'shift_id')::uuid AND s.facility_id=(d->>'facility_id')::uuid) THEN
  RAISE EXCEPTION 'Shift facility mismatch' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=now();
 RETURN NEW;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION workforce_private.actor_role(uuid),workforce_private.staff_allowed(uuid,uuid,boolean),workforce_private.worker_allowed(uuid,uuid),workforce_private.client_allowed(uuid,uuid,uuid,text),workforce_private.sheet_allowed(uuid,uuid,boolean) TO authenticated,service_role;

-- fsd21_timesheets_sql

CREATE FUNCTION workforce_private.require_actor(p_tenant uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN IF r IS NULL THEN RAISE EXCEPTION 'Active authenticated tenant membership required' USING ERRCODE='42501'; END IF; RETURN r; END $$;
CREATE FUNCTION workforce_private.reason(p_payload jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE r text:=btrim(p_payload->>'reason');
BEGIN IF r IS NULL OR length(r) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Reason is required (1-4000 characters)' USING ERRCODE='22023'; END IF; RETURN r; END $$;
CREATE FUNCTION workforce_private.client_sheet_allowed(p_tenant uuid,p_sheet uuid,p_cap text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
 AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e LEFT JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
 WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet AND (f.id IS NULL OR NOT workforce_private.client_allowed(p_tenant,f.client_id,f.id,p_cap)));
$$;
CREATE FUNCTION workforce_private.timesheets_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.timesheets%ROWTYPE;
 e public.employee_timesheet_entries%ROWTYPE; a public.applicant_attendance_logs%ROWTYPE;
 emp uuid; candidate uuid; owner_id uuid; entity uuid:=(p_payload->>'id')::uuid;
 why text; prev jsonb; from_day date; to_day date; ci timestamptz; co timestamptz; bs integer;
BEGIN
 IF p_action IN ('list','entries') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date-31); to_day:=coalesce((p_payload->>'end')::date,current_date+7);
  IF to_day<from_day OR to_day-from_day>366 THEN RAISE EXCEPTION 'Date range must be at most 366 days' USING ERRCODE='22023'; END IF;
  IF p_action='list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.timesheets t WHERE t.tenant_id=p_tenant AND t.period_start<=to_day AND t.period_end>=from_day
    AND (entity IS NULL OR t.id=entity)
    AND (workforce_private.sheet_allowed(p_tenant,t.id) OR workforce_private.client_sheet_allowed(p_tenant,t.id,'view') OR workforce_private.worker_allowed(p_tenant,t.worker_id))
    ORDER BY t.period_start DESC,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.employee_timesheet_entries t WHERE t.tenant_id=p_tenant AND t.work_date BETWEEN from_day AND to_day
    AND (entity IS NULL OR t.timesheet_id=entity)
    AND (workforce_private.staff_allowed(p_tenant,t.facility_id) AND (t.facility_id IS NOT NULL OR r IN ('admin','god_admin'))
     OR workforce_private.worker_allowed(p_tenant,t.worker_id)
     OR EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=t.facility_id AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,'view')))
    ORDER BY t.work_date,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF;
  RETURN result;
 END IF;
 IF p_action IN ('edit_history','punch_history') THEN
  IF p_action='edit_history' THEN
   IF NOT workforce_private.sheet_allowed(p_tenant,entity) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.timesheet_edit_logs WHERE tenant_id=p_tenant AND timesheet_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  ELSE
   SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity;
   IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.punch_edits WHERE tenant_id=p_tenant AND attendance_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  END IF;
  RETURN result;
 END IF;
 why:=workforce_private.reason(p_payload);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 PERFORM set_config('workforce.edit_reason',why,true);
 IF p_action='edit_entry' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Entry access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM e.updated_at THEN RAISE EXCEPTION 'Entry changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF e.attendance_managed THEN RAISE EXCEPTION 'Edit the source punch for attendance-managed entries' USING ERRCODE='22023'; END IF;
  IF NOT (p_payload ?| ARRAY['regular_minutes','overtime_minutes','break_minutes','clock_in','clock_out']) THEN RAISE EXCEPTION 'No editable fields supplied' USING ERRCODE='22023'; END IF;
  UPDATE public.employee_timesheet_entries SET
   regular_minutes=coalesce((p_payload->>'regular_minutes')::int,regular_minutes),
   overtime_minutes=coalesce((p_payload->>'overtime_minutes')::int,overtime_minutes),
   break_minutes=coalesce((p_payload->>'break_minutes')::int,break_minutes),
   clock_in=CASE WHEN p_payload?'clock_in' THEN (p_payload->>'clock_in')::time ELSE clock_in END,
   clock_out=CASE WHEN p_payload?'clock_out' THEN (p_payload->>'clock_out')::time ELSE clock_out END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO e;
  RETURN to_jsonb(e);
 ELSIF p_action='edit_punch' THEN
  SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM a.updated_at THEN RAISE EXCEPTION 'Punch changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF a.status<>'clocked_out' OR a.break_started_at IS NOT NULL THEN RAISE EXCEPTION 'Close active clock sessions before editing' USING ERRCODE='22023'; END IF;
  ci:=coalesce((p_payload->>'clock_in_at')::timestamptz,a.clock_in_at); co:=coalesce((p_payload->>'clock_out_at')::timestamptz,a.clock_out_at); bs:=coalesce((p_payload->>'break_seconds')::int,a.break_seconds,0);
  IF ci IS NULL OR co IS NULL OR co<=ci OR co-ci>interval '24 hours' OR bs<0 OR bs>extract(epoch FROM(co-ci)) THEN RAISE EXCEPTION 'Invalid punch interval or break' USING ERRCODE='22023'; END IF;
  IF (ci AT TIME ZONE 'America/New_York')::date<>a.attendance_date THEN RAISE EXCEPTION 'Punch edit cannot change attendance date' USING ERRCODE='22023'; END IF;
  UPDATE public.applicant_attendance_logs SET clock_in_at=ci,clock_out_at=co,break_seconds=bs,total_seconds=extract(epoch FROM(co-ci))::int-bs,
   break_intervals=CASE WHEN bs<>coalesce(a.break_seconds,0) THEN '[]'::jsonb ELSE break_intervals END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO a;
  RETURN to_jsonb(a);
 ELSIF p_action IN ('unlock','lock') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
  prev:=to_jsonb(s);
  IF p_action='lock' THEN
   IF s.status<>'approved' THEN RAISE EXCEPTION 'Approve timesheet before locking' USING ERRCODE='22023'; END IF;
   UPDATE public.timesheets SET locked_at=now(),locked_by=auth.uid(),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  ELSE
   UPDATE public.timesheets SET locked_at=NULL,locked_by=NULL,status='draft',submitted_by=NULL,submitted_at=NULL,reviewed_by=NULL,reviewed_at=NULL,review_notes=why,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  END IF;
  INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,actor_id,action,reason,before_data,after_data) VALUES(p_tenant,entity,auth.uid(),p_action,why,prev,to_jsonb(s));
  RETURN to_jsonb(s);
 ELSIF p_action IN ('approve','send_back') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.sheet_allowed(p_tenant,entity,true) OR workforce_private.client_sheet_allowed(p_tenant,entity,'timesheets')) THEN RAISE EXCEPTION 'Timesheet review denied' USING ERRCODE='42501'; END IF;
  IF workforce_private.worker_allowed(p_tenant,s.worker_id) OR s.submitted_by=auth.uid() THEN RAISE EXCEPTION 'Self-approval is forbidden' USING ERRCODE='42501'; END IF;
  IF s.status<>'submitted' OR s.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Timesheet must be submitted and unlocked before review' USING ERRCODE='22023'; END IF;
  prev:=to_jsonb(s);
  UPDATE public.timesheets SET status=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  INSERT INTO public.timesheet_approvals(tenant_id,timesheet_id,decision,decided_by,reason,snapshot)
   VALUES(p_tenant,entity,CASE WHEN p_action='approve' THEN 'approved' ELSE 'sent_back' END,auth.uid(),why,prev);
  RETURN to_jsonb(s);
 ELSE RAISE EXCEPTION 'Unknown timesheet action' USING ERRCODE='22023';
 END IF;
END $$;

CREATE FUNCTION public.workforce_timesheets(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.timesheets_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.timesheets_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';


-- fsd21_settings_sql

CREATE FUNCTION workforce_private.settings_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; c uuid:=(p_payload->>'client_id')::uuid; f uuid:=(p_payload->>'facility_id')::uuid; u uuid:=(p_payload->>'user_id')::uuid;
BEGIN
 IF r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Tenant administrator required for settings and mappings' USING ERRCODE='42501'; END IF;
 IF p_action='get' THEN
  SELECT jsonb_build_object('timekeeping',(SELECT to_jsonb(t) FROM public.timekeeping_settings t WHERE t.tenant_id=p_tenant),
  'employee_ids',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.payroll_employee_ids WHERE tenant_id=p_tenant ORDER BY provider,employee_id LIMIT 1000)t),
  'earning_codes',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.earnings_code_maps WHERE tenant_id=p_tenant ORDER BY provider,earning_type LIMIT 1000)t),
  'cost_centers',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.cost_center_maps WHERE tenant_id=p_tenant ORDER BY provider,facility_id LIMIT 1000)t)) INTO result; RETURN result;
 ELSIF p_action='timekeeping_save' THEN
  IF p_payload?'timezone' AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_payload->>'timezone') THEN RAISE EXCEPTION 'Invalid IANA time zone' USING ERRCODE='22023'; END IF;
  INSERT INTO public.timekeeping_settings(tenant_id) VALUES(p_tenant) ON CONFLICT(tenant_id) DO NOTHING;
  UPDATE public.timekeeping_settings SET
   weekly_overtime_minutes=coalesce((p_payload->>'weekly_overtime_minutes')::int,weekly_overtime_minutes),
   cancellation_window_hours=coalesce((p_payload->>'cancellation_window_hours')::numeric,cancellation_window_hours),
   cancellation_fee_amount=coalesce((p_payload->>'cancellation_fee_amount')::numeric,cancellation_fee_amount),
   max_shift_minutes=coalesce((p_payload->>'max_shift_minutes')::int,max_shift_minutes),
   allow_worker_callout=coalesce((p_payload->>'allow_worker_callout')::boolean,allow_worker_callout),
   require_client_timesheet_approval=coalesce((p_payload->>'require_client_timesheet_approval')::boolean,require_client_timesheet_approval),
   timezone=coalesce(p_payload->>'timezone',timezone),updated_by=auth.uid()
   WHERE tenant_id=p_tenant RETURNING to_jsonb(timekeeping_settings) INTO result;
 ELSIF p_action='employee_id_save' THEN
  INSERT INTO public.payroll_employee_ids(tenant_id,worker_id,provider,employee_id,updated_by)
  VALUES(p_tenant,(p_payload->>'worker_id')::uuid,btrim(p_payload->>'provider'),btrim(p_payload->>'employee_id'),auth.uid())
  ON CONFLICT(tenant_id,provider,worker_id) DO UPDATE SET employee_id=excluded.employee_id,updated_by=auth.uid()
  RETURNING to_jsonb(payroll_employee_ids) INTO result;
 ELSIF p_action='earning_code_save' THEN
  INSERT INTO public.earnings_code_maps(tenant_id,provider,earning_type,earning_code,updated_by)
  VALUES(p_tenant,btrim(p_payload->>'provider'),p_payload->>'earning_type',btrim(p_payload->>'earning_code'),auth.uid())
  ON CONFLICT(tenant_id,provider,earning_type) DO UPDATE SET earning_code=excluded.earning_code,updated_by=auth.uid()
  RETURNING to_jsonb(earnings_code_maps) INTO result;
 ELSIF p_action='cost_center_save' THEN
  INSERT INTO public.cost_center_maps(tenant_id,provider,facility_id,department_id,cost_center,updated_by)
  VALUES(p_tenant,btrim(p_payload->>'provider'),f,(p_payload->>'department_id')::uuid,btrim(p_payload->>'cost_center'),auth.uid())
  ON CONFLICT(tenant_id,provider,facility_id,department_id) DO UPDATE SET cost_center=excluded.cost_center,updated_by=auth.uid()
  RETURNING to_jsonb(cost_center_maps) INTO result;
 ELSIF p_action IN ('permissions_get','permissions_save') THEN
  IF c IS NULL OR NOT EXISTS(SELECT 1 FROM public.clients WHERE tenant_id=p_tenant AND id=c) THEN RAISE EXCEPTION 'Client not found in tenant' USING ERRCODE='22023'; END IF;
  IF p_action='permissions_get' THEN
   SELECT coalesce(jsonb_agg(t),'[]') INTO result FROM (SELECT * FROM public.client_portal_permissions WHERE tenant_id=p_tenant AND client_id=c ORDER BY user_id LIMIT 500)t;
  ELSE
   IF u IS NULL OR NOT (EXISTS(SELECT 1 FROM public.clients WHERE tenant_id=p_tenant AND id=c AND user_id=u) OR EXISTS(SELECT 1 FROM public.facility_manager_accounts WHERE tenant_id=p_tenant AND client_id=c AND user_id=u)) THEN RAISE EXCEPTION 'User is not a member of this client account' USING ERRCODE='22023'; END IF;
   INSERT INTO public.client_portal_permissions(tenant_id,client_id,user_id,mode,can_manage_shifts,can_approve_assignments,can_flag_workers,can_approve_timesheets,can_download,updated_by)
    VALUES(p_tenant,c,u,p_payload->>'mode',coalesce((p_payload->>'can_manage_shifts')::boolean,false),coalesce((p_payload->>'can_approve_assignments')::boolean,false),
    coalesce((p_payload->>'can_flag_workers')::boolean,false),coalesce((p_payload->>'can_approve_timesheets')::boolean,false),coalesce((p_payload->>'can_download')::boolean,false),auth.uid())
   ON CONFLICT(tenant_id,client_id,user_id) DO UPDATE SET mode=excluded.mode,can_manage_shifts=excluded.can_manage_shifts,can_approve_assignments=excluded.can_approve_assignments,
    can_flag_workers=excluded.can_flag_workers,can_approve_timesheets=excluded.can_approve_timesheets,can_download=excluded.can_download,updated_by=auth.uid()
   RETURNING to_jsonb(client_portal_permissions) INTO result;
  END IF;
 ELSIF p_action='rates_list' THEN
  SELECT coalesce(jsonb_agg(t),'[]') INTO result FROM (SELECT * FROM public.position_rates WHERE tenant_id=p_tenant ORDER BY effective_from DESC,id LIMIT 500)t;
 ELSIF p_action='rate_save' THEN
  IF p_payload?'id' THEN
   UPDATE public.position_rates SET position_title=p_payload->>'position_title',client_id=c,facility_id=f,pay_rate=(p_payload->>'pay_rate')::numeric,
    bill_rate=(p_payload->>'bill_rate')::numeric,effective_from=(p_payload->>'effective_from')::date,effective_to=(p_payload->>'effective_to')::date,updated_by=auth.uid()
    WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid RETURNING to_jsonb(position_rates) INTO result;
  ELSE
   INSERT INTO public.position_rates(tenant_id,position_title,client_id,facility_id,pay_rate,bill_rate,effective_from,effective_to,updated_by)
    VALUES(p_tenant,p_payload->>'position_title',c,f,(p_payload->>'pay_rate')::numeric,(p_payload->>'bill_rate')::numeric,(p_payload->>'effective_from')::date,(p_payload->>'effective_to')::date,auth.uid())
    RETURNING to_jsonb(position_rates) INTO result;
  END IF;
 ELSE RAISE EXCEPTION 'Unknown settings action' USING ERRCODE='22023';
 END IF;
 IF result IS NULL THEN RAISE EXCEPTION 'Record not found in tenant' USING ERRCODE='P0002'; END IF; RETURN result;
END $$;
CREATE FUNCTION public.workforce_settings(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.settings_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_settings(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_settings(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.settings_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.settings_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';


-- fsd21_schedule_sql

CREATE FUNCTION workforce_private.schedule_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.employee_schedule_shifts%ROWTYPE; a public.assignment_approvals%ROWTYPE;
 f public.facility%ROWTYPE; cfg public.timekeeping_settings%ROWTYPE; ident uuid:=(p_payload->>'id')::uuid;
 facility_uuid uuid:=(p_payload->>'facility_id')::uuid; c uuid; why text; prev jsonb; item jsonb; ids uuid[]:='{}'; count_rows integer;
 from_day date; to_day date; start_at timestamptz; cap text; approval_uuid uuid;
BEGIN
 IF p_action IN ('list','export') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date); to_day:=coalesce((p_payload->>'end')::date,from_day+6);
  IF to_day<from_day OR to_day-from_day>93 THEN RAISE EXCEPTION 'Schedule range must be at most 93 days' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.start_time,x.id),'[]') INTO result FROM (
   SELECT sh.id,sh.facility_id,fa.client_id,sh.department_id,sh.worker_id,sh.work_date,sh.start_time,sh.end_time,sh.title,
    sh.status,sh.is_published,sh.confirmed_at,sh.unpaid_break_minutes,sh.version,sh.updated_at,
    fa.name facility_name,w.first_name,w.last_name
    FROM public.employee_schedule_shifts sh LEFT JOIN public.facility fa ON fa.tenant_id=sh.tenant_id AND fa.id=sh.facility_id
    LEFT JOIN public.workers w ON w.tenant_id=sh.tenant_id AND w.id=sh.worker_id
    WHERE sh.tenant_id=p_tenant AND sh.cancelled_at IS NULL AND sh.work_date BETWEEN from_day AND to_day
    AND (facility_uuid IS NULL OR sh.facility_id=facility_uuid)
    AND ((workforce_private.staff_allowed(p_tenant,sh.facility_id) AND (sh.facility_id IS NOT NULL OR r IN ('admin','god_admin')))
    OR (sh.is_published AND workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,CASE WHEN p_action='export' THEN 'download' ELSE 'view' END))
    OR (sh.is_published AND workforce_private.worker_allowed(p_tenant,sh.worker_id)))
    ORDER BY sh.work_date,sh.start_time,sh.id LIMIT 1000 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 IF p_action IN ('create','update','cancel') THEN
  IF p_action='create' THEN
   SELECT * INTO f FROM public.facility WHERE tenant_id=p_tenant AND id=facility_uuid AND archived_at IS NULL;
  ELSE
   SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Shift not found' USING ERRCODE='P0002'; END IF;
   SELECT * INTO f FROM public.facility WHERE tenant_id=p_tenant AND id=s.facility_id AND archived_at IS NULL;
   IF (p_payload->>'expected_version')::int IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'Shift changed; refresh before editing' USING ERRCODE='40001'; END IF;
   IF s.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Shift is already cancelled' USING ERRCODE='22023'; END IF;
   IF facility_uuid IS NOT NULL AND facility_uuid IS DISTINCT FROM s.facility_id THEN RAISE EXCEPTION 'Shift facility cannot be changed through this API' USING ERRCODE='22023'; END IF;
  END IF;
  IF f.id IS NULL OR NOT (workforce_private.staff_allowed(p_tenant,f.id,true) OR workforce_private.client_allowed(p_tenant,f.client_id,f.id,'shifts')) THEN RAISE EXCEPTION 'Shift management denied' USING ERRCODE='42501'; END IF;
  SELECT * INTO cfg FROM public.timekeeping_settings WHERE tenant_id=p_tenant;
  IF p_action='cancel' THEN
   why:=workforce_private.reason(p_payload); prev:=to_jsonb(s);
   start_at:=(s.work_date+s.start_time) AT TIME ZONE s.timezone;
   IF start_at<=now() AND NOT workforce_private.staff_allowed(p_tenant,f.id,true) THEN RAISE EXCEPTION 'Clients cannot cancel shifts after they start' USING ERRCODE='22023'; END IF;
   UPDATE public.employee_schedule_shifts SET cancelled_at=now(),cancelled_by=auth.uid(),cancellation_reason=why,is_published=false,is_dirty=true,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
   IF start_at<=now()+make_interval(secs=>(coalesce(cfg.cancellation_window_hours,24)*3600)::double precision) THEN
    INSERT INTO public.cancellation_fees(tenant_id,shift_id,client_id,facility_id,amount,cancellation_window_hours,reason)
    VALUES(p_tenant,ident,f.client_id,f.id,coalesce(cfg.cancellation_fee_amount,0),coalesce(cfg.cancellation_window_hours,24),why)
    ON CONFLICT(tenant_id,shift_id) DO NOTHING;
   END IF;
   UPDATE public.assignment_approvals SET status='superseded',decided_at=now(),reason='Shift cancelled' WHERE tenant_id=p_tenant AND shift_id=ident AND status='pending';
  ELSE
   IF p_action='create' THEN
    IF (p_payload->>'work_date')::date<current_date THEN RAISE EXCEPTION 'Cannot create a shift in the past' USING ERRCODE='22023'; END IF;
    INSERT INTO public.employee_schedule_shifts(tenant_id,facility_id,department_id,work_date,start_time,end_time,title,unpaid_break_minutes,timezone,status,is_published,is_dirty)
    VALUES(p_tenant,f.id,(p_payload->>'department_id')::uuid,(p_payload->>'work_date')::date,(p_payload->>'start_time')::time,(p_payload->>'end_time')::time,
     btrim(p_payload->>'title'),coalesce((p_payload->>'unpaid_break_minutes')::int,0),coalesce(p_payload->>'timezone',cfg.timezone,'America/New_York'),'open',false,true)
    RETURNING * INTO s;
   ELSE
    IF (s.work_date+s.start_time) AT TIME ZONE s.timezone<=now() AND NOT workforce_private.staff_allowed(p_tenant,f.id,true) THEN RAISE EXCEPTION 'Clients cannot edit shifts after they start' USING ERRCODE='22023'; END IF;
    UPDATE public.employee_schedule_shifts SET work_date=coalesce((p_payload->>'work_date')::date,work_date),
    start_time=coalesce((p_payload->>'start_time')::time,start_time),end_time=coalesce((p_payload->>'end_time')::time,end_time),
    title=coalesce(btrim(p_payload->>'title'),title),unpaid_break_minutes=coalesce((p_payload->>'unpaid_break_minutes')::int,unpaid_break_minutes),
    is_published=false,is_dirty=true,confirmed_at=NULL,status=CASE WHEN worker_id IS NULL THEN 'open' ELSE 'unconfirmed' END,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
    UPDATE public.assignment_approvals SET status='superseded',reason='Shift changed',decided_at=now() WHERE tenant_id=p_tenant AND shift_id=ident AND status='pending';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=s.timezone) OR s.start_time=s.end_time OR s.title IS NULL OR length(btrim(s.title)) NOT BETWEEN 1 AND 120
    OR s.unpaid_break_minutes<0 OR s.unpaid_break_minutes>240 OR
    extract(epoch FROM ((s.end_time-s.start_time)+CASE WHEN s.end_time<s.start_time THEN interval '24 hours' ELSE interval '0 hours' END))/60>coalesce(cfg.max_shift_minutes,960) THEN
    RAISE EXCEPTION 'Invalid shift title, time zone, duration or break' USING ERRCODE='22023'; END IF;
  END IF;
  RETURN to_jsonb(s);
 ELSIF p_action='propose_assignment' THEN
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
  IF NOT FOUND OR s.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,s.facility_id,true) THEN RAISE EXCEPTION 'Assignment proposal denied' USING ERRCODE='42501'; END IF;
  IF s.worker_id IS NULL OR s.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Assign an eligible worker before requesting client approval' USING ERRCODE='22023'; END IF;
  SELECT client_id INTO c FROM public.facility WHERE tenant_id=p_tenant AND id=s.facility_id;
  IF NOT EXISTS(SELECT 1 FROM public.tenant_categories WHERE tenant_id=p_tenant AND lower(category)='staffing') THEN RAISE EXCEPTION 'Client approvals require Staffing edition' USING ERRCODE='22023'; END IF;
  INSERT INTO public.assignment_approvals(tenant_id,shift_id,worker_id,client_id,facility_id,proposed_by,shift_version)
   VALUES(p_tenant,s.id,s.worker_id,c,s.facility_id,auth.uid(),s.version)
   RETURNING to_jsonb(assignment_approvals) INTO result; RETURN result;
 ELSIF p_action='demand_import' THEN
  IF NOT workforce_private.staff_allowed(p_tenant,NULL,true) THEN RAISE EXCEPTION 'Demand import denied' USING ERRCODE='42501'; END IF;
  IF jsonb_typeof(p_payload->'rows') IS DISTINCT FROM 'array' OR length(btrim(coalesce(p_payload->>'idempotency_key',''))) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Rows and idempotency_key required' USING ERRCODE='22023'; END IF;
  count_rows:=jsonb_array_length(p_payload->'rows');
  IF count_rows NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Import must contain 1-500 rows' USING ERRCODE='22023'; END IF;
  SELECT to_jsonb(d) INTO result FROM public.demand_imports d WHERE d.tenant_id=p_tenant AND d.idempotency_key=p_payload->>'idempotency_key';
  IF result IS NOT NULL THEN
   IF result->'input_data' IS DISTINCT FROM p_payload->'rows' THEN RAISE EXCEPTION 'Idempotency key reused with different rows' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.employee_schedule_shifts sh WHERE sh.tenant_id=p_tenant AND sh.id=ANY(ARRAY(SELECT jsonb_array_elements_text(result->'shift_ids')::uuid)) AND NOT workforce_private.staff_allowed(p_tenant,sh.facility_id,true)) THEN RAISE EXCEPTION 'Imported facility scope denied' USING ERRCODE='42501'; END IF;
   RETURN result;
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_payload->'rows') LOOP
   result:=workforce_private.schedule_api(p_tenant,'create',item); ids:=array_append(ids,(result->>'id')::uuid);
  END LOOP;
  INSERT INTO public.demand_imports(tenant_id,idempotency_key,source_name,row_count,imported_by,shift_ids,input_data)
   VALUES(p_tenant,p_payload->>'idempotency_key',p_payload->>'source_name',count_rows,auth.uid(),ids,p_payload->'rows') RETURNING to_jsonb(demand_imports) INTO result;
  RETURN result;
 ELSE RAISE EXCEPTION 'Unknown scheduling action' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION public.workforce_scheduling(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.schedule_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_scheduling(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_scheduling(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.schedule_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.schedule_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';

-- fsd21_portals_sql

CREATE FUNCTION workforce_private.client_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; ident uuid:=(p_payload->>'id')::uuid;
 s public.employee_schedule_shifts%ROWTYPE; a public.assignment_approvals%ROWTYPE; f public.facility%ROWTYPE; why text;
BEGIN
 IF p_action='access' THEN
  SELECT coalesce(jsonb_agg(x),'[]') INTO result FROM (
   SELECT fa.id facility_id,fa.client_id,fa.name facility_name,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'shifts') can_manage_shifts,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'assignments') can_approve_assignments,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'flags') can_flag_workers,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'timesheets') can_approve_timesheets,
   workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'download') can_download
   FROM public.facility fa WHERE fa.tenant_id=p_tenant AND fa.archived_at IS NULL AND workforce_private.client_allowed(p_tenant,fa.client_id,fa.id,'view')
   ORDER BY fa.name,fa.id LIMIT 500)x; RETURN result;
 ELSIF p_action='approvals' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
   SELECT ap.* FROM public.assignment_approvals ap WHERE ap.tenant_id=p_tenant
    AND (workforce_private.staff_allowed(p_tenant,ap.facility_id) OR workforce_private.client_allowed(p_tenant,ap.client_id,ap.facility_id,'view'))
    ORDER BY ap.created_at DESC,ap.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x; RETURN result;
 ELSIF p_action IN ('flags','dnr','fees') THEN
  IF p_action='flags' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
    SELECT fl.* FROM public.client_shift_flags fl WHERE fl.tenant_id=p_tenant AND (workforce_private.staff_allowed(p_tenant,fl.facility_id) OR workforce_private.client_allowed(p_tenant,fl.client_id,fl.facility_id,'view'))
    ORDER BY fl.created_at DESC,fl.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSIF p_action='dnr' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
    SELECT fl.* FROM public.do_not_return fl WHERE fl.tenant_id=p_tenant
    AND (r IN ('admin','god_admin') OR fl.facility_id IS NOT NULL AND (workforce_private.staff_allowed(p_tenant,fl.facility_id) OR workforce_private.client_allowed(p_tenant,fl.client_id,fl.facility_id,'view')))
    ORDER BY fl.created_at DESC,fl.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM (
    SELECT fl.* FROM public.cancellation_fees fl WHERE fl.tenant_id=p_tenant
    AND (workforce_private.staff_allowed(p_tenant,fl.facility_id) OR workforce_private.client_allowed(p_tenant,fl.client_id,fl.facility_id,'view'))
    ORDER BY fl.created_at DESC,fl.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF; RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 why:=coalesce(nullif(btrim(p_payload->>'reason'),''),CASE WHEN p_action='approve_assignment' THEN 'Approved by client' END);
 IF why IS NULL OR length(why)>4000 THEN RAISE EXCEPTION 'Reason required (1-4000 characters)' USING ERRCODE='22023'; END IF;
 IF p_action IN ('approve_assignment','decline_assignment') THEN
  SELECT * INTO a FROM public.assignment_approvals WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR workforce_private.client_allowed(p_tenant,a.client_id,a.facility_id,'assignments')) THEN RAISE EXCEPTION 'Assignment approval denied' USING ERRCODE='42501'; END IF;
  IF a.status<>'pending' THEN RAISE EXCEPTION 'Assignment has already been reviewed' USING ERRCODE='22023'; END IF;
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=a.shift_id FOR UPDATE;
  IF s.id IS NULL OR s.cancelled_at IS NOT NULL OR s.version<>a.shift_version OR s.worker_id IS DISTINCT FROM a.worker_id THEN RAISE EXCEPTION 'Assignment changed; request a new approval' USING ERRCODE='40001'; END IF;
  IF p_action='decline_assignment' THEN
   UPDATE public.employee_schedule_shifts SET worker_id=NULL,status='open',confirmed_at=NULL,is_published=false,is_dirty=true,updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=s.id;
  END IF;
  UPDATE public.assignment_approvals SET status=CASE WHEN p_action='approve_assignment' THEN 'approved' ELSE 'declined' END,decided_by=auth.uid(),decided_at=now(),reason=why
   WHERE tenant_id=p_tenant AND id=ident RETURNING to_jsonb(assignment_approvals) INTO result;
 ELSIF p_action='flag' THEN
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=(p_payload->>'shift_id')::uuid;
  SELECT * INTO f FROM public.facility WHERE tenant_id=p_tenant AND id=s.facility_id;
  IF s.worker_id IS NULL OR f.id IS NULL OR NOT (workforce_private.staff_allowed(p_tenant,f.id,true) OR workforce_private.client_allowed(p_tenant,f.client_id,f.id,'flags')) THEN RAISE EXCEPTION 'Worker flag denied' USING ERRCODE='42501'; END IF;
  INSERT INTO public.client_shift_flags(tenant_id,shift_id,worker_id,client_id,facility_id,rating,reason,created_by)
   VALUES(p_tenant,s.id,s.worker_id,f.client_id,f.id,(p_payload->>'rating')::smallint,why,auth.uid())
   RETURNING to_jsonb(client_shift_flags) INTO result;
  IF coalesce((p_payload->>'do_not_return')::boolean,false) THEN
   INSERT INTO public.do_not_return(tenant_id,client_id,facility_id,worker_id,reason,created_by)
   VALUES(p_tenant,f.client_id,f.id,s.worker_id,why,auth.uid())
   ON CONFLICT(tenant_id,client_id,facility_id,worker_id) DO UPDATE SET reason=excluded.reason,active=true,created_by=auth.uid(),reviewed_by=NULL,reviewed_at=NULL;
  END IF;
 ELSIF p_action='review_flag' THEN
  UPDATE public.client_shift_flags SET status=p_payload->>'status',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why
   WHERE tenant_id=p_tenant AND id=ident AND workforce_private.staff_allowed(p_tenant,facility_id,true)
   AND status='pending' AND p_payload->>'status' IN ('reviewed','dismissed') RETURNING to_jsonb(client_shift_flags) INTO result;
 ELSIF p_action='review_fee' THEN
  UPDATE public.cancellation_fees SET status=p_payload->>'status',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why
   WHERE tenant_id=p_tenant AND id=ident AND workforce_private.staff_allowed(p_tenant,facility_id,true)
   AND status='pending' AND p_payload->>'status' IN ('approved','waived') RETURNING to_jsonb(cancellation_fees) INTO result;
 ELSIF p_action='review_dnr' THEN
  UPDATE public.do_not_return SET active=(p_payload->>'active')::boolean,reviewed_by=auth.uid(),reviewed_at=now(),reason=why
   WHERE tenant_id=p_tenant AND id=ident AND (r IN ('admin','god_admin') OR facility_id IS NOT NULL AND workforce_private.staff_allowed(p_tenant,facility_id,true))
   RETURNING to_jsonb(do_not_return) INTO result;
 ELSE RAISE EXCEPTION 'Unknown client action' USING ERRCODE='22023'; END IF;
 IF result IS NULL THEN RAISE EXCEPTION 'Record unavailable, already reviewed, or outside permitted scope' USING ERRCODE='42501'; END IF; RETURN result;
END $$;

CREATE FUNCTION workforce_private.worker_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; w uuid:=(p_payload->>'worker_id')::uuid; s public.employee_schedule_shifts%ROWTYPE;
 ident uuid:=(p_payload->>'id')::uuid; day_row jsonb; date_row jsonb; why text;
BEGIN
 IF p_action IN ('confirm','call_out') THEN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
  SELECT * INTO s FROM public.employee_schedule_shifts WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.worker_allowed(p_tenant,s.worker_id) THEN RAISE EXCEPTION 'Shift is not assigned to this worker' USING ERRCODE='42501'; END IF;
  IF NOT s.is_published OR s.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Only published active shifts support worker actions' USING ERRCODE='22023'; END IF;
  IF (p_payload->>'expected_version')::int IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'Shift changed; refresh before responding' USING ERRCODE='40001'; END IF;
  IF (s.work_date+s.end_time+CASE WHEN s.end_time<s.start_time THEN interval '1 day' ELSE interval '0 days' END) AT TIME ZONE s.timezone<=now() THEN RAISE EXCEPTION 'Shift has ended' USING ERRCODE='22023'; END IF;
  IF p_action='confirm' THEN
   IF s.status NOT IN ('unconfirmed','confirmed') THEN RAISE EXCEPTION 'Shift cannot be confirmed in its current state' USING ERRCODE='22023'; END IF;
   UPDATE public.employee_schedule_shifts SET status='confirmed',confirmed_at=coalesce(confirmed_at,now()),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
  ELSE
   why:=workforce_private.reason(p_payload);
   IF NOT coalesce((SELECT allow_worker_callout FROM public.timekeeping_settings WHERE tenant_id=p_tenant),true) THEN RAISE EXCEPTION 'Call-outs are disabled by tenant policy' USING ERRCODE='42501'; END IF;
   UPDATE public.employee_schedule_shifts SET callout_by=worker_id,callout_at=now(),callout_reason=why,worker_id=NULL,status='callout',confirmed_at=NULL,is_dirty=true,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=ident RETURNING * INTO s;
   UPDATE public.assignment_approvals SET status='superseded',reason='Worker called out',decided_at=now() WHERE tenant_id=p_tenant AND shift_id=s.id AND status='pending';
  END IF;
  RETURN to_jsonb(s)-'rate_per_hour'-'bill_rate_per_hour'-'notes'-'credential_override_reason';
 END IF;
 IF NOT workforce_private.worker_allowed(p_tenant,w) THEN RAISE EXCEPTION 'Worker ownership required' USING ERRCODE='42501'; END IF;
 IF p_action='availability_get' THEN
  SELECT jsonb_build_object('days',(SELECT coalesce(jsonb_agg(d ORDER BY d.weekday),'[]') FROM public.worker_weekly_availability d WHERE d.tenant_id=p_tenant AND d.worker_id=w),
  'unavailable_dates',(SELECT coalesce(jsonb_agg(d ORDER BY d.unavailable_date),'[]') FROM public.worker_unavailable_dates d WHERE d.tenant_id=p_tenant AND d.worker_id=w AND d.unavailable_date>=current_date)) INTO result;
  RETURN result;
 ELSIF p_action='availability_save' THEN
  IF jsonb_typeof(p_payload->'days') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'days')<>7 THEN RAISE EXCEPTION 'Provide seven unique weekdays 0-6' USING ERRCODE='22023'; END IF;
  IF (SELECT count(distinct (value->>'weekday')::int) FROM jsonb_array_elements(p_payload->'days'))<>7 THEN RAISE EXCEPTION 'Weekdays must be unique' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text||w::text,210022));
  DELETE FROM public.worker_weekly_availability WHERE tenant_id=p_tenant AND worker_id=w;
  FOR day_row IN SELECT value FROM jsonb_array_elements(p_payload->'days') LOOP
   INSERT INTO public.worker_weekly_availability(tenant_id,worker_id,weekday,morning,afternoon,evening,overnight)
   VALUES(p_tenant,w,(day_row->>'weekday')::smallint,coalesce((day_row->>'morning')::boolean,false),coalesce((day_row->>'afternoon')::boolean,false),
   coalesce((day_row->>'evening')::boolean,false),coalesce((day_row->>'overnight')::boolean,false));
  END LOOP;
  IF p_payload?'unavailable_dates' THEN
   IF jsonb_typeof(p_payload->'unavailable_dates') IS DISTINCT FROM 'array' OR jsonb_array_length(p_payload->'unavailable_dates')>366 THEN RAISE EXCEPTION 'Provide at most 366 unavailable dates' USING ERRCODE='22023'; END IF;
   DELETE FROM public.worker_unavailable_dates WHERE tenant_id=p_tenant AND worker_id=w AND unavailable_date>=current_date;
   FOR date_row IN SELECT value FROM jsonb_array_elements(p_payload->'unavailable_dates') LOOP
    IF (date_row#>>'{}')::date<current_date OR (date_row#>>'{}')::date>current_date+730 THEN RAISE EXCEPTION 'Unavailable date must be within next two years' USING ERRCODE='22023'; END IF;
    INSERT INTO public.worker_unavailable_dates(tenant_id,worker_id,unavailable_date) VALUES(p_tenant,w,(date_row#>>'{}')::date)
     ON CONFLICT(tenant_id,worker_id,unavailable_date) DO NOTHING;
   END LOOP;
  END IF;
  RETURN workforce_private.worker_api(p_tenant,'availability_get',jsonb_build_object('worker_id',w));
 ELSE RAISE EXCEPTION 'Unknown worker action' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.workforce_client(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.client_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_client(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_client(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.client_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.client_api(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.workforce_worker(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.worker_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_worker(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_worker(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.worker_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.worker_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';

-- fsd21_payroll_sql

CREATE UNIQUE INDEX export_batches_period_provider_idx ON public.export_batches(tenant_id,pay_period_id,provider);
CREATE FUNCTION workforce_private.payroll_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; p public.pay_periods%ROWTYPE;
 b public.export_batches%ROWTYPE; ident uuid:=(p_payload->>'id')::uuid; provider_name text:=btrim(p_payload->>'provider');
 why text; rows_data jsonb; row_data jsonb; batch_uuid uuid; n integer;
BEGIN
 IF NOT workforce_private.staff_allowed(p_tenant,NULL,p_action NOT IN ('periods','batches','download')) THEN RAISE EXCEPTION 'Payroll permission denied' USING ERRCODE='42501'; END IF;
 IF p_action='periods' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.period_start DESC),'[]') INTO result FROM
   (SELECT * FROM public.pay_periods WHERE tenant_id=p_tenant ORDER BY period_start DESC LIMIT 100)t; RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 IF p_action='period_create' THEN
  IF r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Administrator required to configure pay periods' USING ERRCODE='42501'; END IF;
  IF extract(isodow FROM (p_payload->>'period_start')::date)<>1 OR extract(isodow FROM (p_payload->>'period_end')::date)<>7 THEN RAISE EXCEPTION 'Pay periods must cover complete Monday-Sunday timesheet weeks' USING ERRCODE='22023'; END IF;
  INSERT INTO public.pay_periods(tenant_id,period_start,period_end) VALUES(p_tenant,(p_payload->>'period_start')::date,(p_payload->>'period_end')::date) RETURNING to_jsonb(pay_periods) INTO result; RETURN result;
 END IF;
 IF p_action='download' THEN
  SELECT * INTO b FROM public.export_batches WHERE tenant_id=p_tenant AND id=ident;
  IF NOT FOUND THEN RAISE EXCEPTION 'Export batch not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.export_rows er WHERE er.tenant_id=p_tenant AND er.batch_id=b.id AND (er.facility_id IS NULL AND r NOT IN ('admin','god_admin') OR NOT workforce_private.staff_allowed(p_tenant,er.facility_id))) THEN RAISE EXCEPTION 'Export contains locations outside permitted scope' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('batch',to_jsonb(b),'rows',(SELECT coalesce(jsonb_agg(x ORDER BY x.work_date,x.employee_id,x.earning_type),'[]') FROM
  (SELECT employee_id,earning_code,cost_center,work_date,minutes,round(minutes::numeric/60,4) hours,rate,worker_id,facility_id FROM public.export_rows WHERE tenant_id=p_tenant AND batch_id=b.id ORDER BY work_date,employee_id,earning_type LIMIT 20000)x)) INTO result; RETURN result;
 END IF;
 SELECT * INTO p FROM public.pay_periods WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pay period not found' USING ERRCODE='P0002'; END IF;
 IF r NOT IN ('admin','god_admin') AND (
 NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND work_date BETWEEN p.period_start AND p.period_end)
 OR EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end
 AND (e.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR NOT workforce_private.sheet_allowed(p_tenant,e.timesheet_id,true)))) THEN
  RAISE EXCEPTION 'Pay period contains locations outside permitted scope' USING ERRCODE='42501'; END IF;
 IF p_action='batches' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.generated_at DESC),'[]') INTO result FROM
   (SELECT * FROM public.export_batches WHERE tenant_id=p_tenant AND pay_period_id=p.id ORDER BY generated_at DESC LIMIT 100)t; RETURN result;
 ELSIF p_action IN ('period_lock','period_unlock') THEN
  why:=workforce_private.reason(p_payload);
  IF p.status='exported' OR EXISTS(SELECT 1 FROM public.export_batches WHERE tenant_id=p_tenant AND pay_period_id=p.id) THEN RAISE EXCEPTION 'Exported pay periods cannot be reopened or changed' USING ERRCODE='22023'; END IF;
  IF p_action='period_lock' THEN
   IF NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND work_date BETWEEN p.period_start AND p.period_end) THEN RAISE EXCEPTION 'Pay period contains no time entries' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.employee_timesheet_entries e LEFT JOIN public.timesheets s ON s.tenant_id=e.tenant_id AND s.id=e.timesheet_id
    WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end AND
    (s.id IS NULL OR s.status<>'approved' OR s.period_start<p.period_start OR s.period_end>p.period_end OR e.clock_in IS NOT NULL AND e.clock_out IS NULL)) THEN RAISE EXCEPTION 'Approve all complete timesheets before locking the pay period' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.time_exceptions te JOIN public.employee_timesheet_entries e ON e.tenant_id=te.tenant_id AND (e.id=te.entry_id OR te.entry_id IS NULL AND e.worker_id=te.worker_id)
    WHERE te.tenant_id=p_tenant AND te.status='open' AND e.work_date BETWEEN p.period_start AND p.period_end) THEN RAISE EXCEPTION 'Resolve time exceptions before period lock' USING ERRCODE='22023'; END IF;
  END IF;
  UPDATE public.pay_periods SET status=CASE WHEN p_action='period_lock' THEN 'locked' ELSE 'open' END,
   locked_by=CASE WHEN p_action='period_lock' THEN auth.uid() END,locked_at=CASE WHEN p_action='period_lock' THEN now() END,lock_reason=why
   WHERE tenant_id=p_tenant AND id=p.id RETURNING to_jsonb(pay_periods) INTO result; RETURN result;
 ELSIF p_action='generate' THEN
  IF provider_name IS NULL OR length(provider_name) NOT BETWEEN 1 AND 80 OR length(btrim(coalesce(p_payload->>'idempotency_key',''))) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Provider and idempotency_key required' USING ERRCODE='22023'; END IF;
  SELECT * INTO b FROM public.export_batches WHERE tenant_id=p_tenant AND idempotency_key=p_payload->>'idempotency_key';
  IF FOUND THEN
   IF b.pay_period_id<>p.id OR b.provider<>provider_name THEN RAISE EXCEPTION 'Idempotency key reused for another export' USING ERRCODE='22023'; END IF;
   RETURN to_jsonb(b);
  END IF;
  IF p.status<>'locked' THEN RAISE EXCEPTION 'Lock the pay period before export' USING ERRCODE='22023'; END IF;
  IF coalesce((SELECT require_client_timesheet_approval FROM public.timekeeping_settings WHERE tenant_id=p_tenant),false)
   AND EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=p_tenant AND s.period_start>=p.period_start AND s.period_end<=p.period_end
    AND EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=s.id)
    AND NOT EXISTS(SELECT 1 FROM public.timesheet_approvals a WHERE a.tenant_id=p_tenant AND a.timesheet_id=s.id AND a.decision='approved' AND a.client_id IS NOT NULL AND a.snapshot->>'submitted_at'=to_jsonb(s)->>'submitted_at')) THEN RAISE EXCEPTION 'Client timesheet approval required before payroll export' USING ERRCODE='22023'; END IF;
  SELECT jsonb_agg(to_jsonb(q)) INTO rows_data FROM (
   SELECT e.id entry_id,e.timesheet_id,e.worker_id,e.facility_id,e.department_id,e.work_date,
   ei.employee_id,ec.earning_code,k.earning_type,k.minutes,cc.cost_center,
   coalesce(pr.pay_rate,sr.rate,c.hourly_rate) rate
   FROM public.employee_timesheet_entries e JOIN public.timesheets ts ON ts.tenant_id=e.tenant_id AND ts.id=e.timesheet_id AND ts.status='approved'
   JOIN public.workers w ON w.tenant_id=e.tenant_id AND w.id=e.worker_id
   JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
   LEFT JOIN public.facility fa ON fa.tenant_id=e.tenant_id AND fa.id=e.facility_id
   CROSS JOIN LATERAL(VALUES('regular'::text,e.regular_minutes),('overtime'::text,e.overtime_minutes)) k(earning_type,minutes)
   LEFT JOIN public.payroll_employee_ids ei ON ei.tenant_id=p_tenant AND ei.worker_id=e.worker_id AND ei.provider=provider_name
   LEFT JOIN public.earnings_code_maps ec ON ec.tenant_id=p_tenant AND ec.earning_type=k.earning_type AND ec.provider=provider_name
   LEFT JOIN LATERAL(SELECT cm.cost_center FROM public.cost_center_maps cm WHERE cm.tenant_id=p_tenant AND cm.provider=provider_name AND cm.facility_id=e.facility_id AND (cm.department_id IS NULL OR cm.department_id=e.department_id) ORDER BY (cm.department_id IS NOT NULL) DESC LIMIT 1) cc ON true
   LEFT JOIN LATERAL(SELECT rp.pay_rate FROM public.position_rates rp WHERE rp.tenant_id=p_tenant AND lower(rp.position_title)=lower(w.job_role)
    AND (rp.facility_id IS NULL OR rp.facility_id=e.facility_id) AND (rp.client_id IS NULL OR rp.client_id=fa.client_id)
    AND e.work_date>=rp.effective_from AND (rp.effective_to IS NULL OR e.work_date<=rp.effective_to)
    ORDER BY (rp.facility_id IS NOT NULL) DESC,(rp.client_id IS NOT NULL) DESC,rp.effective_from DESC,rp.id LIMIT 1) pr ON true
   LEFT JOIN LATERAL(SELECT CASE WHEN count(distinct sh.rate_per_hour)=1 THEN min(sh.rate_per_hour) END rate FROM public.employee_schedule_shifts sh WHERE sh.tenant_id=p_tenant AND sh.worker_id=e.worker_id AND sh.work_date=e.work_date AND sh.facility_id=e.facility_id AND sh.cancelled_at IS NULL) sr ON true
   WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end AND k.minutes>0
   ORDER BY e.work_date,e.id,k.earning_type LIMIT 20001)q;
  n:=coalesce(jsonb_array_length(rows_data),0);
  IF n=0 OR n>20000 THEN RAISE EXCEPTION 'Export requires 1-20000 earning rows' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(rows_data)x WHERE x->>'employee_id' IS NULL OR x->>'earning_code' IS NULL OR x->>'cost_center' IS NULL OR x->>'rate' IS NULL) THEN
   RAISE EXCEPTION 'Missing employee ID, earnings code, cost center, or pay rate mapping' USING ERRCODE='22023'; END IF;
  INSERT INTO public.export_batches(tenant_id,pay_period_id,provider,idempotency_key,row_count,generated_by)
   VALUES(p_tenant,p.id,provider_name,p_payload->>'idempotency_key',n,auth.uid()) RETURNING * INTO b;
  FOR row_data IN SELECT value FROM jsonb_array_elements(rows_data) LOOP
   INSERT INTO public.export_rows(tenant_id,batch_id,entry_id,timesheet_id,worker_id,facility_id,department_id,employee_id,earning_code,earning_type,cost_center,work_date,minutes,rate)
   VALUES(p_tenant,b.id,(row_data->>'entry_id')::uuid,(row_data->>'timesheet_id')::uuid,(row_data->>'worker_id')::uuid,(row_data->>'facility_id')::uuid,(row_data->>'department_id')::uuid,
   row_data->>'employee_id',row_data->>'earning_code',row_data->>'earning_type',row_data->>'cost_center',(row_data->>'work_date')::date,(row_data->>'minutes')::int,(row_data->>'rate')::numeric);
  END LOOP;
  UPDATE public.pay_periods SET status='exported' WHERE tenant_id=p_tenant AND id=p.id;
  RETURN to_jsonb(b);
 ELSE RAISE EXCEPTION 'Unknown payroll action' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION public.workforce_payroll(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.payroll_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_payroll(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_payroll(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';


-- fsd21_communications_sql

CREATE FUNCTION workforce_private.announcement_visible(p_tenant uuid,p_audience text,p_client uuid,p_facility uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN
 IF r IS NULL THEN RETURN false; END IF;
 IF workforce_private.staff_allowed(p_tenant,p_facility) AND (p_facility IS NOT NULL OR r IN ('admin','god_admin')) THEN RETURN true; END IF;
 IF p_audience IN ('all','clients') THEN
  IF p_facility IS NOT NULL AND workforce_private.client_allowed(p_tenant,p_client,p_facility,'view') THEN RETURN true; END IF;
  IF p_facility IS NULL AND EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND (p_client IS NULL OR f.client_id=p_client) AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,'view')) THEN RETURN true; END IF;
 END IF;
 IF p_audience IN ('all','workers') AND EXISTS(SELECT 1 FROM public.workers w WHERE w.tenant_id=p_tenant AND workforce_private.worker_allowed(p_tenant,w.id)
 AND ((p_facility IS NULL AND p_client IS NULL) OR EXISTS(SELECT 1 FROM public.employee_schedule_shifts s JOIN public.facility f ON f.tenant_id=s.tenant_id AND f.id=s.facility_id
 WHERE s.tenant_id=p_tenant AND s.worker_id=w.id AND s.is_published AND s.cancelled_at IS NULL AND s.work_date BETWEEN current_date-30 AND current_date+90
 AND (p_facility IS NULL OR s.facility_id=p_facility) AND (p_client IS NULL OR f.client_id=p_client)))) THEN RETURN true; END IF;
 RETURN false;
END $$;
CREATE FUNCTION workforce_private.announcements_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; a public.announcements%ROWTYPE; f uuid:=(p_payload->>'facility_id')::uuid; c uuid:=(p_payload->>'client_id')::uuid;
BEGIN
 IF p_action='list' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.published_at DESC,t.id),'[]') INTO result FROM (
   SELECT * FROM public.announcements an WHERE an.tenant_id=p_tenant AND an.published_at<=now() AND (an.expires_at IS NULL OR an.expires_at>now())
    AND workforce_private.announcement_visible(p_tenant,an.audience,an.client_id,an.facility_id)
    ORDER BY an.published_at DESC,an.id LIMIT 100 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))t; RETURN result;
 ELSIF p_action='create' THEN
  IF NOT workforce_private.staff_allowed(p_tenant,f,true) OR f IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Announcement posting denied; managers must select a scoped facility' USING ERRCODE='42501'; END IF;
  IF f IS NOT NULL THEN SELECT client_id INTO c FROM public.facility WHERE tenant_id=p_tenant AND id=f; END IF;
  INSERT INTO public.announcements(tenant_id,title,body,audience,client_id,facility_id,published_at,expires_at,created_by)
  VALUES(p_tenant,p_payload->>'title',p_payload->>'body',coalesce(p_payload->>'audience','all'),c,f,coalesce((p_payload->>'published_at')::timestamptz,now()),(p_payload->>'expires_at')::timestamptz,auth.uid())
  RETURNING to_jsonb(announcements) INTO result; RETURN result;
 ELSIF p_action='expire' THEN
  SELECT * INTO a FROM public.announcements WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Announcement management denied' USING ERRCODE='42501'; END IF;
  UPDATE public.announcements SET expires_at=greatest(clock_timestamp(),published_at+interval '1 microsecond') WHERE tenant_id=p_tenant AND id=a.id RETURNING to_jsonb(announcements) INTO result; RETURN result;
 ELSE RAISE EXCEPTION 'Unknown announcement action' USING ERRCODE='22023'; END IF;
END $$;
CREATE FUNCTION workforce_private.notifications_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; n integer;
BEGIN
 IF p_action='list' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.sent_at DESC,t.id),'[]') INTO result FROM (
   SELECT id,type,title,body,is_read,sent_at,link FROM public.notifications WHERE tenant_id=p_tenant AND user_id=auth.uid() AND in_app_enabled
   ORDER BY sent_at DESC,id LIMIT 100 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))t;
 ELSIF p_action='mark_read' THEN
  UPDATE public.notifications SET is_read=true WHERE tenant_id=p_tenant AND user_id=auth.uid() AND id=(p_payload->>'id')::uuid
   RETURNING jsonb_build_object('id',id,'is_read',is_read,'link',link) INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'Notification not found' USING ERRCODE='P0002'; END IF;
 ELSIF p_action='mark_all_read' THEN
  UPDATE public.notifications SET is_read=true WHERE tenant_id=p_tenant AND user_id=auth.uid() AND NOT is_read;
  GET DIAGNOSTICS n=ROW_COUNT; result:=jsonb_build_object('updated',n);
 ELSE RAISE EXCEPTION 'Unknown notification action' USING ERRCODE='22023'; END IF;
 RETURN result;
END $$;
CREATE FUNCTION workforce_private.exceptions_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; e public.employee_timesheet_entries%ROWTYPE; te public.time_exceptions%ROWTYPE; why text;
BEGIN
 IF p_action='list' THEN
 SELECT coalesce(jsonb_agg(t ORDER BY t.created_at DESC,t.id),'[]') INTO result FROM (
  SELECT * FROM public.time_exceptions WHERE tenant_id=p_tenant AND workforce_private.staff_allowed(p_tenant,facility_id)
   AND (facility_id IS NOT NULL OR r IN ('admin','god_admin')) ORDER BY created_at DESC,id LIMIT 500)t; RETURN result;
 ELSIF p_action='create' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=(p_payload->>'entry_id')::uuid;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Exception entry denied' USING ERRCODE='42501'; END IF;
  INSERT INTO public.time_exceptions(tenant_id,worker_id,entry_id,facility_id,exception_type,details,created_by)
   VALUES(p_tenant,e.worker_id,e.id,e.facility_id,p_payload->>'exception_type',p_payload->>'details',auth.uid())
   RETURNING to_jsonb(time_exceptions) INTO result; RETURN result;
 ELSIF p_action='resolve' THEN
  why:=workforce_private.reason(p_payload);
  UPDATE public.time_exceptions SET status=p_payload->>'status',resolved_by=auth.uid(),resolved_at=now(),resolution_notes=why
   WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid AND status='open'
   AND p_payload->>'status' IN ('resolved','dismissed') AND workforce_private.staff_allowed(p_tenant,facility_id,true)
   AND (facility_id IS NOT NULL OR r IN ('admin','god_admin')) RETURNING to_jsonb(time_exceptions) INTO result;
  IF result IS NULL THEN RAISE EXCEPTION 'Exception unavailable or outside permitted scope' USING ERRCODE='42501'; END IF; RETURN result;
 ELSE RAISE EXCEPTION 'Unknown time exception action' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.workforce_announcements(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.announcements_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_announcements(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_announcements(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.announcements_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.announcements_api(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.workforce_notifications(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.notifications_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_notifications(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_notifications(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.notifications_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.notifications_api(uuid,text,jsonb) TO authenticated;

CREATE FUNCTION public.workforce_time_exceptions(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.exceptions_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_time_exceptions(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_time_exceptions(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.exceptions_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.exceptions_api(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.announcement_visible(uuid,text,uuid,uuid) FROM PUBLIC,anon;
NOTIFY pgrst,'reload schema';

-- fsd21_hardening_sql

CREATE UNIQUE INDEX IF NOT EXISTS export_batches_period_provider_idx ON public.export_batches(tenant_id,pay_period_id,provider);
CREATE OR REPLACE FUNCTION workforce_private.payroll_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; p public.pay_periods%ROWTYPE;
 b public.export_batches%ROWTYPE; ident uuid:=(p_payload->>'id')::uuid; provider_name text:=btrim(p_payload->>'provider');
 why text; rows_data jsonb; row_data jsonb; batch_uuid uuid; n integer;
BEGIN
 IF NOT workforce_private.staff_allowed(p_tenant,NULL,p_action NOT IN ('periods','batches','download')) THEN RAISE EXCEPTION 'Payroll permission denied' USING ERRCODE='42501'; END IF;
 IF p_action='periods' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.period_start DESC),'[]') INTO result FROM
   (SELECT * FROM public.pay_periods WHERE tenant_id=p_tenant ORDER BY period_start DESC LIMIT 100)t; RETURN result;
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 IF p_action='period_create' THEN
  IF r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Administrator required to configure pay periods' USING ERRCODE='42501'; END IF;
  IF extract(isodow FROM (p_payload->>'period_start')::date)<>1 OR extract(isodow FROM (p_payload->>'period_end')::date)<>7 THEN RAISE EXCEPTION 'Pay periods must cover complete Monday-Sunday timesheet weeks' USING ERRCODE='22023'; END IF;
  INSERT INTO public.pay_periods(tenant_id,period_start,period_end) VALUES(p_tenant,(p_payload->>'period_start')::date,(p_payload->>'period_end')::date) RETURNING to_jsonb(pay_periods) INTO result; RETURN result;
 END IF;
 IF p_action='download' THEN
  SELECT * INTO b FROM public.export_batches WHERE tenant_id=p_tenant AND id=ident;
  IF NOT FOUND THEN RAISE EXCEPTION 'Export batch not found' USING ERRCODE='P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.export_rows er WHERE er.tenant_id=p_tenant AND er.batch_id=b.id AND (er.facility_id IS NULL AND r NOT IN ('admin','god_admin') OR NOT workforce_private.staff_allowed(p_tenant,er.facility_id))) THEN RAISE EXCEPTION 'Export contains locations outside permitted scope' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('batch',to_jsonb(b),'rows',(SELECT coalesce(jsonb_agg(x ORDER BY x.work_date,x.employee_id,x.earning_type),'[]') FROM
  (SELECT employee_id,earning_code,earning_type,cost_center,work_date,minutes,round(minutes::numeric/60,4) hours,rate,worker_id,facility_id FROM public.export_rows WHERE tenant_id=p_tenant AND batch_id=b.id ORDER BY work_date,employee_id,earning_type LIMIT 20000)x)) INTO result; RETURN result;
 END IF;
 SELECT * INTO p FROM public.pay_periods WHERE tenant_id=p_tenant AND id=ident FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pay period not found' USING ERRCODE='P0002'; END IF;
 IF r NOT IN ('admin','god_admin') AND (
 NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND work_date BETWEEN p.period_start AND p.period_end)
 OR EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end
 AND (e.facility_id IS NULL OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR NOT workforce_private.sheet_allowed(p_tenant,e.timesheet_id,true)))) THEN
  RAISE EXCEPTION 'Pay period contains locations outside permitted scope' USING ERRCODE='42501'; END IF;
 IF p_action='batches' THEN
  SELECT coalesce(jsonb_agg(t ORDER BY t.generated_at DESC),'[]') INTO result FROM
   (SELECT * FROM public.export_batches WHERE tenant_id=p_tenant AND pay_period_id=p.id ORDER BY generated_at DESC LIMIT 100)t; RETURN result;
 ELSIF p_action IN ('period_lock','period_unlock') THEN
  why:=workforce_private.reason(p_payload);
  IF p.status='exported' OR EXISTS(SELECT 1 FROM public.export_batches WHERE tenant_id=p_tenant AND pay_period_id=p.id) THEN RAISE EXCEPTION 'Exported pay periods cannot be reopened or changed' USING ERRCODE='22023'; END IF;
  IF p_action='period_lock' THEN
   IF NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND work_date BETWEEN p.period_start AND p.period_end) THEN RAISE EXCEPTION 'Pay period contains no time entries' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.employee_timesheet_entries e LEFT JOIN public.timesheets s ON s.tenant_id=e.tenant_id AND s.id=e.timesheet_id
    WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end AND
    (s.id IS NULL OR s.status<>'approved' OR s.period_start<p.period_start OR s.period_end>p.period_end OR e.clock_in IS NOT NULL AND e.clock_out IS NULL)) THEN RAISE EXCEPTION 'Approve all complete timesheets before locking the pay period' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM public.time_exceptions te JOIN public.employee_timesheet_entries e ON e.tenant_id=te.tenant_id AND (e.id=te.entry_id OR te.entry_id IS NULL AND e.worker_id=te.worker_id)
    WHERE te.tenant_id=p_tenant AND te.status='open' AND e.work_date BETWEEN p.period_start AND p.period_end) THEN RAISE EXCEPTION 'Resolve time exceptions before period lock' USING ERRCODE='22023'; END IF;
  END IF;
  UPDATE public.pay_periods SET status=CASE WHEN p_action='period_lock' THEN 'locked' ELSE 'open' END,
   locked_by=CASE WHEN p_action='period_lock' THEN auth.uid() END,locked_at=CASE WHEN p_action='period_lock' THEN now() END,lock_reason=why
   WHERE tenant_id=p_tenant AND id=p.id RETURNING to_jsonb(pay_periods) INTO result; RETURN result;
 ELSIF p_action='generate' THEN
  IF provider_name IS NULL OR length(provider_name) NOT BETWEEN 1 AND 80 OR length(btrim(coalesce(p_payload->>'idempotency_key',''))) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Provider and idempotency_key required' USING ERRCODE='22023'; END IF;
  SELECT * INTO b FROM public.export_batches WHERE tenant_id=p_tenant AND idempotency_key=p_payload->>'idempotency_key';
  IF FOUND THEN
   IF b.pay_period_id<>p.id OR b.provider<>provider_name THEN RAISE EXCEPTION 'Idempotency key reused for another export' USING ERRCODE='22023'; END IF;
   RETURN to_jsonb(b);
  END IF;
  IF p.status<>'locked' THEN RAISE EXCEPTION 'Lock the pay period before export' USING ERRCODE='22023'; END IF;
  IF coalesce((SELECT require_client_timesheet_approval FROM public.timekeeping_settings WHERE tenant_id=p_tenant),false)
   AND EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=p_tenant AND s.period_start>=p.period_start AND s.period_end<=p.period_end
    AND EXISTS(SELECT 1 FROM public.employee_timesheet_entries e WHERE e.tenant_id=p_tenant AND e.timesheet_id=s.id)
    AND NOT EXISTS(SELECT 1 FROM public.timesheet_approvals a WHERE a.tenant_id=p_tenant AND a.timesheet_id=s.id AND a.decision='approved' AND a.client_id IS NOT NULL AND a.snapshot->>'submitted_at'=to_jsonb(s)->>'submitted_at')) THEN RAISE EXCEPTION 'Client timesheet approval required before payroll export' USING ERRCODE='22023'; END IF;
  SELECT jsonb_agg(to_jsonb(q)) INTO rows_data FROM (
   SELECT e.id entry_id,e.timesheet_id,e.worker_id,e.facility_id,e.department_id,e.work_date,
   ei.employee_id,ec.earning_code,k.earning_type,k.minutes,cc.cost_center,
   coalesce(pr.pay_rate,sr.rate,c.hourly_rate) rate
   FROM public.employee_timesheet_entries e JOIN public.timesheets ts ON ts.tenant_id=e.tenant_id AND ts.id=e.timesheet_id AND ts.status='approved'
   JOIN public.workers w ON w.tenant_id=e.tenant_id AND w.id=e.worker_id
   JOIN public.worker c ON c.tenant_id=w.tenant_id AND c.id=w.candidate_id
   LEFT JOIN public.facility fa ON fa.tenant_id=e.tenant_id AND fa.id=e.facility_id
   CROSS JOIN LATERAL(VALUES('regular'::text,e.regular_minutes),('overtime'::text,e.overtime_minutes)) k(earning_type,minutes)
   LEFT JOIN public.payroll_employee_ids ei ON ei.tenant_id=p_tenant AND ei.worker_id=e.worker_id AND ei.provider=provider_name
   LEFT JOIN public.earnings_code_maps ec ON ec.tenant_id=p_tenant AND ec.earning_type=k.earning_type AND ec.provider=provider_name
   LEFT JOIN LATERAL(SELECT cm.cost_center FROM public.cost_center_maps cm WHERE cm.tenant_id=p_tenant AND cm.provider=provider_name AND cm.facility_id=e.facility_id AND (cm.department_id IS NULL OR cm.department_id=e.department_id) ORDER BY (cm.department_id IS NOT NULL) DESC LIMIT 1) cc ON true
   LEFT JOIN LATERAL(SELECT rp.pay_rate FROM public.position_rates rp WHERE rp.tenant_id=p_tenant AND lower(rp.position_title)=lower(w.job_role)
    AND (rp.facility_id IS NULL OR rp.facility_id=e.facility_id) AND (rp.client_id IS NULL OR rp.client_id=fa.client_id)
    AND e.work_date>=rp.effective_from AND (rp.effective_to IS NULL OR e.work_date<=rp.effective_to)
    ORDER BY (rp.facility_id IS NOT NULL) DESC,(rp.client_id IS NOT NULL) DESC,rp.effective_from DESC,rp.id LIMIT 1) pr ON true
   LEFT JOIN LATERAL(SELECT CASE WHEN count(distinct sh.rate_per_hour)=1 THEN min(sh.rate_per_hour) END rate FROM public.employee_schedule_shifts sh WHERE sh.tenant_id=p_tenant AND sh.worker_id=e.worker_id AND sh.work_date=e.work_date AND sh.facility_id=e.facility_id AND sh.cancelled_at IS NULL) sr ON true
   WHERE e.tenant_id=p_tenant AND e.work_date BETWEEN p.period_start AND p.period_end AND k.minutes>0
   ORDER BY e.work_date,e.id,k.earning_type LIMIT 20001)q;
  n:=coalesce(jsonb_array_length(rows_data),0);
  IF n=0 OR n>20000 THEN RAISE EXCEPTION 'Export requires 1-20000 earning rows' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(rows_data)x WHERE x->>'employee_id' IS NULL OR x->>'earning_code' IS NULL OR x->>'cost_center' IS NULL OR x->>'rate' IS NULL) THEN
   RAISE EXCEPTION 'Missing employee ID, earnings code, cost center, or pay rate mapping' USING ERRCODE='22023'; END IF;
  INSERT INTO public.export_batches(tenant_id,pay_period_id,provider,idempotency_key,row_count,generated_by)
   VALUES(p_tenant,p.id,provider_name,p_payload->>'idempotency_key',n,auth.uid()) RETURNING * INTO b;
  FOR row_data IN SELECT value FROM jsonb_array_elements(rows_data) LOOP
   INSERT INTO public.export_rows(tenant_id,batch_id,entry_id,timesheet_id,worker_id,facility_id,department_id,employee_id,earning_code,earning_type,cost_center,work_date,minutes,rate)
   VALUES(p_tenant,b.id,(row_data->>'entry_id')::uuid,(row_data->>'timesheet_id')::uuid,(row_data->>'worker_id')::uuid,(row_data->>'facility_id')::uuid,(row_data->>'department_id')::uuid,
   row_data->>'employee_id',row_data->>'earning_code',row_data->>'earning_type',row_data->>'cost_center',(row_data->>'work_date')::date,(row_data->>'minutes')::int,(row_data->>'rate')::numeric);
  END LOOP;
  UPDATE public.pay_periods SET status='exported' WHERE tenant_id=p_tenant AND id=p.id;
  RETURN to_jsonb(b);
 ELSE RAISE EXCEPTION 'Unknown payroll action' USING ERRCODE='22023'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.workforce_payroll(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.payroll_api(p_tenant,p_action,p_payload); $$;
REVOKE ALL ON FUNCTION public.workforce_payroll(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_payroll(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';

CREATE OR REPLACE FUNCTION workforce_private.require_actor(p_tenant uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.actor_role(p_tenant);
BEGIN IF r IS NULL THEN RAISE EXCEPTION 'Active authenticated tenant membership required' USING ERRCODE='42501'; END IF; RETURN r; END $$;
CREATE OR REPLACE FUNCTION workforce_private.reason(p_payload jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE r text:=btrim(p_payload->>'reason');
BEGIN IF r IS NULL OR length(r) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Reason is required (1-4000 characters)' USING ERRCODE='22023'; END IF; RETURN r; END $$;
CREATE OR REPLACE FUNCTION workforce_private.client_sheet_allowed(p_tenant uuid,p_sheet uuid,p_cap text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND timesheet_id=p_sheet)
 AND NOT EXISTS(SELECT 1 FROM public.employee_timesheet_entries e LEFT JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id
 WHERE e.tenant_id=p_tenant AND e.timesheet_id=p_sheet AND (f.id IS NULL OR NOT workforce_private.client_allowed(p_tenant,f.client_id,f.id,p_cap)));
$$;
CREATE OR REPLACE FUNCTION workforce_private.timesheets_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.timesheets%ROWTYPE;
 e public.employee_timesheet_entries%ROWTYPE; a public.applicant_attendance_logs%ROWTYPE;
 emp uuid; candidate uuid; owner_id uuid; entity uuid:=(p_payload->>'id')::uuid;
 why text; prev jsonb; from_day date; to_day date; ci timestamptz; co timestamptz; bs integer;
BEGIN
 IF p_action IN ('list','entries') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date-31); to_day:=coalesce((p_payload->>'end')::date,current_date+7);
  IF to_day<from_day OR to_day-from_day>366 THEN RAISE EXCEPTION 'Date range must be at most 366 days' USING ERRCODE='22023'; END IF;
  IF p_action='list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.timesheets t WHERE t.tenant_id=p_tenant AND t.period_start<=to_day AND t.period_end>=from_day
    AND (entity IS NULL OR t.id=entity)
    AND (workforce_private.sheet_allowed(p_tenant,t.id) OR workforce_private.client_sheet_allowed(p_tenant,t.id,'view') OR workforce_private.worker_allowed(p_tenant,t.worker_id))
    ORDER BY t.period_start DESC,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.employee_timesheet_entries t WHERE t.tenant_id=p_tenant AND t.work_date BETWEEN from_day AND to_day
    AND (entity IS NULL OR t.timesheet_id=entity)
    AND (workforce_private.staff_allowed(p_tenant,t.facility_id) AND (t.facility_id IS NOT NULL OR r IN ('admin','god_admin'))
     OR workforce_private.worker_allowed(p_tenant,t.worker_id)
     OR EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=t.facility_id AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,'view')))
    ORDER BY t.work_date,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF;
  RETURN result;
 END IF;
 IF p_action IN ('edit_history','punch_history') THEN
  IF p_action='edit_history' THEN
   IF NOT workforce_private.sheet_allowed(p_tenant,entity) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.timesheet_edit_logs WHERE tenant_id=p_tenant AND timesheet_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  ELSE
   SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity;
   IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.punch_edits WHERE tenant_id=p_tenant AND attendance_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  END IF;
  RETURN result;
 END IF;
 why:=workforce_private.reason(p_payload);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 PERFORM set_config('workforce.edit_reason',why,true);
 IF p_action='edit_entry' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Entry access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM e.updated_at THEN RAISE EXCEPTION 'Entry changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF e.attendance_managed THEN RAISE EXCEPTION 'Edit the source punch for attendance-managed entries' USING ERRCODE='22023'; END IF;
  IF NOT (p_payload ?| ARRAY['regular_minutes','overtime_minutes','break_minutes','clock_in','clock_out']) THEN RAISE EXCEPTION 'No editable fields supplied' USING ERRCODE='22023'; END IF;
  UPDATE public.employee_timesheet_entries SET
   regular_minutes=coalesce((p_payload->>'regular_minutes')::int,regular_minutes),
   overtime_minutes=coalesce((p_payload->>'overtime_minutes')::int,overtime_minutes),
   break_minutes=coalesce((p_payload->>'break_minutes')::int,break_minutes),
   clock_in=CASE WHEN p_payload?'clock_in' THEN (p_payload->>'clock_in')::time ELSE clock_in END,
   clock_out=CASE WHEN p_payload?'clock_out' THEN (p_payload->>'clock_out')::time ELSE clock_out END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO e;
  RETURN to_jsonb(e);
 ELSIF p_action='edit_punch' THEN
  SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM a.updated_at THEN RAISE EXCEPTION 'Punch changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF a.status<>'clocked_out' OR a.break_started_at IS NOT NULL THEN RAISE EXCEPTION 'Close active clock sessions before editing' USING ERRCODE='22023'; END IF;
  ci:=coalesce((p_payload->>'clock_in_at')::timestamptz,a.clock_in_at); co:=coalesce((p_payload->>'clock_out_at')::timestamptz,a.clock_out_at); bs:=coalesce((p_payload->>'break_seconds')::int,a.break_seconds,0);
  IF ci IS NULL OR co IS NULL OR co<=ci OR co-ci>interval '24 hours' OR bs<0 OR bs>extract(epoch FROM(co-ci)) THEN RAISE EXCEPTION 'Invalid punch interval or break' USING ERRCODE='22023'; END IF;
  IF (ci AT TIME ZONE 'America/New_York')::date<>a.attendance_date THEN RAISE EXCEPTION 'Punch edit cannot change attendance date' USING ERRCODE='22023'; END IF;
  UPDATE public.applicant_attendance_logs SET clock_in_at=ci,clock_out_at=co,break_seconds=bs,total_seconds=extract(epoch FROM(co-ci))::int-bs,
   break_intervals=CASE WHEN bs<>coalesce(a.break_seconds,0) THEN '[]'::jsonb ELSE break_intervals END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO a;
  RETURN to_jsonb(a);
 ELSIF p_action IN ('unlock','lock') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
  prev:=to_jsonb(s);
  IF p_action='lock' THEN
   IF s.status<>'approved' THEN RAISE EXCEPTION 'Approve timesheet before locking' USING ERRCODE='22023'; END IF;
   UPDATE public.timesheets SET locked_at=now(),locked_by=auth.uid(),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  ELSE
   UPDATE public.timesheets SET locked_at=NULL,locked_by=NULL,status='draft',submitted_by=NULL,submitted_at=NULL,reviewed_by=NULL,reviewed_at=NULL,review_notes=why,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  END IF;
  INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,actor_id,action,reason,before_data,after_data) VALUES(p_tenant,entity,auth.uid(),p_action,why,prev,to_jsonb(s));
  RETURN to_jsonb(s);
 ELSIF p_action IN ('approve','send_back') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.sheet_allowed(p_tenant,entity,true) OR workforce_private.client_sheet_allowed(p_tenant,entity,'timesheets')) THEN RAISE EXCEPTION 'Timesheet review denied' USING ERRCODE='42501'; END IF;
  IF workforce_private.worker_allowed(p_tenant,s.worker_id) OR s.submitted_by=auth.uid() THEN RAISE EXCEPTION 'Self-approval is forbidden' USING ERRCODE='42501'; END IF;
  IF s.status<>'submitted' OR s.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Timesheet must be submitted and unlocked before review' USING ERRCODE='22023'; END IF;
  prev:=to_jsonb(s);
  UPDATE public.timesheets SET status=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  INSERT INTO public.timesheet_approvals(tenant_id,timesheet_id,client_id,decision,decided_by,reason,snapshot)
   VALUES(p_tenant,entity,CASE WHEN NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN (SELECT f.client_id FROM public.employee_timesheet_entries e JOIN public.facility f ON f.tenant_id=e.tenant_id AND f.id=e.facility_id WHERE e.tenant_id=p_tenant AND e.timesheet_id=entity ORDER BY e.id LIMIT 1) END,CASE WHEN p_action='approve' THEN 'approved' ELSE 'sent_back' END,auth.uid(),why,prev);
  RETURN to_jsonb(s);
 ELSE RAISE EXCEPTION 'Unknown timesheet action' USING ERRCODE='22023';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.workforce_timesheets(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT workforce_private.timesheets_api(p_tenant,p_action,p_payload);
$$;
REVOKE ALL ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) TO authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA workforce_private FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.timesheets_api(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';

CREATE FUNCTION workforce_private.shift_version_and_validation() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE duration_min numeric;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN RAISE EXCEPTION 'Shift tenant is immutable' USING ERRCODE='23514'; END IF;
  NEW.version:=OLD.version+1;
 END IF;
 IF NEW.cancelled_at IS NOT NULL AND NEW.is_published THEN RAISE EXCEPTION 'Cancelled shifts cannot be published' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS NULL THEN RAISE EXCEPTION 'Cancelled shifts cannot be reopened implicitly' USING ERRCODE='23514'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=NEW.timezone) THEN RAISE EXCEPTION 'Invalid shift time zone' USING ERRCODE='23514'; END IF;
 duration_min:=extract(epoch FROM ((NEW.end_time-NEW.start_time)+CASE WHEN NEW.end_time<NEW.start_time THEN interval '24 hours' ELSE interval '0 hours' END))/60;
 IF duration_min<=0 OR NEW.unpaid_break_minutes<0 OR NEW.unpaid_break_minutes>=duration_min THEN RAISE EXCEPTION 'Invalid shift interval or unpaid break' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER zz_fsd21_shift_version BEFORE INSERT OR UPDATE ON public.employee_schedule_shifts FOR EACH ROW EXECUTE FUNCTION workforce_private.shift_version_and_validation();
CREATE FUNCTION workforce_private.entry_minutes_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.regular_minutes+NEW.overtime_minutes+NEW.break_minutes>1440 THEN RAISE EXCEPTION 'Daily minutes exceed 24 hours' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER zz_fsd21_entry_minutes BEFORE INSERT OR UPDATE ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.entry_minutes_guard();
DROP POLICY fsd21_admin_read ON public.client_portal_permissions; CREATE POLICY fsd21_admin_read ON public.client_portal_permissions FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.assignment_approvals; CREATE POLICY fsd21_admin_read ON public.assignment_approvals FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.client_shift_flags; CREATE POLICY fsd21_admin_read ON public.client_shift_flags FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.timesheet_edit_logs; CREATE POLICY fsd21_admin_read ON public.timesheet_edit_logs FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.announcements; CREATE POLICY fsd21_admin_read ON public.announcements FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.cancellation_fees; CREATE POLICY fsd21_admin_read ON public.cancellation_fees FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.do_not_return; CREATE POLICY fsd21_admin_read ON public.do_not_return FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.punch_edits; CREATE POLICY fsd21_admin_read ON public.punch_edits FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.time_exceptions; CREATE POLICY fsd21_admin_read ON public.time_exceptions FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.timesheet_approvals; CREATE POLICY fsd21_admin_read ON public.timesheet_approvals FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.pay_periods; CREATE POLICY fsd21_admin_read ON public.pay_periods FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.export_batches; CREATE POLICY fsd21_admin_read ON public.export_batches FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.export_rows; CREATE POLICY fsd21_admin_read ON public.export_rows FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.payroll_employee_ids; CREATE POLICY fsd21_admin_read ON public.payroll_employee_ids FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.earnings_code_maps; CREATE POLICY fsd21_admin_read ON public.earnings_code_maps FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.cost_center_maps; CREATE POLICY fsd21_admin_read ON public.cost_center_maps FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.timekeeping_settings; CREATE POLICY fsd21_admin_read ON public.timekeeping_settings FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.demand_imports; CREATE POLICY fsd21_admin_read ON public.demand_imports FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
DROP POLICY fsd21_admin_read ON public.position_rates; CREATE POLICY fsd21_admin_read ON public.position_rates FOR SELECT TO authenticated USING((SELECT workforce_private.actor_role(tenant_id)) IN ('admin','god_admin'));
REVOKE ALL ON FUNCTION workforce_private.shift_version_and_validation(),workforce_private.entry_minutes_guard() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';

-- fsd21_timefix_sql
CREATE OR REPLACE FUNCTION workforce_private.timesheets_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.timesheets%ROWTYPE;
 e public.employee_timesheet_entries%ROWTYPE; a public.applicant_attendance_logs%ROWTYPE;
 emp uuid; candidate uuid; owner_id uuid; entity uuid:=(p_payload->>'id')::uuid;
 why text; prev jsonb; from_day date; to_day date; ci timestamptz; co timestamptz; bs integer;
BEGIN
 IF p_action IN ('list','entries') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date-31); to_day:=coalesce((p_payload->>'end')::date,current_date+7);
  IF to_day<from_day OR to_day-from_day>366 THEN RAISE EXCEPTION 'Date range must be at most 366 days' USING ERRCODE='22023'; END IF;
  IF p_action='list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.timesheets t WHERE t.tenant_id=p_tenant AND t.period_start<=to_day AND t.period_end>=from_day
    AND (entity IS NULL OR t.id=entity)
    AND (workforce_private.sheet_allowed(p_tenant,t.id) OR workforce_private.client_sheet_allowed(p_tenant,t.id,'view') OR workforce_private.worker_allowed(p_tenant,t.worker_id))
    ORDER BY t.period_start DESC,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.employee_timesheet_entries t WHERE t.tenant_id=p_tenant AND t.work_date BETWEEN from_day AND to_day
    AND (entity IS NULL OR t.timesheet_id=entity)
    AND (workforce_private.staff_allowed(p_tenant,t.facility_id) AND (t.facility_id IS NOT NULL OR r IN ('admin','god_admin'))
     OR workforce_private.worker_allowed(p_tenant,t.worker_id)
     OR EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=t.facility_id AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,'view')))
    ORDER BY t.work_date,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF;
  RETURN result;
 END IF;
 IF p_action IN ('edit_history','punch_history') THEN
  IF p_action='edit_history' THEN
   IF NOT workforce_private.sheet_allowed(p_tenant,entity) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.timesheet_edit_logs WHERE tenant_id=p_tenant AND timesheet_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  ELSE
   SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity;
   IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.punch_edits WHERE tenant_id=p_tenant AND attendance_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  END IF;
  RETURN result;
 END IF;
 why:=workforce_private.reason(p_payload);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 PERFORM set_config('workforce.edit_reason',why,true);
 IF p_action='edit_entry' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Entry access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM e.updated_at THEN RAISE EXCEPTION 'Entry changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF e.attendance_managed THEN RAISE EXCEPTION 'Edit the source punch for attendance-managed entries' USING ERRCODE='22023'; END IF;
  IF NOT (p_payload ?| ARRAY['regular_minutes','overtime_minutes','break_minutes','clock_in','clock_out']) THEN RAISE EXCEPTION 'No editable fields supplied' USING ERRCODE='22023'; END IF;
  UPDATE public.employee_timesheet_entries SET
   regular_minutes=coalesce((p_payload->>'regular_minutes')::int,regular_minutes),
   overtime_minutes=coalesce((p_payload->>'overtime_minutes')::int,overtime_minutes),
   break_minutes=coalesce((p_payload->>'break_minutes')::int,break_minutes),
   clock_in=CASE WHEN p_payload?'clock_in' THEN (p_payload->>'clock_in')::time ELSE clock_in END,
   clock_out=CASE WHEN p_payload?'clock_out' THEN (p_payload->>'clock_out')::time ELSE clock_out END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO e;
  RETURN to_jsonb(e);
 ELSIF p_action='edit_punch' THEN
  SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM a.updated_at THEN RAISE EXCEPTION 'Punch changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF a.status<>'clocked_out' OR a.break_started_at IS NOT NULL THEN RAISE EXCEPTION 'Close active clock sessions before editing' USING ERRCODE='22023'; END IF;
  ci:=coalesce((p_payload->>'clock_in_at')::timestamptz,a.clock_in_at); co:=coalesce((p_payload->>'clock_out_at')::timestamptz,a.clock_out_at); bs:=coalesce((p_payload->>'break_seconds')::int,a.break_seconds,0);
  IF ci IS NULL OR co IS NULL OR co<=ci OR co-ci>interval '24 hours' OR bs<0 OR bs>extract(epoch FROM(co-ci)) THEN RAISE EXCEPTION 'Invalid punch interval or break' USING ERRCODE='22023'; END IF;
  IF (ci AT TIME ZONE 'America/New_York')::date<>a.attendance_date THEN RAISE EXCEPTION 'Punch edit cannot change attendance date' USING ERRCODE='22023'; END IF;
  UPDATE public.applicant_attendance_logs SET clock_in_at=ci,clock_out_at=co,break_seconds=bs,total_seconds=extract(epoch FROM(co-ci))::int-bs,
   break_intervals=CASE WHEN bs<>coalesce(a.break_seconds,0) THEN '[]'::jsonb ELSE break_intervals END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO a;
  RETURN to_jsonb(a);
 ELSIF p_action IN ('unlock','lock') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
  prev:=to_jsonb(s);
  IF p_action='lock' THEN
   IF s.status<>'approved' THEN RAISE EXCEPTION 'Approve timesheet before locking' USING ERRCODE='22023'; END IF;
   UPDATE public.timesheets SET locked_at=now(),locked_by=auth.uid(),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  ELSE
   UPDATE public.timesheets SET locked_at=NULL,locked_by=NULL,status='draft',submitted_by=NULL,submitted_at=NULL,reviewed_by=NULL,reviewed_at=NULL,review_notes=why,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  END IF;
  INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,actor_id,action,reason,before_data,after_data) VALUES(p_tenant,entity,auth.uid(),p_action,why,prev,to_jsonb(s));
  RETURN to_jsonb(s);
 ELSIF p_action IN ('approve','send_back') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.sheet_allowed(p_tenant,entity,true) OR workforce_private.client_sheet_allowed(p_tenant,entity,'timesheets')) THEN RAISE EXCEPTION 'Timesheet review denied' USING ERRCODE='42501'; END IF;
  IF workforce_private.worker_allowed(p_tenant,s.worker_id) OR s.submitted_by=auth.uid() THEN RAISE EXCEPTION 'Self-approval is forbidden' USING ERRCODE='42501'; END IF;
  IF s.status<>'submitted' OR s.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Timesheet must be submitted and unlocked before review' USING ERRCODE='22023'; END IF;
  prev:=to_jsonb(s);
  UPDATE public.timesheets SET status=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  INSERT INTO public.timesheet_approvals(tenant_id,timesheet_id,client_id,decision,decided_by,reason,snapshot)
   VALUES(p_tenant,entity,CASE WHEN NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN (SELECT fa.client_id FROM public.employee_timesheet_entries er JOIN public.facility fa ON fa.tenant_id=er.tenant_id AND fa.id=er.facility_id WHERE er.tenant_id=p_tenant AND er.timesheet_id=entity ORDER BY er.id LIMIT 1) END,CASE WHEN p_action='approve' THEN 'approved' ELSE 'sent_back' END,auth.uid(),why,prev);
  RETURN to_jsonb(s);
 ELSE RAISE EXCEPTION 'Unknown timesheet action' USING ERRCODE='22023';
 END IF;
END $$;



-- fsd21_dispatch_sql
CREATE OR REPLACE FUNCTION workforce_private.timesheets_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; s public.timesheets%ROWTYPE;
 e public.employee_timesheet_entries%ROWTYPE; a public.applicant_attendance_logs%ROWTYPE;
 emp uuid; candidate uuid; owner_id uuid; entity uuid:=(p_payload->>'id')::uuid;
 why text; prev jsonb; from_day date; to_day date; ci timestamptz; co timestamptz; bs integer;
BEGIN
 IF p_action IN ('list','entries','export') THEN
  from_day:=coalesce((p_payload->>'start')::date,current_date-31); to_day:=coalesce((p_payload->>'end')::date,current_date+7);
  IF to_day<from_day OR to_day-from_day>366 THEN RAISE EXCEPTION 'Date range must be at most 366 days' USING ERRCODE='22023'; END IF;
  IF p_action='list' THEN
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.period_start DESC,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.timesheets t WHERE t.tenant_id=p_tenant AND t.period_start<=to_day AND t.period_end>=from_day
    AND (entity IS NULL OR t.id=entity)
    AND (workforce_private.sheet_allowed(p_tenant,t.id) OR workforce_private.client_sheet_allowed(p_tenant,t.id,'view') OR workforce_private.worker_allowed(p_tenant,t.worker_id))
    ORDER BY t.period_start DESC,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  ELSE
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.work_date,x.id),'[]') INTO result FROM (
    SELECT t.* FROM public.employee_timesheet_entries t WHERE t.tenant_id=p_tenant AND t.work_date BETWEEN from_day AND to_day
    AND (entity IS NULL OR t.timesheet_id=entity)
    AND (workforce_private.staff_allowed(p_tenant,t.facility_id) AND (t.facility_id IS NOT NULL OR r IN ('admin','god_admin'))
     OR workforce_private.worker_allowed(p_tenant,t.worker_id)
     OR EXISTS(SELECT 1 FROM public.facility f WHERE f.tenant_id=p_tenant AND f.id=t.facility_id AND workforce_private.client_allowed(p_tenant,f.client_id,f.id,CASE WHEN p_action='export' THEN 'download' ELSE 'view' END)))
    ORDER BY t.work_date,t.id LIMIT 500 OFFSET least(greatest(coalesce((p_payload->>'offset')::int,0),0),100000))x;
  END IF;
  RETURN result;
 END IF;
 IF p_action IN ('edit_history','punch_history') THEN
  IF p_action='edit_history' THEN
   IF NOT workforce_private.sheet_allowed(p_tenant,entity) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.timesheet_edit_logs WHERE tenant_id=p_tenant AND timesheet_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  ELSE
   SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity;
   IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC,x.id),'[]') INTO result FROM
    (SELECT * FROM public.punch_edits WHERE tenant_id=p_tenant AND attendance_id=entity ORDER BY created_at DESC,id LIMIT 500)x;
  END IF;
  RETURN result;
 END IF;
 why:=workforce_private.reason(p_payload);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_tenant::text,210021));
 PERFORM set_config('workforce.edit_reason',why,true);
 IF p_action='edit_entry' THEN
  SELECT * INTO e FROM public.employee_timesheet_entries WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,e.facility_id,true) OR e.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Entry access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM e.updated_at THEN RAISE EXCEPTION 'Entry changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF e.attendance_managed THEN RAISE EXCEPTION 'Edit the source punch for attendance-managed entries' USING ERRCODE='22023'; END IF;
  IF NOT (p_payload ?| ARRAY['regular_minutes','overtime_minutes','break_minutes','clock_in','clock_out']) THEN RAISE EXCEPTION 'No editable fields supplied' USING ERRCODE='22023'; END IF;
  UPDATE public.employee_timesheet_entries SET
   regular_minutes=coalesce((p_payload->>'regular_minutes')::int,regular_minutes),
   overtime_minutes=coalesce((p_payload->>'overtime_minutes')::int,overtime_minutes),
   break_minutes=coalesce((p_payload->>'break_minutes')::int,break_minutes),
   clock_in=CASE WHEN p_payload?'clock_in' THEN (p_payload->>'clock_in')::time ELSE clock_in END,
   clock_out=CASE WHEN p_payload?'clock_out' THEN (p_payload->>'clock_out')::time ELSE clock_out END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO e;
  RETURN to_jsonb(e);
 ELSIF p_action='edit_punch' THEN
  SELECT * INTO a FROM public.applicant_attendance_logs WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.staff_allowed(p_tenant,a.facility_id,true) OR a.facility_id IS NULL AND r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Punch access denied' USING ERRCODE='42501'; END IF;
  IF (p_payload->>'expected_updated_at')::timestamptz IS DISTINCT FROM a.updated_at THEN RAISE EXCEPTION 'Punch changed; refresh before editing' USING ERRCODE='40001'; END IF;
  IF a.status<>'clocked_out' OR a.break_started_at IS NOT NULL THEN RAISE EXCEPTION 'Close active clock sessions before editing' USING ERRCODE='22023'; END IF;
  ci:=coalesce((p_payload->>'clock_in_at')::timestamptz,a.clock_in_at); co:=coalesce((p_payload->>'clock_out_at')::timestamptz,a.clock_out_at); bs:=coalesce((p_payload->>'break_seconds')::int,a.break_seconds,0);
  IF ci IS NULL OR co IS NULL OR co<=ci OR co-ci>interval '24 hours' OR bs<0 OR bs>extract(epoch FROM(co-ci)) THEN RAISE EXCEPTION 'Invalid punch interval or break' USING ERRCODE='22023'; END IF;
  IF (ci AT TIME ZONE 'America/New_York')::date<>a.attendance_date THEN RAISE EXCEPTION 'Punch edit cannot change attendance date' USING ERRCODE='22023'; END IF;
  UPDATE public.applicant_attendance_logs SET clock_in_at=ci,clock_out_at=co,break_seconds=bs,total_seconds=extract(epoch FROM(co-ci))::int-bs,
   break_intervals=CASE WHEN bs<>coalesce(a.break_seconds,0) THEN '[]'::jsonb ELSE break_intervals END,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO a;
  RETURN to_jsonb(a);
 ELSIF p_action IN ('unlock','lock') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN RAISE EXCEPTION 'Timesheet access denied' USING ERRCODE='42501'; END IF;
  prev:=to_jsonb(s);
  IF p_action='lock' THEN
   IF s.status<>'approved' THEN RAISE EXCEPTION 'Approve timesheet before locking' USING ERRCODE='22023'; END IF;
   UPDATE public.timesheets SET locked_at=now(),locked_by=auth.uid(),updated_at=clock_timestamp() WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  ELSE
   UPDATE public.timesheets SET locked_at=NULL,locked_by=NULL,status='draft',submitted_by=NULL,submitted_at=NULL,reviewed_by=NULL,reviewed_at=NULL,review_notes=why,updated_at=clock_timestamp()
    WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  END IF;
  INSERT INTO public.timesheet_edit_logs(tenant_id,timesheet_id,actor_id,action,reason,before_data,after_data) VALUES(p_tenant,entity,auth.uid(),p_action,why,prev,to_jsonb(s));
  RETURN to_jsonb(s);
 ELSIF p_action IN ('approve','send_back') THEN
  SELECT * INTO s FROM public.timesheets WHERE tenant_id=p_tenant AND id=entity FOR UPDATE;
  IF NOT FOUND OR NOT (workforce_private.sheet_allowed(p_tenant,entity,true) OR workforce_private.client_sheet_allowed(p_tenant,entity,'timesheets')) THEN RAISE EXCEPTION 'Timesheet review denied' USING ERRCODE='42501'; END IF;
  IF workforce_private.worker_allowed(p_tenant,s.worker_id) OR s.submitted_by=auth.uid() THEN RAISE EXCEPTION 'Self-approval is forbidden' USING ERRCODE='42501'; END IF;
  IF s.status<>'submitted' OR s.locked_at IS NOT NULL THEN RAISE EXCEPTION 'Timesheet must be submitted and unlocked before review' USING ERRCODE='22023'; END IF;
  prev:=to_jsonb(s);
  UPDATE public.timesheets SET status=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=why,updated_at=clock_timestamp()
   WHERE tenant_id=p_tenant AND id=entity RETURNING * INTO s;
  INSERT INTO public.timesheet_approvals(tenant_id,timesheet_id,client_id,decision,decided_by,reason,snapshot)
   VALUES(p_tenant,entity,CASE WHEN NOT workforce_private.sheet_allowed(p_tenant,entity,true) THEN (SELECT fa.client_id FROM public.employee_timesheet_entries er JOIN public.facility fa ON fa.tenant_id=er.tenant_id AND fa.id=er.facility_id WHERE er.tenant_id=p_tenant AND er.timesheet_id=entity ORDER BY er.id LIMIT 1) END,CASE WHEN p_action='approve' THEN 'approved' ELSE 'sent_back' END,auth.uid(),why,prev);
  RETURN to_jsonb(s);
 ELSE RAISE EXCEPTION 'Unknown timesheet action' USING ERRCODE='22023';
 END IF;
END $$;


CREATE FUNCTION workforce_private.dispatch(p_tenant uuid,p_resource text,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb;
BEGIN
 IF p_payload IS NULL OR jsonb_typeof(p_payload)<>'object' OR pg_column_size(p_payload)>524288 THEN RAISE EXCEPTION 'Payload must be a JSON object of at most 512 KB' USING ERRCODE='22023'; END IF;
 CASE p_resource
 WHEN 'scheduling' THEN result:=workforce_private.schedule_api(p_tenant,p_action,p_payload);
 WHEN 'timesheets' THEN result:=workforce_private.timesheets_api(p_tenant,p_action,p_payload);
 WHEN 'settings' THEN result:=workforce_private.settings_api(p_tenant,p_action,p_payload);
 WHEN 'payroll' THEN result:=workforce_private.payroll_api(p_tenant,p_action,p_payload);
 WHEN 'client' THEN result:=workforce_private.client_api(p_tenant,p_action,p_payload);
 WHEN 'worker' THEN result:=workforce_private.worker_api(p_tenant,p_action,p_payload);
 WHEN 'announcements' THEN result:=workforce_private.announcements_api(p_tenant,p_action,p_payload);
 WHEN 'notifications' THEN result:=workforce_private.notifications_api(p_tenant,p_action,p_payload);
 WHEN 'time_exceptions' THEN result:=workforce_private.exceptions_api(p_tenant,p_action,p_payload);
 ELSE RAISE EXCEPTION 'Unknown workforce resource' USING ERRCODE='22023'; END CASE;
 IF p_action NOT IN ('list','entries','export','edit_history','punch_history','get','permissions_get','rates_list','access','approvals','flags','dnr','fees','availability_get','periods','batches','download') THEN
  INSERT INTO public.activity_logs(tenant_id,user_id,action,entity_type,entity_id,details)
  VALUES(p_tenant,auth.uid(),'workforce.'||p_resource||'.'||p_action,'workforce',(result->>'id')::uuid,
   jsonb_strip_nulls(jsonb_build_object('resource',p_resource,'action',p_action,'reason',p_payload->>'reason')));
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION workforce_private.dispatch(uuid,text,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION workforce_private.dispatch(uuid,text,text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.workforce_scheduling(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'scheduling',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.schedule_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_timesheets(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'timesheets',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.timesheets_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_settings(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'settings',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.settings_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_payroll(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'payroll',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.payroll_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_client(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'client',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.client_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_worker(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'worker',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.worker_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_announcements(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'announcements',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.announcements_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_notifications(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'notifications',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.notifications_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.workforce_time_exceptions(p_tenant uuid,p_action text,p_payload jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT workforce_private.dispatch(p_tenant,'time_exceptions',p_action,p_payload); $$;
REVOKE ALL ON FUNCTION workforce_private.exceptions_api(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION workforce_private.rate_overlap_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.tenant_id::text,210021));
 IF EXISTS(SELECT 1 FROM public.position_rates pr WHERE pr.tenant_id=NEW.tenant_id AND pr.id IS DISTINCT FROM NEW.id
 AND lower(btrim(pr.position_title))=lower(btrim(NEW.position_title)) AND pr.facility_id IS NOT DISTINCT FROM NEW.facility_id AND pr.client_id IS NOT DISTINCT FROM NEW.client_id
 AND daterange(pr.effective_from,pr.effective_to,'[]') && daterange(NEW.effective_from,NEW.effective_to,'[]')) THEN
  RAISE EXCEPTION 'Position rate effective dates overlap for this scope' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER aa_fsd21_rate_overlap BEFORE INSERT OR UPDATE ON public.position_rates FOR EACH ROW EXECUTE FUNCTION workforce_private.rate_overlap_guard();
REVOKE ALL ON FUNCTION workforce_private.rate_overlap_guard() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';

-- fsd21_overtime_sql

ALTER TABLE public.timekeeping_settings ADD COLUMN daily_overtime_minutes integer NOT NULL DEFAULT 480 CHECK(daily_overtime_minutes BETWEEN 60 AND 1440);
CREATE OR REPLACE FUNCTION workforce_private.settings_api(p_tenant uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r text:=workforce_private.require_actor(p_tenant); result jsonb; c uuid:=(p_payload->>'client_id')::uuid; f uuid:=(p_payload->>'facility_id')::uuid; u uuid:=(p_payload->>'user_id')::uuid;
BEGIN
 IF r NOT IN ('admin','god_admin') THEN RAISE EXCEPTION 'Tenant administrator required for settings and mappings' USING ERRCODE='42501'; END IF;
 IF p_action='get' THEN
  SELECT jsonb_build_object('timekeeping',(SELECT to_jsonb(t) FROM public.timekeeping_settings t WHERE t.tenant_id=p_tenant),
  'employee_ids',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.payroll_employee_ids WHERE tenant_id=p_tenant ORDER BY provider,employee_id LIMIT 1000)t),
  'earning_codes',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.earnings_code_maps WHERE tenant_id=p_tenant ORDER BY provider,earning_type LIMIT 1000)t),
  'cost_centers',(SELECT coalesce(jsonb_agg(t),'[]') FROM (SELECT * FROM public.cost_center_maps WHERE tenant_id=p_tenant ORDER BY provider,facility_id LIMIT 1000)t)) INTO result; RETURN result;
 ELSIF p_action='timekeeping_save' THEN
  IF p_payload?'timezone' AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_payload->>'timezone') THEN RAISE EXCEPTION 'Invalid IANA time zone' USING ERRCODE='22023'; END IF;
  INSERT INTO public.timekeeping_settings(tenant_id) VALUES(p_tenant) ON CONFLICT(tenant_id) DO NOTHING;
  UPDATE public.timekeeping_settings SET
   daily_overtime_minutes=coalesce((p_payload->>'daily_overtime_minutes')::int,daily_overtime_minutes),
   weekly_overtime_minutes=coalesce((p_payload->>'weekly_overtime_minutes')::int,weekly_overtime_minutes),
   cancellation_window_hours=coalesce((p_payload->>'cancellation_window_hours')::numeric,cancellation_window_hours),
   cancellation_fee_amount=coalesce((p_payload->>'cancellation_fee_amount')::numeric,cancellation_fee_amount),
   max_shift_minutes=coalesce((p_payload->>'max_shift_minutes')::int,max_shift_minutes),
   allow_worker_callout=coalesce((p_payload->>'allow_worker_callout')::boolean,allow_worker_callout),
   require_client_timesheet_approval=coalesce((p_payload->>'require_client_timesheet_approval')::boolean,require_client_timesheet_approval),
   timezone=coalesce(p_payload->>'timezone',timezone),updated_by=auth.uid()
   WHERE tenant_id=p_tenant RETURNING to_jsonb(timekeeping_settings) INTO result;
 ELSIF p_action='employee_id_save' THEN
  INSERT INTO public.payroll_employee_ids(tenant_id,worker_id,provider,employee_id,updated_by)
  VALUES(p_tenant,(p_payload->>'worker_id')::uuid,btrim(p_payload->>'provider'),btrim(p_payload->>'employee_id'),auth.uid())
  ON CONFLICT(tenant_id,provider,worker_id) DO UPDATE SET employee_id=excluded.employee_id,updated_by=auth.uid()
  RETURNING to_jsonb(payroll_employee_ids) INTO result;
 ELSIF p_action='earning_code_save' THEN
  INSERT INTO public.earnings_code_maps(tenant_id,provider,earning_type,earning_code,updated_by)
  VALUES(p_tenant,btrim(p_payload->>'provider'),p_payload->>'earning_type',btrim(p_payload->>'earning_code'),auth.uid())
  ON CONFLICT(tenant_id,provider,earning_type) DO UPDATE SET earning_code=excluded.earning_code,updated_by=auth.uid()
  RETURNING to_jsonb(earnings_code_maps) INTO result;
 ELSIF p_action='cost_center_save' THEN
  INSERT INTO public.cost_center_maps(tenant_id,provider,facility_id,department_id,cost_center,updated_by)
  VALUES(p_tenant,btrim(p_payload->>'provider'),f,(p_payload->>'department_id')::uuid,btrim(p_payload->>'cost_center'),auth.uid())
  ON CONFLICT(tenant_id,provider,facility_id,department_id) DO UPDATE SET cost_center=excluded.cost_center,updated_by=auth.uid()
  RETURNING to_jsonb(cost_center_maps) INTO result;
 ELSIF p_action IN ('permissions_get','permissions_save') THEN
  IF c IS NULL OR NOT EXISTS(SELECT 1 FROM public.clients WHERE tenant_id=p_tenant AND id=c) THEN RAISE EXCEPTION 'Client not found in tenant' USING ERRCODE='22023'; END IF;
  IF p_action='permissions_get' THEN
   SELECT coalesce(jsonb_agg(t),'[]') INTO result FROM (SELECT * FROM public.client_portal_permissions WHERE tenant_id=p_tenant AND client_id=c ORDER BY user_id LIMIT 500)t;
  ELSE
   IF u IS NULL OR NOT (EXISTS(SELECT 1 FROM public.clients WHERE tenant_id=p_tenant AND id=c AND user_id=u) OR EXISTS(SELECT 1 FROM public.facility_manager_accounts WHERE tenant_id=p_tenant AND client_id=c AND user_id=u)) THEN RAISE EXCEPTION 'User is not a member of this client account' USING ERRCODE='22023'; END IF;
   INSERT INTO public.client_portal_permissions(tenant_id,client_id,user_id,mode,can_manage_shifts,can_approve_assignments,can_flag_workers,can_approve_timesheets,can_download,updated_by)
    VALUES(p_tenant,c,u,p_payload->>'mode',coalesce((p_payload->>'can_manage_shifts')::boolean,false),coalesce((p_payload->>'can_approve_assignments')::boolean,false),
    coalesce((p_payload->>'can_flag_workers')::boolean,false),coalesce((p_payload->>'can_approve_timesheets')::boolean,false),coalesce((p_payload->>'can_download')::boolean,false),auth.uid())
   ON CONFLICT(tenant_id,client_id,user_id) DO UPDATE SET mode=excluded.mode,can_manage_shifts=excluded.can_manage_shifts,can_approve_assignments=excluded.can_approve_assignments,
    can_flag_workers=excluded.can_flag_workers,can_approve_timesheets=excluded.can_approve_timesheets,can_download=excluded.can_download,updated_by=auth.uid()
   RETURNING to_jsonb(client_portal_permissions) INTO result;
  END IF;
 ELSIF p_action='rates_list' THEN
  SELECT coalesce(jsonb_agg(t),'[]') INTO result FROM (SELECT * FROM public.position_rates WHERE tenant_id=p_tenant ORDER BY effective_from DESC,id LIMIT 500)t;
 ELSIF p_action='rate_save' THEN
  IF p_payload?'id' THEN
   UPDATE public.position_rates SET position_title=p_payload->>'position_title',client_id=c,facility_id=f,pay_rate=(p_payload->>'pay_rate')::numeric,
    bill_rate=(p_payload->>'bill_rate')::numeric,effective_from=(p_payload->>'effective_from')::date,effective_to=(p_payload->>'effective_to')::date,updated_by=auth.uid()
    WHERE tenant_id=p_tenant AND id=(p_payload->>'id')::uuid RETURNING to_jsonb(position_rates) INTO result;
  ELSE
   INSERT INTO public.position_rates(tenant_id,position_title,client_id,facility_id,pay_rate,bill_rate,effective_from,effective_to,updated_by)
    VALUES(p_tenant,p_payload->>'position_title',c,f,(p_payload->>'pay_rate')::numeric,(p_payload->>'bill_rate')::numeric,(p_payload->>'effective_from')::date,(p_payload->>'effective_to')::date,auth.uid())
    RETURNING to_jsonb(position_rates) INTO result;
  END IF;
 ELSE RAISE EXCEPTION 'Unknown settings action' USING ERRCODE='22023';
 END IF;
 IF result IS NULL THEN RAISE EXCEPTION 'Record not found in tenant' USING ERRCODE='P0002'; END IF; RETURN result;
END $$;

CREATE FUNCTION workforce_private.recalculate_overtime() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t uuid:=NEW.tenant_id; w uuid:=NEW.worker_id; first_day date:=date_trunc('week',NEW.work_date::timestamp)::date; er record;
 weekly_limit integer; daily_limit integer; used_regular integer:=0; regular_new integer; total integer; old_flag text:=current_setting('workforce.recalculating',true);
BEGIN
 IF old_flag='true' THEN RETURN NULL; END IF;
 SELECT coalesce(ts.weekly_overtime_minutes,2400),coalesce(ts.daily_overtime_minutes,480) INTO weekly_limit,daily_limit FROM public.timekeeping_settings ts WHERE ts.tenant_id=t;
 weekly_limit:=coalesce(weekly_limit,2400); daily_limit:=coalesce(daily_limit,480);
 PERFORM set_config('workforce.recalculating','true',true);
 FOR er IN SELECT en.* FROM public.employee_timesheet_entries en WHERE en.tenant_id=t AND en.worker_id=w AND en.work_date BETWEEN first_day AND first_day+6 ORDER BY en.work_date,en.id FOR UPDATE LOOP
  total:=er.regular_minutes+er.overtime_minutes;
  IF er.attendance_managed THEN
   regular_new:=least(total,daily_limit,greatest(0,weekly_limit-used_regular));
   IF er.regular_minutes<>regular_new OR er.overtime_minutes<>total-regular_new THEN
    UPDATE public.employee_timesheet_entries SET regular_minutes=regular_new,overtime_minutes=total-regular_new WHERE tenant_id=t AND id=er.id;
   END IF;
   used_regular:=used_regular+regular_new;
  ELSE used_regular:=used_regular+er.regular_minutes;
  END IF;
 END LOOP;
 PERFORM set_config('workforce.recalculating',coalesce(old_flag,''),true); RETURN NULL;
END $$;
CREATE TRIGGER zy_fsd21_overtime AFTER INSERT OR UPDATE OF regular_minutes,overtime_minutes ON public.employee_timesheet_entries FOR EACH ROW EXECUTE FUNCTION workforce_private.recalculate_overtime();
REVOKE ALL ON FUNCTION workforce_private.recalculate_overtime() FROM PUBLIC,anon,authenticated;
CREATE FUNCTION workforce_private.attendance_sheet_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; employee uuid;
BEGIN
 IF TG_OP='DELETE' THEN d:=to_jsonb(OLD); ELSE d:=to_jsonb(NEW); END IF;
 SELECT id INTO employee FROM public.workers WHERE tenant_id=(d->>'tenant_id')::uuid AND candidate_id=(d->>'worker_id')::uuid;
 IF EXISTS(SELECT 1 FROM public.timesheets s WHERE s.tenant_id=(d->>'tenant_id')::uuid AND s.worker_id=employee AND (d->>'attendance_date')::date BETWEEN s.period_start AND s.period_end AND (s.status IN ('submitted','approved') OR s.locked_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'Timesheet is locked' USING ERRCODE='P0001'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER ab_fsd21_attendance_sheet_guard BEFORE INSERT OR UPDATE OR DELETE ON public.applicant_attendance_logs FOR EACH ROW EXECUTE FUNCTION workforce_private.attendance_sheet_guard();
REVOKE ALL ON FUNCTION workforce_private.attendance_sheet_guard() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';


-- fsd21_documentation_sql

REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.worker_weekly_availability,public.worker_unavailable_dates FROM authenticated;
COMMENT ON FUNCTION public.workforce_settings(uuid,text,jsonb) IS 'Admin only. Actions: get, timekeeping_save, employee_id_save, earning_code_save, cost_center_save, permissions_get, permissions_save, rates_list, rate_save. Payloads use snake_case fields. Changes to overtime rules apply when an open week is next recalculated.';
COMMENT ON FUNCTION public.workforce_scheduling(uuid,text,jsonb) IS 'Actions: list, export, create, update, cancel, propose_assignment, demand_import. update/cancel require id and expected_version. demand_import requires source_name, idempotency_key and 1-500 rows. Date range <=93 days. Lists/export page at 1000 rows using offset.';
COMMENT ON FUNCTION public.workforce_timesheets(uuid,text,jsonb) IS 'Actions: list, entries, export, edit_history, punch_history, edit_entry, edit_punch, lock, unlock, approve, send_back. Changes require reason. Edits require expected_updated_at. list/entries/export use start/end and optional id=timesheet_id; page size 500 with offset.';
COMMENT ON FUNCTION public.workforce_payroll(uuid,text,jsonb) IS 'Actions: periods, period_create, period_lock, period_unlock, batches, generate, download. id is pay_period_id, except download uses export_batch_id. generate requires provider and idempotency_key. Only locked periods export. Snapshots immutable; exported periods cannot reopen. Supports earning types regular/overtime. Code mappings determine payroll-provider overtime treatment.';
COMMENT ON FUNCTION public.workforce_client(uuid,text,jsonb) IS 'Actions: access, approvals, approve_assignment, decline_assignment, flags, flag, dnr, fees, review_flag, review_dnr, review_fee. Client actions require explicit portal capabilities. Staff reviews respect facility scope. Lists page at 500 rows with offset.';
COMMENT ON FUNCTION public.workforce_worker(uuid,text,jsonb) IS 'Actions: confirm, call_out (id, expected_version; call_out requires reason), availability_get, availability_save (worker_id, seven weekdays 0-6, optional unavailable_dates). Ownership is derived from authenticated user and hired worker/candidate links.';
COMMENT ON FUNCTION public.workforce_announcements(uuid,text,jsonb) IS 'Actions: list, create, expire. Managers can post only to scoped facilities. Scheduled and expired notices excluded from lists. Page size 100 with offset.';
COMMENT ON FUNCTION public.workforce_notifications(uuid,text,jsonb) IS 'Actions: list, mark_read (id), mark_all_read. Notifications always restricted to authenticated recipient and tenant. list page size 100 with offset.';
COMMENT ON FUNCTION public.workforce_time_exceptions(uuid,text,jsonb) IS 'Actions: list, create (entry_id, exception_type, details), resolve (id, status resolved/dismissed, reason). Only scoped staff may manage exceptions.';
;

