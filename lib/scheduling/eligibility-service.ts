import type { SupabaseClient } from "@supabase/supabase-js";
import { easternDateString } from "@/lib/datetime/eastern";
import type {
  EmployeeCredentialSummary,
  EmployeeQualificationSummary,
  EmployeeScheduleEmployee,
  EmployeeScheduleShift,
  PositionRequiredCredential,
  WorkerQualificationRecord,
} from "@/lib/scheduling/employee-schedule";
import { positionAbbreviation } from "@/lib/scheduling/schedule-coverage";

export function isSchedulingRelationMissing(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown; details?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  if (code === "42P01" || code === "42703" || code === "PGRST204" || code === "PGRST205") return true;
  const message = `${String(record.message ?? "")} ${String(record.details ?? "")}`.toLowerCase();
  return (
    (message.includes("does not exist") &&
      (message.includes("relation") || message.includes("column"))) ||
    message.includes("could not find the table") ||
    message.includes("schema cache")
  );
}

export type WorkerEligibilityEvaluation = {
  qualificationStatus: "cleared" | "missing" | "pending" | "revoked" | "unconfigured";
  qualificationOk: boolean;
  qualificationLabel: string;
  requiredCredentials: string[];
  missingCredentials: string[];
  expiredCredentials: string[];
  credentialOk: boolean;
  credentialLabel: string;
  requiresOverride: boolean;
};

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function positionTitlesMatch(a: string, b: string): boolean {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return false;
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) return true;
  return positionAbbreviation(a) === positionAbbreviation(b);
}

function workerHasCredential(approvedNames: ReadonlyArray<string>, requiredName: string): boolean {
  const req = normalizeText(requiredName);
  if (!req) return true;
  return approvedNames.some((owned) => {
    const cleanOwned = normalizeText(owned);
    return cleanOwned === req || cleanOwned.includes(req) || req.includes(cleanOwned);
  });
}

function workerHasExpiredCredential(expiredNames: ReadonlyArray<string>, requiredName: string): boolean {
  const req = normalizeText(requiredName);
  if (!req) return false;
  return expiredNames.some((owned) => {
    const cleanOwned = normalizeText(owned);
    return cleanOwned === req || cleanOwned.includes(req) || req.includes(cleanOwned);
  });
}

