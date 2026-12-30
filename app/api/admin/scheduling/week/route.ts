import { parseRequiredUuid } from "@/lib/validation/uuid";
import { easternDateString } from "@/lib/datetime/eastern";
import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import {
  createEmployeeScheduleQuickAdd,
  createEmployeeScheduleShift,
  deleteEmployeeScheduleShift,
  loadEmployeeScheduleWeek,
  parseScheduleWeekScope,
  transitionEmployeeScheduleShiftStatus,
  updateEmployeeScheduleShift,
  type ShiftStatusAction,
} from "@/lib/scheduling/employee-schedule-service";
import {
  EmployeeScheduleConflictError,
  type CreateEmployeeScheduleShiftInput,
  type OpenShiftPickupRule,
} from "@/lib/scheduling/employee-schedule";
import { postOrUpdateOpenShift } from "@/lib/scheduling/open-shifts-service";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { QuickAddValidationError, type QuickAddBatchInput } from "@/lib/scheduling/quick-add";
import {
  omitShiftBillRate,
  omitWeekBillRates,
  resolveScheduleBillingAccess,
} from "@/lib/scheduling/schedule-billing-access";
import {
  assertCanOverrideScheduleCredentials,
  assertFacilityInScope,
  canOverrideScheduleCredentials,
  isFacilityAllowedByScope,
  resolveScheduleManagerScope,
} from "@/lib/scheduling/schedule-manager-scope";
import { SchedulingError } from "@/lib/scheduling/v1-contract";
import { loadTenantSchedulingRules } from "@/lib/scheduling/scheduling-rules";
import type { EmployeeScheduleShift, EmployeeScheduleWeekResponse } from "@/lib/scheduling/employee-schedule";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateParam(value: string | null, label: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return { ok: false, error: `Missing ${label}` };
  if (!DATE_RE.test(trimmed)) return { ok: false, error: `Invalid ${label}` };
  return { ok: true, value: trimmed };
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}

