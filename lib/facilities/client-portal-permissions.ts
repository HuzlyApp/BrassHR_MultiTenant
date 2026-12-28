import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export type ApproveAssignmentsMode = "off" | "optional" | "required";
export type WorkerDetailsLevel = "name" | "creds";
export type ClientPortalSubRole = "admin" | "manager" | "view_only";
export type ClientPermissionPreset = "full" | "view_only" | "custom";

export type ClientPortalPermissions = {
  canView: boolean;
  canDownload: boolean;
  canCreateShifts: boolean;
  canEditShifts: boolean;
  canCancelShifts: boolean;
  cancellationCutoffHours: 12 | 24 | 48 | 72;
  approveAssignmentsMode: ApproveAssignmentsMode;
  autoApproveHours: 0 | 4 | 12 | 24;
  canFlagAttendance: boolean;
  canApproveTimesheets: boolean;
  workerDetailsLevel: WorkerDetailsLevel;
  canRateWorkers: boolean;
  showBillRates: boolean;
};

export type ClientPortalPermissionAuditRow = {
  id: string;
  actorName: string;
  what: string;
  beforeValue: string;
  afterValue: string;
  createdAt: string;
};

export type ClientActorScope = {
  clientId: string;
  portalRole: ClientPortalSubRole;
  departmentIds: string[];
};

export const DEFAULT_VIEW_ONLY_PERMISSIONS: ClientPortalPermissions = {
  canView: true,
  canDownload: true,
  canCreateShifts: false,
  canEditShifts: false,
  canCancelShifts: false,
  cancellationCutoffHours: 24,
  approveAssignmentsMode: "off",
  autoApproveHours: 0,
  canFlagAttendance: false,
  canApproveTimesheets: false,
  workerDetailsLevel: "name",
  canRateWorkers: false,
  showBillRates: false,
};

export const FULL_ACCESS_PERMISSIONS: ClientPortalPermissions = {
  canView: true,
  canDownload: true,
  canCreateShifts: true,
  canEditShifts: true,
  canCancelShifts: true,
  cancellationCutoffHours: 24,
  approveAssignmentsMode: "required",
  autoApproveHours: 12,
  canFlagAttendance: true,
  canApproveTimesheets: true,
  workerDetailsLevel: "creds",
  canRateWorkers: true,
  showBillRates: true,
};

export const clientPortalPermissionsInputSchema = z.object({
  canView: z.boolean().default(true),
  canDownload: z.boolean(),
  canCreateShifts: z.boolean(),
  canEditShifts: z.boolean(),
  canCancelShifts: z.boolean(),
  cancellationCutoffHours: z.union([z.literal(12), z.literal(24), z.literal(48), z.literal(72)]),
  approveAssignmentsMode: z.enum(["off", "optional", "required"]),
  autoApproveHours: z.union([z.literal(0), z.literal(4), z.literal(12), z.literal(24)]),
  canFlagAttendance: z.boolean(),
  canApproveTimesheets: z.boolean(),
  workerDetailsLevel: z.enum(["name", "creds"]),
  canRateWorkers: z.boolean(),
  showBillRates: z.boolean(),
});

export function detectClientPermissionPreset(perms: ClientPortalPermissions): ClientPermissionPreset {
  const matches = (target: ClientPortalPermissions) =>
    perms.canView === target.canView &&
    perms.canDownload === target.canDownload &&
    perms.canCreateShifts === target.canCreateShifts &&
    perms.canEditShifts === target.canEditShifts &&
    perms.canCancelShifts === target.canCancelShifts &&
    perms.cancellationCutoffHours === target.cancellationCutoffHours &&
    perms.approveAssignmentsMode === target.approveAssignmentsMode &&
    perms.autoApproveHours === target.autoApproveHours &&
    perms.canFlagAttendance === target.canFlagAttendance &&
    perms.canApproveTimesheets === target.canApproveTimesheets &&
    perms.workerDetailsLevel === target.workerDetailsLevel &&
    perms.canRateWorkers === target.canRateWorkers &&
    perms.showBillRates === target.showBillRates;

  if (matches(FULL_ACCESS_PERMISSIONS)) return "full";
  if (matches(DEFAULT_VIEW_ONLY_PERMISSIONS)) return "view_only";
  return "custom";
}

