import type { SupabaseClient } from "@supabase/supabase-js";
import { writeActivityLog } from "@/lib/audit/activity-log";

export const EXTERNAL_ROLE_TYPES = [
  "outsourced_hr_admin",
  "outsourced_recruiter",
  "accounting_assistant",
  "compliance_contact",
] as const;

export type ExternalRoleType = (typeof EXTERNAL_ROLE_TYPES)[number];

export const EXTERNAL_ROLE_TYPE_LABELS: Record<ExternalRoleType, string> = {
  outsourced_hr_admin: "Outsourced HR Admin",
  outsourced_recruiter: "Outsourced Recruiter",
  accounting_assistant: "Accounting Assistant",
  compliance_contact: "Compliance Contact",
};

/** Default built-in tenant role backing each external user type. */
export const EXTERNAL_ROLE_DEFAULT_TENANT_ROLE: Record<ExternalRoleType, string> = {
  outsourced_hr_admin: "hr",
  outsourced_recruiter: "recruiter",
  accounting_assistant: "finance",
  compliance_contact: "support",
};

export const EXTERNAL_SCOPE_TYPES = [
  "department",
  "location",
  "job",
  "profession",
] as const;

export type ExternalScopeType = (typeof EXTERNAL_SCOPE_TYPES)[number];

export type ExternalScopeEntry = {
  scopeType: ExternalScopeType;
  scopeValue: string;
  scopeLabel?: string | null;
};

export type ExternalUserAccess =
  | { isExternal: false }
  | {
      isExternal: true;
      expired: boolean;
      externalRoleType: ExternalRoleType | null;
      firmName: string | null;
      accessExpiresAt: string | null;
      scopes: ExternalScopeEntry[];
      departments: string[];
      locations: string[];
      jobIds: string[];
      professionIds: string[];
    };

export function isExternalRoleType(value: unknown): value is ExternalRoleType {
  return (EXTERNAL_ROLE_TYPES as readonly string[]).includes(String(value ?? "").trim());
}

export function isExternalScopeType(value: unknown): value is ExternalScopeType {
  return (EXTERNAL_SCOPE_TYPES as readonly string[]).includes(String(value ?? "").trim());
}

export function isExternalAccessExpired(accessExpiresAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!accessExpiresAt) return false;
  const ms = Date.parse(accessExpiresAt);
  return Number.isFinite(ms) && ms <= nowMs;
}

export function normalizeExternalScopesInput(
  raw: unknown,
  options?: { isSmb?: boolean }
): { scopes: ExternalScopeEntry[] } | { error: string } {
  if (raw === undefined || raw === null) return { scopes: [] };
  if (!Array.isArray(raw)) return { error: "External user scopes must be a list." };
  if (raw.length > 100) return { error: "Too many scopes assigned (max 100)." };

  const scopes: ExternalScopeEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") return { error: "Invalid scope entry." };
    const record = item as Record<string, unknown>;
    const rawType = typeof record.scopeType === "string" ? record.scopeType.trim().toLowerCase() : "";
    if (rawType === "client" && options?.isSmb) {
      return { error: "Client scope is not available in SMB Edition." };
    }
    if (!isExternalScopeType(rawType)) {
      return { error: "Scopes must be department, location, job, or profession." };
    }
    const rawValue = typeof record.scopeValue === "string" ? record.scopeValue.trim() : "";
    if (!rawValue || rawValue.length > 200) {
      return { error: "Each scope requires a valid value." };
    }
    const dedupeKey = `${rawType}:${rawValue.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const label = typeof record.scopeLabel === "string" ? record.scopeLabel.trim().slice(0, 200) : null;
    scopes.push({
      scopeType: rawType,
      scopeValue: rawValue,
      scopeLabel: label || null,
    });
  }

  return { scopes };
}

export function normalizeAccessExpiresAt(raw: unknown): { value: string | null } | { error: string } {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  if (typeof raw !== "string") return { error: "Invalid access end date." };
  const trimmed = raw.trim();
  if (!trimmed) return { value: null };
  // Accept YYYY-MM-DD (interpreted as end of that UTC day) or full ISO timestamp.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T23:59:59.999Z` : trimmed;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { error: "Enter a valid access end date." };
  return { value: new Date(ms).toISOString() };
}

function isMissingExternalSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = String(error.message ?? "");
  return (
    code === "42703" ||
    code === "42P01" ||
    code === "PGRST205" ||
    /user_category|external_user_scopes|external_role_type|access_expires_at/i.test(message)
  );
}

/**
 * Resolve external-user classification, expiration, and scopes for a tenant member.
 * Internal users (and Staffing tenants without external users) return `{ isExternal: false }`.
 */
