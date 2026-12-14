import { isPersonNameTooLong, personNameTooLongMessage } from "@/lib/person-name";
import { normalizeTenantEmail } from "@/lib/tenant/tenant-email-uniqueness";
import { matchStaffRole, type StaffRole } from "@/lib/admin/staff-roles";
import {
  staffStatusLabel,
  type InviteStaffInput,
  type StaffAccountStatus,
  type StaffDirectoryRow,
} from "@/lib/admin/staff-directory-types";
import {
  EXTERNAL_ROLE_DEFAULT_TENANT_ROLE,
  isExternalRoleType,
  normalizeAccessExpiresAt,
  normalizeExternalScopesInput,
  type ExternalRoleType,
  type ExternalScopeEntry,
} from "@/lib/auth/external-users";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Invites must send a set-password link unless the person already has a working login
 * and the admin explicitly skipped password setup. Having a users row is not enough:
 * earlier invites created auth users with an unusable password and no last_login.
 */
export function staffInviteNeedsPasswordSetup(params: {
  existingUserId: string | null;
  existingProfile: {
    must_change_password?: boolean | null;
    last_login?: string | null;
  } | null;
  requirePasswordChange?: boolean;
}): boolean {
  if (!params.existingUserId) return true;
  if (params.existingProfile?.must_change_password === true) return true;
  if (!params.existingProfile?.last_login) return true;
  return params.requirePasswordChange === true;
}

export function validateInviteStaffInput(
  input: {
    firstName?: unknown;
    lastName?: unknown;
    email?: unknown;
    role?: unknown;
    requirePasswordChange?: unknown;
    userCategory?: unknown;
    externalRoleType?: unknown;
    externalFirmName?: unknown;
    accessExpiresAt?: unknown;
    externalScopes?: unknown;
  },
  roles: StaffRole[],
  options?: { isSmb?: boolean }
): InviteStaffInput | { error: string } {
  const firstName = typeof input.firstName === "string" ? input.firstName.trim() : "";
  const lastName = typeof input.lastName === "string" ? input.lastName.trim() : "";
  const email = normalizeTenantEmail(typeof input.email === "string" ? input.email : "");
  const isExternal = input.userCategory === "external";

  let externalRoleType: ExternalRoleType | null = null;
  let externalFirmName: string | null = null;
  let accessExpiresAt: string | null = null;
  let externalScopes: ExternalScopeEntry[] = [];

  if (isExternal) {
    if (!isExternalRoleType(input.externalRoleType)) {
      return { error: "Select an external user role type." };
    }
    externalRoleType = input.externalRoleType;
    const firmRaw = typeof input.externalFirmName === "string" ? input.externalFirmName.trim() : "";
    if (!firmRaw) {
      return { error: "Enter the external firm or partner organization name." };
    }
    if (firmRaw.length > 150) {
      return { error: "External firm name is too long (max 150 characters)." };
    }
    externalFirmName = firmRaw;

    const expResult = normalizeAccessExpiresAt(input.accessExpiresAt);
    if ("error" in expResult) return { error: expResult.error };
    accessExpiresAt = expResult.value;

    const scopesResult = normalizeExternalScopesInput(input.externalScopes, { isSmb: options?.isSmb });
    if ("error" in scopesResult) return { error: scopesResult.error };
    if (scopesResult.scopes.length === 0) {
      return { error: "Assign at least one department, location, job, or profession scope for an external user." };
    }
    externalScopes = scopesResult.scopes;
  }

  const fallbackRole = externalRoleType ? EXTERNAL_ROLE_DEFAULT_TENANT_ROLE[externalRoleType] : "recruiter";
  const roleRaw = typeof input.role === "string" && input.role.trim() ? input.role : fallbackRole;
  const role = matchStaffRole(roleRaw, roles);

  if (!firstName) return { error: "First name is required." };
  if (isPersonNameTooLong(firstName)) return { error: personNameTooLongMessage("First name") };
  if (!lastName) return { error: "Last name is required." };
  if (isPersonNameTooLong(lastName)) return { error: personNameTooLongMessage("Last name") };
  if (!email.includes("@") || !EMAIL_RE.test(email)) {
    return { error: "Enter a valid email address." };
  }
  if (email.length > 254) return { error: "Email address is too long." };
  if (!role?.isStaff || !role.isAssignable) {
    return { error: "Choose a role from the list." };
  }
  if (isExternal && role.isAdmin) {
    return { error: "External users cannot be assigned organization admin roles." };
  }

  return {
    firstName,
    lastName,
    email,
    role: role.key,
    requirePasswordChange: input.requirePasswordChange !== false,
    ...(isExternal
      ? {
          userCategory: "external" as const,
          externalRoleType,
          externalFirmName,
          accessExpiresAt,
          externalScopes,
        }
      : {}),
  };
}

