import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Edition } from "@/lib/tenant/edition-features";
import { getTenantCategory } from "@/lib/tenant/tenant-category";
import { HIRE_STAGE_BY_STEP_KEY } from "@/lib/onboarding/hire-stage-catalog";
import { isRnrEmploymentType } from "@/lib/jobs/employment-type";

export const EDITION_GATED_DETAIL = "Not available in your edition";
export const EDITION_GATED_CODE = "EDITION_GATED";

const STAFFING_ONLY_PAGE_PREFIXES = [
  "/admin_recruiter/clients",
  "/admin_recruiter/dashboard/overview/financial-analytics",
] as const;

const STAFFING_ONLY_API_PREFIXES = [
  "/api/admin/clients",
  "/api/admin/facility-portal",
] as const;

const STAFFING_ONLY_API_PATTERNS = [
  /^\/api\/admin\/job-applications\/[^/]+\/msp-submission(?:\/|$)/,
  /^\/api\/admin\/job-applications\/[^/]+\/match-analysis\/submission-resume(?:\/|$)/,
] as const;

function normalizePath(pathname: string): string {
  const path = pathname.split("?")[0]?.trim() || "/";
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** True when a route or API endpoint belongs exclusively to Staffing Edition. */
export function isStaffingOnlyPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  if (STAFFING_ONLY_PAGE_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) {
    return true;
  }
  if (STAFFING_ONLY_API_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) {
    return true;
  }
  return STAFFING_ONLY_API_PATTERNS.some((pattern) => pattern.test(path));
}

export async function getTenantEdition(
  supabase: SupabaseClient,
  tenantId: string
): Promise<Edition> {
  const category = await getTenantCategory(supabase, tenantId);
  return category === "SMB" ? "smb" : "staffing";
}

export async function isSmbTenant(
  supabase: SupabaseClient,
  tenantId: string
): Promise<boolean> {
  return (await getTenantEdition(supabase, tenantId)) === "smb";
}

export function smbEditionDeniedResponse(
  detail: string = EDITION_GATED_DETAIL
): NextResponse {
  return NextResponse.json(
    { error: detail, detail, code: EDITION_GATED_CODE },
    { status: 403 }
  );
}

/** Require Staffing Edition for Staffing-only route handlers. Returns 403 response for SMB. */
export async function requireStaffingEdition(
  supabase: SupabaseClient,
  tenantId: string,
  detail: string = EDITION_GATED_DETAIL
): Promise<NextResponse | null> {
  if (await isSmbTenant(supabase, tenantId)) {
    return smbEditionDeniedResponse(detail);
  }
  return null;
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function hasPositiveNumber(value: unknown): boolean {
  if (value === null || value === undefined || value === "") return false;
  const num = Number(value);
  return Number.isFinite(num);
}

/** Validate that an SMB job create/update/import payload does not set Staffing-only MSP/Client/EOR fields. */
export function findSmbJobPayloadViolation(input: {
  sourceType?: unknown;
  placementType?: unknown;
  employmentType?: unknown;
  eorType?: unknown;
  mspClient?: unknown;
  mspName?: unknown;
  externalRequisitionId?: unknown;
  sourceJobTitle?: unknown;
  sourceJobUrl?: unknown;
  sourceJobDetails?: unknown;
  billRate?: unknown;
  commissionPercent?: unknown;
  commissionFixedAmount?: unknown;
}): string | null {
  const sourceType = cleanText(input.sourceType).toLowerCase();
  if (sourceType === "msp") {
    return "MSP-sourced jobs are not available in SMB Edition.";
  }

  const placementType = cleanText(input.placementType).toLowerCase();
  if (placementType && placementType !== "internal") {
    return "MSP placement types are not available in SMB Edition.";
  }

  // FSD P12 / J9: EOR and RnR worker types are Staffing-only. W2 and 1099 stay allowed.
  const employmentType = cleanText(input.employmentType);
  if (isRnrEmploymentType(employmentType) || employmentType.toUpperCase() === "EOR") {
    return "Recruit and Release (RnR) and EOR jobs are not available in SMB Edition.";
  }

  const eorType = cleanText(input.eorType).toLowerCase();
  if (eorType === "msp") {
    return "MSP Employer of Record is not available in SMB Edition.";
  }

  // `isEmployerOnRecord` / `employerOfRecord` back the hidden "Are you the employer on record?"
  // question. An SMB company is always its own employer, so the server sets them (FSD §1.6)
  // instead of rejecting saved jobs that carry the column default. Staffing EOR is gated above.

  if (cleanText(input.mspClient) || cleanText(input.mspName)) {
    return "Client and MSP fields are not available in SMB Edition.";
  }

  if (
    cleanText(input.externalRequisitionId) ||
    cleanText(input.sourceJobTitle) ||
    cleanText(input.sourceJobUrl) ||
    cleanText(input.sourceJobDetails)
  ) {
    return "MSP source job fields are not available in SMB Edition.";
  }

  if (
    hasPositiveNumber(input.billRate) ||
    hasPositiveNumber(input.commissionPercent) ||
    hasPositiveNumber(input.commissionFixedAmount)
  ) {
    return "Bill rate and MSP commission fields are not available in SMB Edition.";
  }

  return null;
}

const SMB_STRIPPED_JOB_KEYS = [
  "msp_name",
  "msp_client",
  "msp_client_name",
  "external_requisition_id",
  "external_req_id",
  "source_job_title",
  "source_job_url",
  "source_job_details",
  "bill_rate",
  "commission_percent",
  "commission_fixed_amount",
  "eor_type",
  "employer_of_record",
  "is_employer_on_record",
  "mspName",
  "mspClient",
  "mspClientName",
  "externalRequisitionId",
  "sourceJobTitle",
  "sourceJobUrl",
  "sourceJobDetails",
  "billRate",
  "commissionPercent",
  "commissionFixedAmount",
  "eorType",
  "employerOfRecord",
  "isEmployerOnRecord",
] as const;

/** Redact Staffing-only MSP, client, EOR, and bill-rate fields from job payloads for SMB. */
export function redactStaffingJobFields<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const key of SMB_STRIPPED_JOB_KEYS) {
    if (key in copy) {
      copy[key] = null;
    }
  }
  if ("source_type" in copy) copy.source_type = "Internal";
  if ("sourceType" in copy) copy.sourceType = "Internal";
  if ("placement_type" in copy) copy.placement_type = "Internal";
  if ("placementType" in copy) copy.placementType = "Internal";
  return copy as T;
}