export async function resolveExternalUserAccess(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string
): Promise<ExternalUserAccess> {
  const { data: roleRow, error: roleError } = await supabase
    .from("user_roles")
    .select("user_category, external_role_type, external_firm_name, access_expires_at, is_active")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .maybeSingle();

  if (roleError) {
    if (isMissingExternalSchemaError(roleError)) return { isExternal: false };
    throw roleError;
  }

  const row = roleRow as {
    user_category?: string | null;
    external_role_type?: string | null;
    external_firm_name?: string | null;
    access_expires_at?: string | null;
    is_active?: boolean | null;
  } | null;

  if (!row || row.user_category !== "external") {
    return { isExternal: false };
  }

  const expired = row.is_active === false || isExternalAccessExpired(row.access_expires_at);
  const { data: scopeRows, error: scopeError } = await supabase
    .from("external_user_scopes")
    .select("scope_type, scope_value, scope_label")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId);

  if (scopeError && !isMissingExternalSchemaError(scopeError)) {
    throw scopeError;
  }

  const scopes: ExternalScopeEntry[] = ((scopeRows ?? []) as Array<{
    scope_type?: string | null;
    scope_value?: string | null;
    scope_label?: string | null;
  }>)
    .filter((s) => isExternalScopeType(s.scope_type) && Boolean(s.scope_value?.trim()))
    .map((s) => ({
      scopeType: s.scope_type as ExternalScopeType,
      scopeValue: String(s.scope_value).trim(),
      scopeLabel: s.scope_label?.trim() || null,
    }));

  const departments = scopes.filter((s) => s.scopeType === "department").map((s) => s.scopeValue);
  const locations = scopes.filter((s) => s.scopeType === "location").map((s) => s.scopeValue);
  const jobIds = scopes.filter((s) => s.scopeType === "job").map((s) => s.scopeValue);
  const professionIds = scopes.filter((s) => s.scopeType === "profession").map((s) => s.scopeValue);

  return {
    isExternal: true,
    expired,
    externalRoleType: isExternalRoleType(row.external_role_type) ? row.external_role_type : null,
    firmName: row.external_firm_name?.trim() || null,
    accessExpiresAt: row.access_expires_at ?? null,
    scopes,
    departments,
    locations,
    jobIds,
    professionIds,
  };
}

function norm(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hasAnyScope(access: Extract<ExternalUserAccess, { isExternal: true }>): boolean {
  return (
    access.departments.length > 0 ||
    access.locations.length > 0 ||
    access.jobIds.length > 0 ||
    access.professionIds.length > 0
  );
}

function matchesLocation(candidateLocation: string, scopedLocations: string[]): boolean {
  const loc = norm(candidateLocation);
  if (!loc) return false;
  return scopedLocations.some((s) => {
    const target = norm(s);
    return Boolean(target) && (loc === target || loc.includes(target) || target.includes(loc));
  });
}

function matchesDepartment(value: unknown, label: unknown, scopedDepartments: string[]): boolean {
  const v = norm(value);
  const l = norm(label);
  return scopedDepartments.some((s) => {
    const target = norm(s);
    return Boolean(target) && (v === target || l === target);
  });
}

export function matchesExternalJobScope(
  access: ExternalUserAccess,
  job: {
    id?: string | null;
    department?: string | null;
    department_id?: string | null;
    location?: string | null;
    profession_id?: string | null;
  }
): boolean {
  if (!access.isExternal) return true;
  if (access.expired || !hasAnyScope(access)) return false;

  if (job.id && access.jobIds.some((id) => norm(id) === norm(job.id))) return true;
  if (job.profession_id && access.professionIds.some((id) => norm(id) === norm(job.profession_id))) return true;
  if (matchesDepartment(job.department_id, job.department, access.departments)) return true;
  if (job.location && matchesLocation(job.location, access.locations)) return true;
  return false;
}

export function matchesExternalWorkerScope(
  access: ExternalUserAccess,
  record: {
    department?: string | null;
    department_id?: string | null;
    location?: string | null;
    job_requisition_id?: string | null;
    jobId?: string | null;
    profession_id?: string | null;
  }
): boolean {
  if (!access.isExternal) return true;
  if (access.expired || !hasAnyScope(access)) return false;

  const jobId = record.job_requisition_id ?? record.jobId ?? null;
  if (jobId && access.jobIds.some((id) => norm(id) === norm(jobId))) return true;
  if (record.profession_id && access.professionIds.some((id) => norm(id) === norm(record.profession_id))) {
    return true;
  }
  if (matchesDepartment(record.department_id, record.department, access.departments)) return true;
  if (record.location && matchesLocation(record.location, access.locations)) return true;
  return false;
}

export async function replaceExternalUserScopes(
  supabase: SupabaseClient,
  params: {
    tenantId: string;
    userId: string;
    actorUserId: string;
    scopes: ExternalScopeEntry[];
  }
): Promise<void> {
  const { error: delError } = await supabase
    .from("external_user_scopes")
    .delete()
    .eq("tenant_id", params.tenantId)
    .eq("user_id", params.userId);
  if (delError) {
    if (isMissingExternalSchemaError(delError)) return;
    throw delError;
  }

  if (params.scopes.length === 0) return;
  const { error: insError } = await supabase.from("external_user_scopes").insert(
    params.scopes.map((s) => ({
      tenant_id: params.tenantId,
      user_id: params.userId,
      scope_type: s.scopeType,
      scope_value: s.scopeValue,
      scope_label: s.scopeLabel ?? null,
      created_by: params.actorUserId,
    }))
  );
  if (insError && !isMissingExternalSchemaError(insError)) {
    throw insError;
  }
}

export async function recordExternalUserAudit(
  _supabase: SupabaseClient,
  params: {
    tenantId: string;
    actorUserId: string;
    action: string;
    entityType: string;
    entityId?: string | null;
    access: Extract<ExternalUserAccess, { isExternal: true }>;
    details?: Record<string, unknown>;
    request?: Request;
  }
): Promise<void> {
  try {
    await writeActivityLog({
      actorUserId: params.actorUserId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? null,
      tenantId: params.tenantId,
      metadata: {
        tenant_id: params.tenantId,
        external_user: true,
        external_role_type: params.access.externalRoleType,
        external_firm_name: params.access.firmName,
        ...(params.details ?? {}),
      },
      request: params.request,
    });
  } catch {
    /* Non-blocking audit trail */
  }
}