export function resolveEffectiveClientPermissions(
  perms: ClientPortalPermissions,
  portalRole: ClientPortalSubRole
): ClientPortalPermissions {
  if (portalRole !== "view_only") return perms;
  return {
    ...perms,
    canView: true,
    canCreateShifts: false,
    canEditShifts: false,
    canCancelShifts: false,
    approveAssignmentsMode: perms.approveAssignmentsMode,
    canFlagAttendance: false,
    canApproveTimesheets: false,
    canRateWorkers: false,
  };
}

export function canClientPerform(
  perms: ClientPortalPermissions,
  portalRole: ClientPortalSubRole,
  action:
    | "view"
    | "download"
    | "create"
    | "edit"
    | "cancel"
    | "approveAssign"
    | "attendance"
    | "approveTS"
    | "rate"
): boolean {
  if (portalRole === "view_only" && action !== "view" && action !== "download") {
    return false;
  }
  switch (action) {
    case "view":
      return perms.canView;
    case "download":
      return perms.canDownload;
    case "create":
      return perms.canCreateShifts;
    case "edit":
      return perms.canEditShifts;
    case "cancel":
      return perms.canCancelShifts;
    case "approveAssign":
      return perms.approveAssignmentsMode !== "off";
    case "attendance":
      return perms.canFlagAttendance;
    case "approveTS":
      return perms.canApproveTimesheets;
    case "rate":
      return perms.canRateWorkers;
  }
}

function isMissingRelationOrColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  const message = String((error as { message?: string }).message ?? "");
  return code === "42P01" || code === "PGRST205" || code === "42703" || /does not exist|schema cache/i.test(message);
}

type PermissionRow = {
  can_view?: boolean | null;
  can_download?: boolean | null;
  can_create_shifts?: boolean | null;
  can_edit_shifts?: boolean | null;
  can_cancel_shifts?: boolean | null;
  cancellation_cutoff_hours?: number | null;
  approve_assignments_mode?: string | null;
  auto_approve_hours?: number | null;
  can_flag_attendance?: boolean | null;
  can_approve_timesheets?: boolean | null;
  worker_details_level?: string | null;
  can_rate_workers?: boolean | null;
  show_bill_rates?: boolean | null;
};

function mapPermissionRow(row: PermissionRow | null | undefined): ClientPortalPermissions {
  if (!row) return { ...DEFAULT_VIEW_ONLY_PERMISSIONS };
  const cutoff = row.cancellation_cutoff_hours;
  const autoApprove = row.auto_approve_hours;
  const mode = row.approve_assignments_mode;
  const details = row.worker_details_level;
  return {
    canView: row.can_view !== false,
    canDownload: row.can_download !== false,
    canCreateShifts: Boolean(row.can_create_shifts),
    canEditShifts: Boolean(row.can_edit_shifts),
    canCancelShifts: Boolean(row.can_cancel_shifts),
    cancellationCutoffHours: cutoff === 12 || cutoff === 48 || cutoff === 72 ? cutoff : 24,
    approveAssignmentsMode: mode === "optional" || mode === "required" ? mode : "off",
    autoApproveHours: autoApprove === 4 || autoApprove === 12 || autoApprove === 24 ? autoApprove : 0,
    canFlagAttendance: Boolean(row.can_flag_attendance),
    canApproveTimesheets: Boolean(row.can_approve_timesheets),
    workerDetailsLevel: details === "creds" ? "creds" : "name",
    canRateWorkers: Boolean(row.can_rate_workers),
    showBillRates: Boolean(row.show_bill_rates),
  };
}