const SMB_STRIPPED_WORKER_KEYS = [
  "bill_rate",
  "billRate",
  "client",
  "client_id",
  "clientId",
  "client_name",
  "clientName",
  "assignment_start_date",
  "assignmentStartDate",
  "assignment_end_date",
  "assignmentEndDate",
] as const;

/** Redact Staffing-only client, assignment, and bill-rate fields from worker/candidate payloads for SMB. */
export function redactStaffingWorkerFields<T extends Record<string, unknown>>(row: T): T {
  const copy: Record<string, unknown> = { ...row };
  for (const key of SMB_STRIPPED_WORKER_KEYS) {
    if (key in copy) {
      copy[key] = null;
    }
  }
  return copy as T;
}

/** True when a job or worker row represents a Staffing-only EOR / RnR / MSP record. */
export function isStaffingOnlyRecordForSmb(row: {
  employment_type?: unknown;
  employmentType?: unknown;
  worker_type?: unknown;
  workerType?: unknown;
  placement_type?: unknown;
  placementType?: unknown;
  source_type?: unknown;
  sourceType?: unknown;
  msp_name?: unknown;
  mspName?: unknown;
  msp_client?: unknown;
  mspClient?: unknown;
  source_job_id?: unknown;
  sourceJobId?: unknown;
  external_requisition_id?: unknown;
  externalRequisitionId?: unknown;
}): boolean {
  const emp = cleanText(row.employment_type ?? row.employmentType);
  if (isRnrEmploymentType(emp) || emp.toUpperCase() === "EOR") return true;
  const workerType = cleanText(row.worker_type ?? row.workerType).toLowerCase();
  if (workerType === "eor" || workerType === "rnr" || workerType === "contract") return true;
  const placement = cleanText(row.placement_type ?? row.placementType).toLowerCase();
  if (placement === "recruit_and_release" || placement === "recruit_and_eor") return true;
  const sourceType = cleanText(row.source_type ?? row.sourceType).toLowerCase();
  if (sourceType === "msp" || sourceType === "vms" || sourceType === "client_submission") return true;
  if (
    Boolean(cleanText(row.msp_name ?? row.mspName)) ||
    Boolean(cleanText(row.msp_client ?? row.mspClient)) ||
    Boolean(cleanText(row.source_job_id ?? row.sourceJobId)) ||
    Boolean(cleanText(row.external_requisition_id ?? row.externalRequisitionId))
  ) {
    return true;
  }
  return false;
}

/** Onboarding builder library stage that is Staffing-only: MSP / client submission (SMB FSD P2). */
const STAFFING_ONLY_LIBRARY_CATEGORY_IDS: ReadonlySet<string> = new Set(["submission"]);

/** Hire stage of the Staffing-only submission steps, wherever a tenant files them. */
const STAFFING_ONLY_HIRE_STAGES: ReadonlySet<string> = new Set(["Submission"]);

/**
 * Remove Staffing-only stages and steps from the onboarding builder's step library for SMB.
 * Drops the whole Submission category (so no empty stage header remains) and any Submission
 * step a tenant filed under another category. Staffing callers must not use this.
 */
export function removeStaffingOnlyLibrarySteps<
  T extends { id: string; steps: ReadonlyArray<{ id: string }> },
>(categories: readonly T[]): T[] {
  return categories.flatMap((category) => {
    if (STAFFING_ONLY_LIBRARY_CATEGORY_IDS.has(category.id)) return [];
    const steps = category.steps.filter(
      (step) => !STAFFING_ONLY_HIRE_STAGES.has(HIRE_STAGE_BY_STEP_KEY[step.id] ?? "")
    );
    if (steps.length === category.steps.length) return [category];
    // Only drop a category this filter emptied; already-empty stages stay as they are.
    return steps.length > 0 ? [{ ...category, steps }] : [];
  });
}