/** First/last name only — used when editing an invited or existing staff member. */
export function validateStaffNameInput(input: {
  firstName?: unknown;
  lastName?: unknown;
}): { firstName: string; lastName: string } | { error: string } {
  const firstName = typeof input.firstName === "string" ? input.firstName.trim() : "";
  const lastName = typeof input.lastName === "string" ? input.lastName.trim() : "";

  if (!firstName) return { error: "First name is required." };
  if (isPersonNameTooLong(firstName)) return { error: personNameTooLongMessage("First name") };
  if (!lastName) return { error: "Last name is required." };
  if (isPersonNameTooLong(lastName)) return { error: personNameTooLongMessage("Last name") };

  return { firstName, lastName };
}

export function deriveInvitationStatus(params: {
  status: string;
  expiresAt: string | null;
  nowMs?: number;
}): StaffAccountStatus {
  const now = params.nowMs ?? Date.now();
  if (params.status === "failed") return "failed";
  if (params.status === "revoked") return "expired";
  if (params.status === "accepted") return "active";
  if (params.status === "expired") return "expired";
  if (params.expiresAt) {
    const expires = Date.parse(params.expiresAt);
    if (Number.isFinite(expires) && expires <= now) return "expired";
  }
  return "pending";
}

export function deriveMemberStatus(params: {
  membershipActive: boolean;
  mustChangePassword: boolean;
  invitationStatus: StaffAccountStatus | null;
}): StaffAccountStatus {
  if (!params.membershipActive) return "suspended";
  if (params.invitationStatus === "failed") return "failed";
  if (params.invitationStatus === "expired") return "expired";
  if (params.mustChangePassword || params.invitationStatus === "pending") return "pending";
  return "active";
}

export function displayName(firstName: string | null | undefined, lastName: string | null | undefined, email: string): string {
  const full = [firstName, lastName].filter(Boolean).join(" ").trim();
  return full || email;
}