export async function loadClientPortalPermissions(
  sb: SupabaseClient,
  tenantId: string,
  clientId: string
): Promise<ClientPortalPermissions> {
  const { data, error } = await sb
    .from("client_portal_permissions")
    .select(
      "can_view,can_download,can_create_shifts,can_edit_shifts,can_cancel_shifts,cancellation_cutoff_hours,approve_assignments_mode,auto_approve_hours,can_flag_attendance,can_approve_timesheets,worker_details_level,can_rate_workers,show_bill_rates"
    )
    .eq("tenant_id", tenantId)
    .eq("client_id", clientId)
    .maybeSingle();

  if (error) {
    if (isMissingRelationOrColumn(error)) return { ...DEFAULT_VIEW_ONLY_PERMISSIONS };
    throw error;
  }
  return mapPermissionRow(data as PermissionRow | null);
}

export async function loadClientPermissionAudit(
  sb: SupabaseClient,
  tenantId: string,
  clientId: string
): Promise<ClientPortalPermissionAuditRow[]> {
  const { data, error } = await sb
    .from("client_portal_permission_audit")
    .select("id,actor_name,what,before_value,after_value,created_at")
    .eq("tenant_id", tenantId)
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    if (isMissingRelationOrColumn(error)) return [];
    throw error;
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    actorName: String(row.actor_name ?? "Admin"),
    what: String(row.what ?? ""),
    beforeValue: String(row.before_value ?? ""),
    afterValue: String(row.after_value ?? ""),
    createdAt: String(row.created_at ?? ""),
  }));
}

const AUDIT_LABELS: Array<[keyof ClientPortalPermissions, string, (v: unknown) => string]> = [
  ["canDownload", "Download schedule", (v) => (v ? "On" : "Off")],
  ["canCreateShifts", "Add shifts / request coverage", (v) => (v ? "On" : "Off")],
  ["canEditShifts", "Edit shifts", (v) => (v ? "On" : "Off")],
  ["canCancelShifts", "Cancel shifts", (v) => (v ? "On" : "Off")],
  ["cancellationCutoffHours", "Late-cancel window", (v) => `${v} h`],
  ["approveAssignmentsMode", "Approve proposed workers", (v) => String(v)],
  ["autoApproveHours", "Auto-approve window", (v) => (v ? `${v} h` : "Never")],
  ["canFlagAttendance", "Flag late / no-show", (v) => (v ? "On" : "Off")],
  ["canApproveTimesheets", "Approve timesheets", (v) => (v ? "On" : "Off")],
  ["workerDetailsLevel", "Worker details", (v) => (v === "creds" ? "Name + credentials" : "Name only")],
  ["canRateWorkers", "Rate workers & do-not-return", (v) => (v ? "On" : "Off")],
  ["showBillRates", "Show bill rates", (v) => (v ? "On" : "Off")],
];