export function requiredCredentialsForShift(
  shift: Pick<EmployeeScheduleShift, "title" | "facilityId">,
  catalog: ReadonlyArray<PositionRequiredCredential>,
): PositionRequiredCredential[] {
  const out: PositionRequiredCredential[] = [];
  const seen = new Set<string>();
  for (const row of catalog) {
    if (row.facilityId && shift.facilityId && row.facilityId !== shift.facilityId) continue;
    if (row.facilityId && !shift.facilityId) continue;
    if (!positionTitlesMatch(shift.title, row.positionTitle)) continue;
    const key = normalizeText(row.credentialName);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

export function evaluateWorkerEligibilityForShift(input: {
  employee: Pick<EmployeeScheduleEmployee, "id" | "qualifications" | "credentials">;
  shift: Pick<EmployeeScheduleShift, "title" | "facilityId">;
  isSmb?: boolean;
  facilityClientId?: string | null;
  requiredCredentials?: ReadonlyArray<PositionRequiredCredential>;
  configuredTargetHasClearances?: boolean;
  requireApprovedCredentials?: boolean;
}): WorkerEligibilityEvaluation {
  const {
    employee,
    shift,
    isSmb = false,
    facilityClientId = null,
    requiredCredentials = [],
    configuredTargetHasClearances = false,
    requireApprovedCredentials = true,
  } = input;

  const quals = employee.qualifications;
  let qualificationStatus: WorkerEligibilityEvaluation["qualificationStatus"] = "unconfigured";
  let qualificationLabel = isSmb ? "Location training not set" : "Client clearance not set";

  const targetId = isSmb ? shift.facilityId : (facilityClientId || shift.facilityId);
  const usingFacility = Boolean(isSmb || (!facilityClientId && shift.facilityId));

  if (targetId && quals) {
    const clearedList = usingFacility ? quals.clearedFacilityIds : quals.clearedClientIds;
    const pendingList = usingFacility ? quals.pendingFacilityIds : quals.pendingClientIds;
    const revokedList = usingFacility ? quals.revokedFacilityIds : quals.revokedClientIds;

    if (revokedList.includes(targetId)) {
      qualificationStatus = "revoked";
      qualificationLabel = isSmb ? "Location training revoked" : "Client clearance revoked";
    } else if (clearedList.includes(targetId)) {
      qualificationStatus = "cleared";
      qualificationLabel = isSmb ? "Location trained" : "Client cleared";
    } else if (pendingList.includes(targetId)) {
      qualificationStatus = "pending";
      qualificationLabel = isSmb ? "Location training pending" : "Client clearance pending";
    } else if (configuredTargetHasClearances) {
      qualificationStatus = "missing";
      qualificationLabel = isSmb ? "Not trained at location" : "Not cleared for client";
    } else {
      qualificationStatus = "unconfigured";
      qualificationLabel = "Open pool";
    }
  } else if (!targetId) {
    qualificationStatus = "unconfigured";
    qualificationLabel = "Open pool";
  }

  const qualificationOk =
    qualificationStatus === "cleared" || qualificationStatus === "unconfigured";

  const matchedReqs = requiredCredentialsForShift(shift, requiredCredentials);
  const approvedNames = employee.credentials?.approvedNames ?? [];
  const expiredNames = employee.credentials?.expiredNames ?? [];
  const pendingNames = employee.credentials?.pendingNames ?? [];
  const missingCredentials: string[] = [];
  const expiredCredentials: string[] = [];

  for (const req of matchedReqs) {
    if (workerHasCredential(approvedNames, req.credentialName)) continue;
    if (workerHasExpiredCredential(expiredNames, req.credentialName)) {
      if (req.isMandatory) expiredCredentials.push(req.credentialName);
      continue;
    }
    if (req.isMandatory) {
      missingCredentials.push(req.credentialName);
    }
  }

  const mandatoryFailed = matchedReqs.some(
    (req) =>
      req.isMandatory &&
      !workerHasCredential(approvedNames, req.credentialName),
  );
  const credentialOk =
    !requireApprovedCredentials ||
    (missingCredentials.length === 0 && expiredCredentials.length === 0);
  const requiresOverride =
    (requireApprovedCredentials && mandatoryFailed) ||
    qualificationStatus === "revoked" ||
    qualificationStatus === "missing" ||
    qualificationStatus === "pending";

  let credentialLabel = "No credentials required";
  if (matchedReqs.length > 0) {
    if (credentialOk) {
      credentialLabel = `Verified (${matchedReqs.length})`;
    } else if (expiredCredentials.length > 0) {
      credentialLabel = `Expired: ${expiredCredentials.join(", ")}`;
    } else if (missingCredentials.length > 0) {
      credentialLabel = `Missing: ${missingCredentials.join(", ")}`;
    } else {
      const pendingRequired = matchedReqs
        .filter((req) => workerHasCredential(pendingNames, req.credentialName))
        .map((req) => req.credentialName);
      credentialLabel = pendingRequired.length
        ? `Pending: ${pendingRequired.join(", ")}`
        : `Verified (${matchedReqs.length})`;
    }
  }

  return {
    qualificationStatus,
    qualificationOk,
    qualificationLabel,
    requiredCredentials: matchedReqs.map((item) => item.credentialName),
    missingCredentials,
    expiredCredentials,
    credentialOk,
    credentialLabel,
    requiresOverride,
  };
}

export async function loadTenantSchedulingEligibilityData(
  supabase: SupabaseClient,
  tenantId: string,
  knownWorkerRows?: ReadonlyArray<{ id: string; candidate_id?: string | null }>,
): Promise<{
  qualifications: WorkerQualificationRecord[];
  requiredCredentials: PositionRequiredCredential[];
  qualificationsByWorkerId: Map<string, EmployeeQualificationSummary>;
  credentialsByWorkerId: Map<string, EmployeeCredentialSummary>;
}> {
  const [qualRes, reqCredRes, workersRes] = await Promise.all([
    supabase
      .from("worker_qualifications")
      .select("id, worker_id, client_id, facility_id, status, cleared_at, notes")
      .eq("tenant_id", tenantId),
    supabase
      .from("position_required_credentials")
      .select("id, facility_id, position_title, credential_name, is_mandatory")
      .eq("tenant_id", tenantId)
      .order("position_title", { ascending: true }),
    knownWorkerRows
      ? Promise.resolve({ data: knownWorkerRows, error: null })
      : supabase
          .from("workers")
          .select("id, candidate_id")
          .eq("tenant_id", tenantId),
  ]);

  const qualifications: WorkerQualificationRecord[] = [];
  if (!qualRes.error) {
    for (const row of (qualRes.data ?? []) as Array<{
      id: string;
      worker_id: string;
      client_id: string | null;
      facility_id: string | null;
      status: "cleared" | "pending" | "revoked";
      cleared_at: string | null;
      notes: string | null;
    }>) {
      qualifications.push({
        id: row.id,
        workerId: row.worker_id,
        clientId: row.client_id,
        facilityId: row.facility_id,
        status: row.status,
        clearedAt: row.cleared_at,
        notes: row.notes,
      });
    }
  } else if (!isSchedulingRelationMissing(qualRes.error)) {
    throw qualRes.error;
  }

  const requiredCredentials: PositionRequiredCredential[] = [];
  if (!reqCredRes.error) {
    for (const row of (reqCredRes.data ?? []) as Array<{
      id: string;
      facility_id: string | null;
      position_title: string;
      credential_name: string;
      is_mandatory: boolean;
    }>) {
      requiredCredentials.push({
        id: row.id,
        facilityId: row.facility_id,
        positionTitle: row.position_title,
        credentialName: row.credential_name,
        isMandatory: row.is_mandatory,
      });
    }
  } else if (!isSchedulingRelationMissing(reqCredRes.error)) {
    throw reqCredRes.error;
  }

  if (workersRes.error) throw workersRes.error;
  const workerIdsByCandidateId = new Map<string, string[]>();
  for (const w of (workersRes.data ?? []) as Array<{ id: string; candidate_id: string | null }>) {
    if (!w.candidate_id) continue;
    const list = workerIdsByCandidateId.get(w.candidate_id) ?? [];
    list.push(w.id);
    workerIdsByCandidateId.set(w.candidate_id, list);
  }

  const qualificationsByWorkerId = new Map<string, EmployeeQualificationSummary>();
  for (const q of qualifications) {
    const cur = qualificationsByWorkerId.get(q.workerId) ?? {
      clearedClientIds: [],
      pendingClientIds: [],
      revokedClientIds: [],
      clearedFacilityIds: [],
      pendingFacilityIds: [],
      revokedFacilityIds: [],
    };
    if (q.clientId) {
      if (q.status === "cleared" && !cur.clearedClientIds.includes(q.clientId)) cur.clearedClientIds.push(q.clientId);
      if (q.status === "pending" && !cur.pendingClientIds.includes(q.clientId)) cur.pendingClientIds.push(q.clientId);
      if (q.status === "revoked" && !cur.revokedClientIds.includes(q.clientId)) cur.revokedClientIds.push(q.clientId);
    }
    if (q.facilityId) {
      if (q.status === "cleared" && !cur.clearedFacilityIds.includes(q.facilityId)) cur.clearedFacilityIds.push(q.facilityId);
      if (q.status === "pending" && !cur.pendingFacilityIds.includes(q.facilityId)) cur.pendingFacilityIds.push(q.facilityId);
      if (q.status === "revoked" && !cur.revokedFacilityIds.includes(q.facilityId)) cur.revokedFacilityIds.push(q.facilityId);
    }
    qualificationsByWorkerId.set(q.workerId, cur);
  }

  const credentialsByWorkerId = new Map<string, EmployeeCredentialSummary>();
  const credRes = await supabase
    .from("worker_credentials")
    .select("worker_id, license_name, status, expiry_date")
    .eq("tenant_id", tenantId);

  if (!credRes.error) {
    const today = easternDateString(new Date());
    for (const row of (credRes.data ?? []) as Array<{
      worker_id: string;
      license_name: string | null;
      status: string | null;
      expiry_date: string | null;
    }>) {
      const name = row.license_name?.trim();
      if (!name) continue;
      const status = (row.status ?? "").trim().toLowerCase();
      const expiredByDate = Boolean(row.expiry_date && row.expiry_date.slice(0, 10) < today);
      const isExpired = status === "expired" || expiredByDate;
      const isApproved = (status === "approved" || status === "verified" || status === "active") && !isExpired;
      const mappedWorkerIds = workerIdsByCandidateId.get(row.worker_id) ?? [row.worker_id];

      for (const workerId of mappedWorkerIds) {
        const cur = credentialsByWorkerId.get(workerId) ?? {
          approvedNames: [],
          pendingNames: [],
          expiredNames: [],
        };
        if (isApproved && !cur.approvedNames.includes(name)) {
          cur.approvedNames.push(name);
        } else if (isExpired && !cur.expiredNames.includes(name)) {
          cur.expiredNames.push(name);
        } else if (!isApproved && !isExpired && !cur.pendingNames.includes(name)) {
          cur.pendingNames.push(name);
        }
        credentialsByWorkerId.set(workerId, cur);
      }
    }
  } else if (!isSchedulingRelationMissing(credRes.error)) {
    throw credRes.error;
  }

  return {
    qualifications,
    requiredCredentials,
    qualificationsByWorkerId,
    credentialsByWorkerId,
  };
}

export async function upsertWorkerQualification(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  input: {
    workerId: string;
    clientId?: string | null;
    facilityId?: string | null;
    status: "cleared" | "pending" | "revoked";
    notes?: string | null;
  },
): Promise<WorkerQualificationRecord> {
  const clientId = input.clientId?.trim() || null;
  const facilityId = input.facilityId?.trim() || null;
  if (!clientId && !facilityId) {
    throw new Error("Client or location is required for a qualification.");
  }

  let existingQuery = supabase
    .from("worker_qualifications")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("worker_id", input.workerId);
  if (facilityId) {
    existingQuery = existingQuery.eq("facility_id", facilityId);
  } else if (clientId) {
    existingQuery = existingQuery.eq("client_id", clientId).is("facility_id", null);
  }
  const existing = await existingQuery.maybeSingle();
  if (existing.error) {
    if (isSchedulingRelationMissing(existing.error)) {
      throw new Error("Worker qualifications table is not migrated on this database yet.");
    }
    throw existing.error;
  }

  const payload = {
    tenant_id: tenantId,
    worker_id: input.workerId,
    client_id: clientId,
    facility_id: facilityId,
    status: input.status,
    cleared_at: input.status === "cleared" ? new Date().toISOString() : null,
    cleared_by: userId,
    notes: input.notes?.trim() || null,
  };

  const result = existing.data?.id
    ? await supabase
        .from("worker_qualifications")
        .update(payload)
        .eq("tenant_id", tenantId)
        .eq("id", existing.data.id)
        .select("id, worker_id, client_id, facility_id, status, cleared_at, notes")
        .single()
    : await supabase
        .from("worker_qualifications")
        .insert(payload)
        .select("id, worker_id, client_id, facility_id, status, cleared_at, notes")
        .single();

  if (result.error) throw result.error;
  const row = result.data as {
    id: string;
    worker_id: string;
    client_id: string | null;
    facility_id: string | null;
    status: "cleared" | "pending" | "revoked";
    cleared_at: string | null;
    notes: string | null;
  };
  return {
    id: row.id,
    workerId: row.worker_id,
    clientId: row.client_id,
    facilityId: row.facility_id,
    status: row.status,
    clearedAt: row.cleared_at,
    notes: row.notes,
  };
}

export async function deleteWorkerQualification(
  supabase: SupabaseClient,
  tenantId: string,
  id: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("worker_qualifications")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (isSchedulingRelationMissing(error)) return false;
    throw error;
  }
  return Boolean(data?.id);
}

export async function upsertPositionRequiredCredential(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  input: {
    facilityId?: string | null;
    positionTitle: string;
    credentialName: string;
    isMandatory?: boolean;
  },
): Promise<PositionRequiredCredential> {
  const positionTitle = input.positionTitle.trim().slice(0, 120);
  const credentialName = input.credentialName.trim().slice(0, 160);
  const facilityId = input.facilityId?.trim() || null;
  if (!positionTitle || !credentialName) {
    throw new Error("Position title and credential name are required.");
  }

  let query = supabase
    .from("position_required_credentials")
    .select("id")
    .eq("tenant_id", tenantId)
    .ilike("position_title", positionTitle)
    .ilike("credential_name", credentialName);
  query = facilityId ? query.eq("facility_id", facilityId) : query.is("facility_id", null);

  const existing = await query.maybeSingle();
  if (existing.error) {
    if (isSchedulingRelationMissing(existing.error)) {
      throw new Error("Position required credentials table is not migrated on this database yet.");
    }
    throw existing.error;
  }

  const payload = {
    tenant_id: tenantId,
    facility_id: facilityId,
    position_title: positionTitle,
    credential_name: credentialName,
    is_mandatory: input.isMandatory !== false,
    created_by: userId,
  };

  const res = existing.data?.id
    ? await supabase
        .from("position_required_credentials")
        .update({ is_mandatory: payload.is_mandatory })
        .eq("tenant_id", tenantId)
        .eq("id", existing.data.id)
        .select("id, facility_id, position_title, credential_name, is_mandatory")
        .single()
    : await supabase
        .from("position_required_credentials")
        .insert(payload)
        .select("id, facility_id, position_title, credential_name, is_mandatory")
        .single();

  if (res.error) throw res.error;
  const row = res.data as {
    id: string;
    facility_id: string | null;
    position_title: string;
    credential_name: string;
    is_mandatory: boolean;
  };
  return {
    id: row.id,
    facilityId: row.facility_id,
    positionTitle: row.position_title,
    credentialName: row.credential_name,
    isMandatory: row.is_mandatory,
  };
}

export async function deletePositionRequiredCredential(
  supabase: SupabaseClient,
  tenantId: string,
  id: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("position_required_credentials")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (isSchedulingRelationMissing(error)) return false;
    throw error;
  }
  return Boolean(data?.id);
}

export async function recordCredentialOverrideAudit(
  supabase: SupabaseClient,
  tenantId: string,
  actorUserId: string | null | undefined,
  input: {
    shiftId: string;
    workerId: string;
    positionTitle: string;
    missingCredentials: string[];
    expiredCredentials: string[];
    qualificationStatus: string;
    reason: string | null;
  },
): Promise<void> {
  try {
    await supabase.from("analytics_audit_logs").insert({
      tenant_id: tenantId,
      actor_user_id: actorUserId ?? null,
      action: "schedule_credential_override",
      resource_type: "employee_schedule_shift",
      resource_id: input.shiftId,
      metadata: {
        workerId: input.workerId,
        positionTitle: input.positionTitle,
        missingCredentials: input.missingCredentials,
        expiredCredentials: input.expiredCredentials,
        qualificationStatus: input.qualificationStatus,
        reason: input.reason ?? "Admin override during scheduling",
      },
    });
  } catch (err) {
    console.warn("[scheduling] Failed to write credential override audit log", err);
  }
}
