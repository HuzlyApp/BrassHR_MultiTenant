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
NOTIFY pgrst,'reload schema';;