export async function upsertClientPortalPermissions(
  sb: SupabaseClient,
  input: {
    tenantId: string;
    clientId: string;
    actorUserId: string;
    actorName: string;
    permissions: ClientPortalPermissions;
  }
): Promise<{ permissions: ClientPortalPermissions; audit: ClientPortalPermissionAuditRow[] }> {
  const previous = await loadClientPortalPermissions(sb, input.tenantId, input.clientId);
  const next: ClientPortalPermissions = { ...input.permissions, canView: true };

  const { error: upsertError } = await sb.from("client_portal_permissions").upsert(
    {
      tenant_id: input.tenantId,
      client_id: input.clientId,
      can_view: true,
      can_download: next.canDownload,
      can_create_shifts: next.canCreateShifts,
      can_edit_shifts: next.canEditShifts,
      can_cancel_shifts: next.canCancelShifts,
      cancellation_cutoff_hours: next.cancellationCutoffHours,
      approve_assignments_mode: next.approveAssignmentsMode,
      auto_approve_hours: next.approveAssignmentsMode === "off" ? 0 : next.autoApproveHours,
      can_flag_attendance: next.canFlagAttendance,
      can_approve_timesheets: next.canApproveTimesheets,
      worker_details_level: next.workerDetailsLevel,
      can_rate_workers: next.canRateWorkers,
      show_bill_rates: next.showBillRates,
      updated_by: input.actorUserId,
    },
    { onConflict: "tenant_id,client_id" }
  );
  if (upsertError) throw upsertError;

  const auditEntries = AUDIT_LABELS.filter(([key]) => previous[key] !== next[key]).map(
    ([key, label, fmt]) => ({
      tenant_id: input.tenantId,
      client_id: input.clientId,
      actor_user_id: input.actorUserId,
      actor_name: input.actorName,
      what: label,
      before_value: fmt(previous[key]),
      after_value: fmt(next[key]),
    })
  );

  if (auditEntries.length > 0) {
    const { error: auditError } = await sb.from("client_portal_permission_audit").insert(auditEntries);
    if (auditError && !isMissingRelationOrColumn(auditError)) {
      console.error("[client-portal-permissions] audit insert failed:", auditError);
    }
  }

  const audit = await loadClientPermissionAudit(sb, input.tenantId, input.clientId);
  return { permissions: next, audit };
}

export async function loadClientActorScope(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  fallbackClientId: string
): Promise<ClientActorScope> {
  const { data: account, error: accountError } = await sb
    .from("facility_manager_accounts")
    .select("client_id")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .maybeSingle();
  if (accountError && !isMissingRelationOrColumn(accountError)) throw accountError;
  const clientId = (account as { client_id?: string | null } | null)?.client_id ?? fallbackClientId;

  const { data, error } = await sb
    .from("client_portal_user_scopes")
    .select("portal_role,department_ids")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .eq("client_id", clientId)
    .maybeSingle();

  if (error) {
    if (isMissingRelationOrColumn(error)) {
      return { clientId, portalRole: "admin", departmentIds: [] };
    }
    throw error;
  }

  return { clientId, ...mapScopeRow(data as ScopeRow | null) };
}

type ScopeRow = { portal_role?: string | null; department_ids?: unknown };

function mapScopeRow(row: ScopeRow | null | undefined): Pick<ClientActorScope, "portalRole" | "departmentIds"> {
  const rawRole = row?.portal_role;
  const portalRole: ClientPortalSubRole =
    rawRole === "manager" || rawRole === "view_only" ? rawRole : "admin";
  const deptIds = Array.isArray(row?.department_ids)
    ? (row.department_ids as unknown[]).filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    : [];
  return { portalRole, departmentIds: portalRole === "manager" ? deptIds : [] };
}

export type ClientPortalUserRow = {
  userId: string;
  name: string;
  email: string | null;
  portalRole: ClientPortalSubRole;
  departmentIds: string[];
};

export const clientPortalUserScopeInputSchema = z.object({
  userId: z.string().uuid(),
  portalRole: z.enum(["admin", "manager", "view_only"]),
  departmentIds: z.array(z.string().uuid()).max(50).default([]),
});

export class ClientPortalScopeError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const CLIENT_SUB_ROLE_LABELS: Record<ClientPortalSubRole, string> = {
  admin: "Client Admin",
  manager: "Client Manager",
  view_only: "View only",
};

