/**
 * Staffing schedule billing visibility (FSD ROLE-004, COST-003, 3.3).
 * Admin and Manager see bill rates, Billed, and margin. Schedulers see them only
 * when the tenant grants View billing. SMB never shows billing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseAppRole } from "@/lib/auth/app-role";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import { isSmbTenant } from "@/lib/tenant/smb-gating";

export const VIEW_BILLING_RESOURCE_KEYS = ["view_billing", "billing"] as const;

export type ScheduleBillingAccess = {
  canViewBilling: boolean;
  edition: "smb" | "staffing";
};

export function isSchedulerRole(role: unknown): boolean {
  const parsed = parseAppRole(role);
  return parsed === "recruiter" || parsed === "scheduler";
}

export function canViewScheduleBilling(input: {
  edition: "smb" | "staffing" | null | undefined;
  role?: string | null;
  godAdmin?: boolean;
  viewBillingGranted?: boolean;
}): boolean {
  if (input.edition !== "staffing") return false;
  if (input.godAdmin) return true;
  const role = parseAppRole(input.role) ?? "";
  if (role === "admin" || role === "owner") return true;
  if (role === "manager") return true;
  if (isSchedulerRole(role)) return input.viewBillingGranted === true;
  return false;
}

export function omitShiftBillRate<T extends Pick<EmployeeScheduleShift, "billRatePerHour">>(shift: T): T {
  const { billRatePerHour: _billRatePerHour, ...rest } = shift;
  return rest as T;
}

export function omitWeekBillRates<T extends { shifts: EmployeeScheduleShift[]; meta: Record<string, unknown> }>(
  data: T,
  canViewBilling: boolean
): T {
  if (canViewBilling) {
    return { ...data, meta: { ...data.meta, canViewBilling: true } };
  }
  return {
    ...data,
    shifts: data.shifts.map((shift) => omitShiftBillRate(shift)),
    meta: { ...data.meta, canViewBilling: false },
  };
}

async function loadViewBillingGrant(
  supabase: SupabaseClient,
  tenantId: string,
  roleKey: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from("tenant_role_permissions")
    .select("can_view, resource_key, role_key")
    .eq("tenant_id", tenantId)
    .eq("role_key", roleKey)
    .in("resource_key", [...VIEW_BILLING_RESOURCE_KEYS]);
  if (error) return false;
  return ((data ?? []) as Array<{ can_view?: boolean | null }>).some((row) => row.can_view === true);
}

export async function resolveScheduleBillingAccess(input: {
  supabase: SupabaseClient;
  tenantId: string;
  role?: string | null;
  godAdmin?: boolean;
}): Promise<ScheduleBillingAccess> {
  try {
    const smb = await isSmbTenant(input.supabase, input.tenantId);
    const edition = smb ? "smb" : "staffing";
    const role = parseAppRole(input.role);
    const viewBillingGranted =
      edition === "staffing" && isSchedulerRole(role)
        ? await loadViewBillingGrant(input.supabase, input.tenantId, role === "scheduler" ? "recruiter" : role ?? "recruiter")
        : false;
    return {
      edition,
      canViewBilling: canViewScheduleBilling({
        edition,
        role,
        godAdmin: input.godAdmin,
        viewBillingGranted,
      }),
    };
  } catch {
    return { edition: "staffing", canViewBilling: false };
  }
}