export function toDirectoryMemberRow(params: {
  userId: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  dbRole: string | null;
  membershipActive: boolean;
  mustChangePassword: boolean;
  invitationId: string | null;
  invitationStatus: StaffAccountStatus | null;
  invitationDate: string | null;
  lastLogin: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  isSelf: boolean;
  isLastAdmin: boolean;
  roles: StaffRole[];
  userCategory?: "internal" | "external";
  externalRoleType?: ExternalRoleType | null;
  externalFirmName?: string | null;
  accessExpiresAt?: string | null;
  externalScopes?: ExternalScopeEntry[];
}): StaffDirectoryRow {
  const match = matchStaffRole(params.dbRole, params.roles);
  const role = match?.key ?? "recruiter";
  const isAdmin = match?.isAdmin === true;
  const status = deriveMemberStatus({
    membershipActive: params.membershipActive,
    mustChangePassword: params.mustChangePassword,
    invitationStatus: params.invitationStatus,
  });
  const canMutate = !params.isSelf;
  return {
    id: `member:${params.userId}`,
    kind: "member",
    userId: params.userId,
    invitationId: params.invitationId,
    firstName: params.firstName ?? "",
    lastName: params.lastName ?? "",
    name: displayName(params.firstName, params.lastName, params.email),
    email: params.email,
    role,
    roleLabel: match?.label ?? "Recruiter",
    status,
    statusLabel: staffStatusLabel(status),
    invitationDate: params.invitationDate,
    lastLogin: params.lastLogin,
    createdByUserId: params.createdByUserId,
    createdByName: params.createdByName,
    canResend:
      canMutate &&
      Boolean(params.invitationId) &&
      (status === "pending" ||
        status === "expired" ||
        status === "failed" ||
        !params.lastLogin),
    canEditName: canMutate,
    canChangeRole: canMutate && !(params.isLastAdmin && isAdmin),
    canSuspend: canMutate && status !== "suspended",
    canReactivate: canMutate && status === "suspended",
    canRemove: canMutate && !(params.isLastAdmin && isAdmin),
    userCategory: params.userCategory === "external" ? "external" : "internal",
    externalRoleType: params.externalRoleType ?? null,
    externalFirmName: params.externalFirmName ?? null,
    accessExpiresAt: params.accessExpiresAt ?? null,
    externalScopes: params.externalScopes ?? [],
  };
}

export function toDirectoryInvitationRow(params: {
  invitationId: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  dbRole: string | null;
  invitationStatus: StaffAccountStatus;
  invitationDate: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  roles: StaffRole[];
  userCategory?: "internal" | "external";
  externalRoleType?: ExternalRoleType | null;
  externalFirmName?: string | null;
  accessExpiresAt?: string | null;
  externalScopes?: ExternalScopeEntry[];
}): StaffDirectoryRow {
  const match = matchStaffRole(params.dbRole, params.roles);
  const role = match?.key ?? "recruiter";
  const status = params.invitationStatus;
  return {
    id: `invitation:${params.invitationId}`,
    kind: "invitation",
    userId: null,
    invitationId: params.invitationId,
    firstName: params.firstName ?? "",
    lastName: params.lastName ?? "",
    name: displayName(params.firstName, params.lastName, params.email),
    email: params.email,
    role,
    roleLabel: match?.label ?? "Recruiter",
    status,
    statusLabel: staffStatusLabel(status),
    invitationDate: params.invitationDate,
    lastLogin: null,
    createdByUserId: params.createdByUserId,
    createdByName: params.createdByName,
    canResend: status === "pending" || status === "expired" || status === "failed",
    canEditName: true,
    canChangeRole: status === "pending" || status === "expired" || status === "failed",
    canSuspend: false,
    canReactivate: false,
    canRemove: true,
    userCategory: params.userCategory === "external" ? "external" : "internal",
    externalRoleType: params.externalRoleType ?? null,
    externalFirmName: params.externalFirmName ?? null,
    accessExpiresAt: params.accessExpiresAt ?? null,
    externalScopes: params.externalScopes ?? [],
  };
}

const SENSITIVE_AUDIT_KEYS = [
  "password",
  "temporary_password",
  "temp_password",
  "token",
  "token_hash",
  "hashed_token",
  "action_link",
  "recovery_link",
  "invitation_token",
  "session",
  "access_token",
  "refresh_token",
  "service_role",
  "service_key",
];

export function sanitizeStaffAuditMetadata(
  metadata: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!metadata) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    const lowered = key.toLowerCase();
    if (SENSITIVE_AUDIT_KEYS.some((blocked) => lowered.includes(blocked))) continue;
    if (typeof value === "string" && /token|password|secret|bearer/i.test(value) && value.length > 20) {
      continue;
    }
    out[key] = value;
  }
  return out;
}

export function invitationExpiryHours(): number {
  const raw = Number(process.env.STAFF_INVITE_TTL_HOURS);
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 24 * 14) : 72;
}