export async function loadClientPortalUsers(
  sb: SupabaseClient,
  tenantId: string,
  clientId: string
): Promise<ClientPortalUserRow[]> {
  const { data: accounts, error } = await sb
    .from("facility_manager_accounts")
    .select("user_id")
    .eq("tenant_id", tenantId)
    .eq("client_id", clientId);
  if (error) {
    if (isMissingRelationOrColumn(error)) return [];
    throw error;
  }
  const accountIds = [...new Set(((accounts ?? []) as Array<{ user_id: string }>).map((a) => a.user_id))];
  if (!accountIds.length) return [];

  const [rolesRes, usersRes, scopesRes] = await Promise.all([
    sb
      .from("user_roles")
      .select("user_id")
      .eq("tenant_id", tenantId)
      .eq("role", "client_portal")
      .in("user_id", accountIds),
    sb.from("users").select("id,first_name,last_name,email").in("id", accountIds),
    sb
      .from("client_portal_user_scopes")
      .select("user_id,portal_role,department_ids")
      .eq("tenant_id", tenantId)
      .eq("client_id", clientId)
      .in("user_id", accountIds),
  ]);
  if (rolesRes.error) throw rolesRes.error;
  if (usersRes.error) throw usersRes.error;
  if (scopesRes.error && !isMissingRelationOrColumn(scopesRes.error)) throw scopesRes.error;

  const clientUserIds = new Set(((rolesRes.data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
  const scopeByUser = new Map(
    ((scopesRes.error ? [] : scopesRes.data ?? []) as Array<ScopeRow & { user_id: string }>).map((s) => [s.user_id, s])
  );

  return ((usersRes.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>)
    .filter((u) => clientUserIds.has(u.id))
    .map((u) => ({
      userId: u.id,
      name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "Client user",
      email: u.email,
      ...mapScopeRow(scopeByUser.get(u.id)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function updateClientPortalUserScope(
  sb: SupabaseClient,
  input: {
    tenantId: string;
    clientId: string;
    actorUserId: string;
    actorName: string;
    userId: string;
    portalRole: ClientPortalSubRole;
    departmentIds: string[];
  }
): Promise<ClientPortalUserRow[]> {
  const users = await loadClientPortalUsers(sb, input.tenantId, input.clientId);
  const target = users.find((u) => u.userId === input.userId);
  if (!target) throw new ClientPortalScopeError("Client user not found for this client.", 404);

  const departmentIds = input.portalRole === "manager" ? [...new Set(input.departmentIds)] : [];
  const lookupIds = [...new Set([...departmentIds, ...target.departmentIds])];
  const deptNames = new Map<string, string>();
  if (lookupIds.length) {
    const { data: depts, error: deptError } = await sb
      .from("departments")
      .select("id,name")
      .eq("tenant_id", input.tenantId)
      .in("id", lookupIds);
    if (deptError) throw deptError;
    for (const d of (depts ?? []) as Array<{ id: string; name: string | null }>) {
      deptNames.set(d.id, d.name || "Department");
    }
  }
  if (departmentIds.some((id) => !deptNames.has(id))) {
    throw new ClientPortalScopeError("One or more departments are not in this organization.", 400);
  }

  const { error: upsertError } = await sb.from("client_portal_user_scopes").upsert(
    {
      tenant_id: input.tenantId,
      user_id: input.userId,
      client_id: input.clientId,
      portal_role: input.portalRole,
      department_ids: departmentIds,
      updated_by: input.actorUserId,
    },
    { onConflict: "tenant_id,user_id" }
  );
  if (upsertError) throw upsertError;

  const describe = (role: ClientPortalSubRole, ids: string[]) =>
    role === "manager"
      ? `${CLIENT_SUB_ROLE_LABELS[role]} · ${ids.map((id) => deptNames.get(id) ?? "Department").join(", ") || "All departments"}`
      : CLIENT_SUB_ROLE_LABELS[role];
  const beforeValue = describe(target.portalRole, target.departmentIds);
  const afterValue = describe(input.portalRole, departmentIds);
  if (beforeValue !== afterValue) {
    const { error: auditError } = await sb.from("client_portal_permission_audit").insert({
      tenant_id: input.tenantId,
      client_id: input.clientId,
      actor_user_id: input.actorUserId,
      actor_name: input.actorName,
      what: `User access: ${target.name}`,
      before_value: beforeValue,
      after_value: afterValue,
    });
    if (auditError) console.error("[client-portal-permissions] user scope audit insert failed:", auditError);
  }

  return loadClientPortalUsers(sb, input.tenantId, input.clientId);
}