function emptyWeek(start: string, end: string) {
  return {
    employees: [],
    shifts: [],
    meta: { tenantId: "", start, end, total: 0 },
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const startCheck = parseDateParam(req.nextUrl.searchParams.get("start"), "start");
    if (!startCheck.ok) {
      return NextResponse.json({ error: startCheck.error }, { status: 400 });
    }

    const endCheck = parseDateParam(req.nextUrl.searchParams.get("end"), "end");
    if (!endCheck.ok) {
      return NextResponse.json({ error: endCheck.error }, { status: 400 });
    }

    if (startCheck.value > endCheck.value) {
      return NextResponse.json({ error: "Start date must be on or before end date." }, { status: 400 });
    }

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json(emptyWeek(startCheck.value, endCheck.value));
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable. Please try again later." }, { status: 503 });
    }

    const weekScope = parseScheduleWeekScope(req.nextUrl.searchParams.get("scope"));
    if (!weekScope) {
      return NextResponse.json({ error: "Invalid scope" }, { status: 400 });
    }

    const requestedFacilityId = req.nextUrl.searchParams.get("facilityId")?.trim() || null;
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (requestedFacilityId && !isFacilityAllowedByScope(managerScope, requestedFacilityId)) {
      return NextResponse.json({ error: "This location is outside your assigned scope." }, { status: 403 });
    }

    const data = managerScope.isScoped
      ? await loadEmployeeScheduleWeek(
          supabase,
          scope.tenantId,
          startCheck.value,
          endCheck.value,
          requestedFacilityId,
          weekScope,
          managerScope.facilityIds,
          managerScope,
        )
      : await loadEmployeeScheduleWeek(
          supabase,
          scope.tenantId,
          startCheck.value,
          endCheck.value,
          requestedFacilityId,
          weekScope,
        );
    const [billing, schedulingRules] = await Promise.all([
      resolveScheduleBillingAccess({
        supabase,
        tenantId: scope.tenantId,
        role: auth.role,
        godAdmin: auth.godAdmin,
      }),
      loadTenantSchedulingRules(supabase, scope.tenantId),
    ]);

    const payload = omitWeekBillRates(data as EmployeeScheduleWeekResponse, billing.canViewBilling);
    payload.meta.canOverrideCredentials = canOverrideScheduleCredentials({
      role: auth.role,
      godAdmin: auth.godAdmin,
    });
    payload.meta.schedulingRules = {
      availabilityFeedsAutoFill: schedulingRules.availabilityFeedsAutoFill,
      requireApprovedCredentials: schedulingRules.requireApprovedCredentials,
      availabilityChangesImmediate: schedulingRules.availabilityChangesImmediate,
      maxHoursPerWeekDefault: schedulingRules.maxHoursPerWeekDefault,
    };
    if (managerScope.isScoped) {
      payload.meta.locationScope = {
        isScoped: true,
        facilityIds: managerScope.facilityIds,
        clientIds: managerScope.clientIds,
      };
    }
    return NextResponse.json(payload);
  } catch (err) {
    console.error("[admin/scheduling/week GET]", err);
    return NextResponse.json({ error: "Failed to load the schedule." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before creating a shift." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const body = (await req.json()) as CreateEmployeeScheduleShiftInput &
      QuickAddBatchInput & {
        confirmPastDate?: boolean;
        quickAdd?: boolean;
        pickupRule?: OpenShiftPickupRule;
        incentiveAmount?: number | null;
        incentiveLabel?: string | null;
        claimDeadline?: string | null;
        openShiftState?: "draft" | "posted";
      };
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    const today = easternDateString(new Date());
    if (body.quickAdd) {
      assertFacilityInScope(managerScope, body.facilityId);
      const dates = Array.isArray(body.workDates)
        ? body.workDates.filter((value): value is string => typeof value === "string")
        : [];
      if (dates.some((date) => date < today) && body.confirmPastDate !== true) {
        return NextResponse.json(
          { error: "Shift date is in the past. Confirm to continue.", code: "PAST_SHIFT_DATE" },
          { status: 409 }
        );
      }
      const created = await createEmployeeScheduleQuickAdd(supabase, scope.tenantId, body);
      const billing = await resolveScheduleBillingAccess({
        supabase,
        tenantId: scope.tenantId,
        role: auth.role,
        godAdmin: auth.godAdmin,
      });
      const shifts = billing.canViewBilling ? created : created.map((shift) => omitShiftBillRate(shift));
      if (
        body.pickupRule ||
        body.incentiveAmount != null ||
        body.incentiveLabel ||
        body.claimDeadline ||
        body.openShiftState
      ) {
        for (const shift of shifts) {
          await postOrUpdateOpenShift(supabase, scope.tenantId, auth.userId, {
            shiftId: shift.id,
            pickupRule: body.pickupRule,
            incentiveAmount: body.incentiveAmount ?? null,
            incentiveLabel: body.incentiveLabel ?? null,
            claimDeadline: body.claimDeadline ?? null,
            state: body.openShiftState === "draft" ? "draft" : "posted",
          }).catch(() => undefined);
        }
      }
      return NextResponse.json({ shifts }, { status: 201 });
    }
    assertFacilityInScope(managerScope, body.facilityId);
    const canOverride = canOverrideScheduleCredentials({
      role: auth.role,
      godAdmin: auth.godAdmin,
    });
    if (body.credentialOverride) {
      assertCanOverrideScheduleCredentials({ role: auth.role, godAdmin: auth.godAdmin });
    }
    if (body.workDate && body.workDate < today && body.confirmPastDate !== true) {
      return NextResponse.json({ error: "Shift date is in the past. Confirm to continue.", code: "PAST_SHIFT_DATE" }, { status: 409 });
    }
    const created = await createEmployeeScheduleShift(supabase, scope.tenantId, body, {
      canOverrideCredentials: canOverride,
    });
    const billing = await resolveScheduleBillingAccess({
      supabase,
      tenantId: scope.tenantId,
      role: auth.role,
      godAdmin: auth.godAdmin,
    });
    const shift = billing.canViewBilling ? created : omitShiftBillRate(created as EmployeeScheduleShift);
    return NextResponse.json({ shift }, { status: 201 });
  } catch (err) {
    console.error("[admin/scheduling/week POST]", err);
    if (err instanceof SchedulingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err instanceof EmployeeScheduleConflictError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err instanceof QuickAddValidationError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    const message = errorMessage(err, "Failed to create shift.");
    const status = /required|must be|select an employee|does not belong|invalid/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to create shift." }, { status });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Select a tenant before updating a shift." }, { status: 400 });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const body = (await req.json()) as CreateEmployeeScheduleShiftInput & {
      id?: string;
      action?: ShiftStatusAction;
      reason?: string | null;
    };
    const shiftId = body.id?.trim() ?? "";
    if (!shiftId) {
      return NextResponse.json({ error: "Shift id is required." }, { status: 400 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      const { data: existingRow, error: lookupError } = await supabase
        .from("employee_schedule_shifts")
        .select("facility_id")
        .eq("tenant_id", scope.tenantId)
        .eq("id", shiftId)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!existingRow) {
        throw new SchedulingError("This shift is outside your assigned scope.", "FORBIDDEN", 403);
      }
      assertFacilityInScope(managerScope, (existingRow as { facility_id?: string | null }).facility_id);
      if (body.facilityId !== undefined) {
        assertFacilityInScope(managerScope, body.facilityId);
      }
    }

    if (typeof body.action === "string" && body.action.trim()) {
      const action = body.action.trim() as ShiftStatusAction;
      if (
        action !== "confirm" &&
        action !== "request_confirmation" &&
        action !== "callout" &&
        action !== "clear_callout"
      ) {
        return NextResponse.json({ error: "Invalid status action." }, { status: 400 });
      }
      const updated = await transitionEmployeeScheduleShiftStatus(
        supabase,
        scope.tenantId,
        shiftId,
        action,
        body.reason ?? null,
      );
      const billing = await resolveScheduleBillingAccess({
        supabase,
        tenantId: scope.tenantId,
        role: auth.role,
        godAdmin: auth.godAdmin,
      });
      const shift = billing.canViewBilling ? updated : omitShiftBillRate(updated as EmployeeScheduleShift);
      return NextResponse.json({ shift });
    }

    const canOverride = canOverrideScheduleCredentials({
      role: auth.role,
      godAdmin: auth.godAdmin,
    });
    if (body.credentialOverride) {
      assertCanOverrideScheduleCredentials({ role: auth.role, godAdmin: auth.godAdmin });
    }

    const updated = await updateEmployeeScheduleShift(supabase, scope.tenantId, shiftId, body, auth.userId, {
      canOverrideCredentials: canOverride,
    });
    const billing = await resolveScheduleBillingAccess({
      supabase,
      tenantId: scope.tenantId,
      role: auth.role,
      godAdmin: auth.godAdmin,
    });
    const shift = billing.canViewBilling ? updated : omitShiftBillRate(updated as EmployeeScheduleShift);
    return NextResponse.json({ shift });
  } catch (err) {
    console.error("[admin/scheduling/week PATCH]", err);
    if (err instanceof SchedulingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    if (err instanceof EmployeeScheduleConflictError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    const message = errorMessage(err, "Failed to update shift.");
    if (/not found/i.test(message)) {
      return NextResponse.json({ error: "Shift not found." }, { status: 404 });
    }
    const status = /required|must be|select an employee|does not belong|invalid/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "Failed to update shift." }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;
    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") return NextResponse.json({ error: "Select a tenant before deleting a shift." }, { status: 400 });
    const body = await req.json().catch(() => null);
    const id = parseRequiredUuid(typeof body?.id === "string" ? body.id : "", "shift id");
    if (!id.ok) return NextResponse.json({ error: id.error }, { status: 400 });
    const supabase = createServiceRoleClient();
    if (!supabase) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (managerScope.isScoped) {
      const { data: existingRow, error: lookupError } = await supabase
        .from("employee_schedule_shifts")
        .select("facility_id")
        .eq("tenant_id", scope.tenantId)
        .eq("id", id.value)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (!existingRow) {
        throw new SchedulingError("This shift is outside your assigned scope.", "FORBIDDEN", 403);
      }
      assertFacilityInScope(managerScope, (existingRow as { facility_id?: string | null }).facility_id);
    }
    const deleted = await deleteEmployeeScheduleShift(supabase, scope.tenantId, id.value);
    if (!deleted) return NextResponse.json({ error: "Shift not found." }, { status: 404 });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[admin/scheduling/week DELETE]", error);
    if (error instanceof SchedulingError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to delete shift." }, { status: 500 });
  }
}
