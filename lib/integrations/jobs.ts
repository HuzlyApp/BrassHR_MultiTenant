import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeJobDescriptionInput } from "@/lib/jobs/generate-job-description/sanitize-html";
import { normalizeJobFormLocationForStorage } from "@/lib/location/city-state";
import { jobRowToInput, saveJobRequisition } from "@/lib/jobs/service";
import {
  EMPLOYMENT_TYPES,
  PLACEMENT_TYPES,
  SOURCE_TYPES,
  type EmploymentType,
  type FieldErrors,
  type JobRequisitionInput,
  type PlacementType,
  type SourceType,
} from "@/lib/jobs/types";
import { JobValidationError } from "@/lib/jobs/types";
import { jobRequisitionInputSchema, jobTitleValidationError } from "@/lib/jobs/validation";
import { isUuid } from "@/lib/validation/uuid";
import { hasUnsupportedInboundSearchSyntax, validateInboundSearchText } from "@/lib/integrations/http";
import { locationFromFreeText } from "@/lib/service-area/normalize";
import { isRemoteJobLocationType } from "@/lib/service-area/location-type";

export type InboundCreateJobBody = Record<string, unknown>;

export type InboundJobSummary = {
  id: string;
  external_req_id: string | null;
  title: string;
  status: string;
  created_at?: string;
  created?: boolean;
};

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizeSourceType(value: unknown): SourceType | null {
  const raw = asString(value);
  if (!raw) return null;
  const match = SOURCE_TYPES.find((item) => item.toLowerCase() === raw.toLowerCase());
  return match ?? null;
}

function normalizePlacementType(value: unknown): PlacementType | null {
  const raw = asString(value);
  if (!raw) return null;
  const normalized = raw.replace(/\s+/g, "_");
  const match = PLACEMENT_TYPES.find(
    (item) => item.toLowerCase() === normalized.toLowerCase()
  );
  return match ?? null;
}

function normalizeEmploymentType(value: unknown): EmploymentType | null {
  const raw = asString(value);
  if (!raw) return null;
  const match = EMPLOYMENT_TYPES.find((item) => item.toLowerCase() === raw.toLowerCase());
  return match ?? null;
}

/**
 * Jobs are stored with their title trimmed and their location passed through
 * `normalizeJobFormLocationForStorage` (e.g. "Austin, TX 78701" -> "Austin, Texas").
 * An identical retry submits the raw, un-normalized values again, so comparing
 * them against the already-normalized stored values byte-for-byte produced a
 * false CONFLICT (BUG-505). Normalize both sides the same way before comparing.
 */
function normalizeTitleForCompare(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.toLowerCase() : null;
}

function normalizeLocationForCompare(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  const normalized = normalizeJobFormLocationForStorage(value).location ?? value.trim();
  return normalized.toLowerCase();
}

function normalizeStatus(value: unknown): "draft" | "open" {
  const raw = asString(value)?.toLowerCase();
  // Omit status → draft. Publish only when callers send open/published (BUG-518).
  if (!raw) return "draft";
  if (raw === "draft") return "draft";
  if (raw === "open" || raw === "published") return "open";
  throw new JobValidationError("status must be draft, open, or published", {}, "VALIDATION_ERROR");
}

async function resolveInboundActorUserId(
  supabase: SupabaseClient,
  tenantId: string,
  preferredUserId: string | null
): Promise<string> {
  if (preferredUserId?.trim()) return preferredUserId.trim();

  const { data, error } = await supabase
    .from("users")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (data?.id) return String(data.id);

  throw new JobValidationError(
    "No staff user available to attribute API-created jobs. Recreate the API key from Settings.",
    {},
    "VALIDATION_ERROR"
  );
}

async function resolveJobSourceId(
  supabase: SupabaseClient,
  code: string | null
): Promise<string | null> {
  if (!code) return null;
  const { data, error } = await supabase
    .from("job_sources")
    .select("id, code")
    .ilike("code", code)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) {
    throw new JobValidationError(
      `Unknown job_source_code "${code}". Pre-register the source before using it.`,
      {},
      "VALIDATION_ERROR"
    );
  }
  return String(data.id);
}

function mapBodyToJobInput(body: InboundCreateJobBody): {
  input: JobRequisitionInput;
  status: "draft" | "open";
  jobSourceCode: string | null;
  externalReqId: string | null;
} {
  const errors: FieldErrors = {};

  const rawSourceType = asString(body.source_type);
  const sourceType: "Internal" | "MSP" = (rawSourceType ? normalizeSourceType(rawSourceType) : "MSP") ?? "MSP";
  if (rawSourceType && !normalizeSourceType(rawSourceType)) {
    errors.sourceType = `Invalid source_type "${rawSourceType}". Allowed values: ${SOURCE_TYPES.join(", ")}`;
  }

  const rawPlacementType = asString(body.placement_type);
  const normalizedPlacementType = rawPlacementType ? normalizePlacementType(rawPlacementType) : null;
  if (rawPlacementType && !normalizedPlacementType) {
    errors.placementType = `Invalid placement_type "${rawPlacementType}". Allowed values: ${PLACEMENT_TYPES.join(", ")}`;
  }
  const placementType = normalizedPlacementType ?? (sourceType === "MSP" ? null : "Internal");

  const rawEmploymentType = asString(body.employment_type);
  const employmentType = rawEmploymentType ? normalizeEmploymentType(rawEmploymentType) : null;
  if (rawEmploymentType && !employmentType) {
    errors.employmentType = `Invalid employment_type "${rawEmploymentType}". Allowed values: ${EMPLOYMENT_TYPES.join(", ")}`;
  }

  const title =
    asString(body.title) ??
    asString(body.public_title) ??
    asString(body.source_job_title);
  const sourceJobTitle = asString(body.source_job_title) ?? title;
  const externalReqId =
    asString(body.external_req_id) ?? asString(body.external_requisition_id);
  const location = asString(body.location);
  if (location && !isRemoteJobLocationType(asString(body.location_type))) {
    const parsed = locationFromFreeText(location);
    if (!parsed.city || !parsed.state) {
      errors.location = "Enter a work city and a valid US state.";
    }
  }
  const profession = asString(body.profession);

  if (sourceType === "MSP") {
    if (!placementType && !errors.placementType) errors.placementType = "placement_type is required for MSP jobs";
    if (!employmentType && !errors.employmentType) errors.employmentType = "employment_type is required for MSP jobs";
    if (!sourceJobTitle) errors.sourceJobTitle = "source_job_title or title is required";
    if (!profession) errors.profession = "profession is required for MSP jobs";
    if (!externalReqId) errors.externalRequisitionId = "external_req_id is required for MSP jobs";
    if (!location) errors.location = "location is required for MSP jobs";
  } else {
    if (!employmentType && !errors.employmentType) errors.employmentType = "employment_type is required";
    if (!title) errors.publicTitle = "title is required";
  }

  if (Object.keys(errors).length) {
    throw new JobValidationError("Validation failed", errors, "VALIDATION_ERROR");
  }

  const payRate = asNumber(body.pay_rate);
  const billRate = asNumber(body.bill_rate);
  const numberOfPositions = asNumber(body.number_of_positions);
  for (const [key, field] of [["pay_rate", "suggestedPayRate"], ["pay_min", "payRateMin"], ["pay_max", "payRateMax"], ["bill_rate", "billRate"], ["expected_hours", "hoursPerWeek"], ["number_of_positions", "numberOfPositions"]] as const) {
    if (body[key] == null || body[key] === "") continue;
    const value = asNumber(body[key]);
    if (value == null || value < 0) errors[field] = `${key} must be a finite, non-negative number`;
  }
  const titleError = jobTitleValidationError(sourceJobTitle);
  if (titleError) errors.sourceJobTitle = titleError;
  if (Object.keys(errors).length) throw new JobValidationError("Validation failed", errors, "VALIDATION_ERROR");

  const input: JobRequisitionInput = {
    sourceType,
    placementType,
    employmentType: employmentType!,
    eorType: body.eor_type === "MSP" ? "MSP" : body.eor_type === "Tenant" ? "Tenant" : null,
    publicTitle: asString(body.public_title) ?? title,
    sourceJobTitle,
    publicDescription: normalizeJobDescriptionInput(
      asString(body.description) ?? asString(body.public_description)
    ),
    sourceJobDetails: normalizeJobDescriptionInput(asString(body.source_description)),
    externalRequisitionId: externalReqId,
    internalRequisitionNumber: asString(body.internal_requisition_number),
    mspName: asString(body.msp_name),
    mspClient: asString(body.msp_client_name) ?? asString(body.msp_client),
    facility: asString(body.facility_name) ?? asString(body.facility),
    location,
    jobLocationType: asString(body.location_type),
    profession,
    industryKey: asString(body.industry_key),
    shiftType: asString(body.shift_type),
    compensationType: asString(body.compensation_type),
    specialtyId: null,
    billRate,
    payRateMin: payRate,
    payRateMax: payRate,
    suggestedPayRate: payRate,
    payRatePeriod: asString(body.rate_unit),
    remoteAllowedStates: Array.isArray(body.remote_allowed_states)
      ? body.remote_allowed_states.map(String) : null,
    numberOfPositions: numberOfPositions ?? 1,
    sourceJobUrl: asString(body.source_job_url),
    yearsOfExperience: asString(body.years_of_experience),
    acceptableMatchRate: asString(body.acceptable_match_rate),
    internalNotes: asString(body.internal_notes),
    duration: asString(body.job_duration),
    targetStartDate: asString(body.target_start_date),
    hoursPerWeek: asNumber(body.expected_hours),
    showPayBy: asString(body.show_pay_by),
    benefits: Array.isArray(body.benefits)
      ? body.benefits.map((item) => String(item)).join("\n")
      : asString(body.benefits),
  };

  const validated = jobRequisitionInputSchema.safeParse(input);
  if (!validated.success) {
    throw new JobValidationError("Validation failed", Object.fromEntries(
      validated.error.issues.map((issue) => [issue.path.join("."), issue.message])
    ), "VALIDATION_ERROR");
  }

  return {
    input,
    status: normalizeStatus(body.status),
    jobSourceCode: asString(body.job_source_code),
    externalReqId,
  };
}

function bodyHasValue(body: InboundCreateJobBody, ...keys: string[]): boolean {
  return keys.some((key) => body[key] !== undefined && body[key] !== null && body[key] !== "");
}

function inboundExternalReqId(body: InboundCreateJobBody): string | null {
  return asString(body.external_req_id) ?? asString(body.external_requisition_id);
}

function overlayProvidedInboundFields(
  stored: JobRequisitionInput,
  body: InboundCreateJobBody
): JobRequisitionInput {
  const next = { ...stored };
  const description = asString(body.description) ?? asString(body.public_description);
  if (description) next.publicDescription = normalizeJobDescriptionInput(description);
  if (asString(body.shift_type)) next.shiftType = asString(body.shift_type);
  if (asString(body.compensation_type)) next.compensationType = asString(body.compensation_type);
  if (asString(body.rate_unit)) next.payRatePeriod = asString(body.rate_unit);
  if (asString(body.industry_key)) next.industryKey = asString(body.industry_key);
  if (asString(body.profession)) next.profession = asString(body.profession);
  if (asString(body.location)) next.location = asString(body.location);
  if (asString(body.location_type)) next.jobLocationType = asString(body.location_type);
  if (Array.isArray(body.remote_allowed_states)) {
    next.remoteAllowedStates = body.remote_allowed_states.map(String);
  }
  const payRate = asNumber(body.pay_rate);
  if (payRate != null) {
    if (payRate < 0) {
      throw new JobValidationError("pay_rate must be a finite, non-negative number", {}, "VALIDATION_ERROR");
    }
    next.payRateMin = payRate;
    next.payRateMax = payRate;
    next.suggestedPayRate = payRate;
  }
  return next;
}

function mergeStoredJobForPublish(
  stored: JobRequisitionInput,
  mapped: JobRequisitionInput | null,
  body: InboundCreateJobBody
): JobRequisitionInput {
  if (!mapped) return overlayProvidedInboundFields(stored, body);
  return {
    ...stored,
    ...mapped,
    publicDescription: bodyHasValue(body, "description", "public_description")
      ? mapped.publicDescription
      : stored.publicDescription ?? mapped.publicDescription,
    sourceJobDetails: bodyHasValue(body, "source_description")
      ? mapped.sourceJobDetails
      : stored.sourceJobDetails ?? mapped.sourceJobDetails,
    shiftType: bodyHasValue(body, "shift_type") ? mapped.shiftType : stored.shiftType ?? mapped.shiftType,
    compensationType: bodyHasValue(body, "compensation_type")
      ? mapped.compensationType
      : stored.compensationType ?? mapped.compensationType,
    payRatePeriod: bodyHasValue(body, "rate_unit")
      ? mapped.payRatePeriod
      : stored.payRatePeriod ?? mapped.payRatePeriod,
    payRateMin: bodyHasValue(body, "pay_rate") ? mapped.payRateMin : stored.payRateMin ?? mapped.payRateMin,
    payRateMax: bodyHasValue(body, "pay_rate") ? mapped.payRateMax : stored.payRateMax ?? mapped.payRateMax,
    suggestedPayRate: bodyHasValue(body, "pay_rate")
      ? mapped.suggestedPayRate
      : stored.suggestedPayRate ?? mapped.suggestedPayRate,
    industryKey: bodyHasValue(body, "industry_key")
      ? mapped.industryKey
      : stored.industryKey ?? mapped.industryKey,
    profession: bodyHasValue(body, "profession") ? mapped.profession : stored.profession ?? mapped.profession,
    professionId: bodyHasValue(body, "profession")
      ? mapped.professionId ?? stored.professionId
      : stored.professionId ?? mapped.professionId,
    location: bodyHasValue(body, "location") ? mapped.location : stored.location ?? mapped.location,
    jobLocationType: bodyHasValue(body, "location_type")
      ? mapped.jobLocationType
      : stored.jobLocationType ?? mapped.jobLocationType,
    remoteAllowedStates: bodyHasValue(body, "remote_allowed_states")
      ? mapped.remoteAllowedStates
      : stored.remoteAllowedStates ?? mapped.remoteAllowedStates,
    publicTitle: bodyHasValue(body, "title", "public_title", "source_job_title")
      ? mapped.publicTitle
      : stored.publicTitle ?? mapped.publicTitle,
    sourceJobTitle: bodyHasValue(body, "source_job_title", "title")
      ? mapped.sourceJobTitle
      : stored.sourceJobTitle ?? mapped.sourceJobTitle,
    employmentType: bodyHasValue(body, "employment_type") ? mapped.employmentType : stored.employmentType,
    sourceType: bodyHasValue(body, "source_type") ? mapped.sourceType : stored.sourceType,
    placementType: bodyHasValue(body, "placement_type") ? mapped.placementType : stored.placementType,
    externalRequisitionId: stored.externalRequisitionId ?? mapped.externalRequisitionId,
  };
}

function inboundBodyFromStoredJob(
  stored: JobRequisitionInput,
  externalReqId: string,
  body: InboundCreateJobBody
): InboundCreateJobBody {
  return {
    source_type: stored.sourceType,
    employment_type: stored.employmentType,
    title: stored.publicTitle,
    public_title: stored.publicTitle,
    source_job_title: stored.sourceJobTitle,
    profession: stored.profession,
    placement_type: stored.placementType,
    location: stored.location,
    external_req_id: externalReqId,
    description: stored.publicDescription,
    source_description: stored.sourceJobDetails,
    shift_type: stored.shiftType,
    compensation_type: stored.compensationType,
    pay_rate: stored.suggestedPayRate ?? stored.payRateMin,
    rate_unit: stored.payRatePeriod,
    industry_key: stored.industryKey,
    location_type: stored.jobLocationType,
    remote_allowed_states: stored.remoteAllowedStates,
    ...body,
    status: "open",
  };
}

async function loadStoredJobInput(
  supabase: SupabaseClient,
  tenantId: string,
  jobId: string
): Promise<JobRequisitionInput> {
  const { data, error } = await supabase
    .from("job_requisitions")
    .select("*, professions(name)")
    .eq("tenant_id", tenantId)
    .eq("id", jobId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new JobValidationError("Job not found", {}, "NOT_FOUND");
  const stored = jobRowToInput(data as Record<string, unknown>);
  stored.externalRequisitionId =
    (data.external_req_id ? String(data.external_req_id) : null) ??
    (data.external_requisition_id ? String(data.external_requisition_id) : null) ??
    stored.externalRequisitionId ??
    null;
  return stored;
}

function toJobSummary(data: Record<string, unknown>): InboundJobSummary {
  return {
    id: String(data.id),
    external_req_id:
      (data.external_req_id ? String(data.external_req_id) : null) ??
      (data.external_requisition_id ? String(data.external_requisition_id) : null),
    title: String(data.public_title ?? data.title ?? ""),
    status: String(data.status ?? ""),
    created_at: data.created_at ? String(data.created_at) : undefined,
  };
}

async function findJobByExternalReqId(
  supabase: SupabaseClient,
  tenantId: string,
  externalReqId: string
): Promise<(InboundJobSummary & { rawTitle?: string; location?: string | null }) | null> {
  const trimmed = externalReqId.trim();
  validateInboundSearchText(trimmed, "external_req_id");
  const select =
    "id, external_req_id, external_requisition_id, title, public_title, status, created_at, location";

  const byExternalReq = await supabase
    .from("job_requisitions")
    .select(select)
    .eq("tenant_id", tenantId)
    .eq("external_req_id", trimmed)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (byExternalReq.error) throw byExternalReq.error;
  if (byExternalReq.data) {
    const summary = toJobSummary(byExternalReq.data as Record<string, unknown>);
    return {
      ...summary,
      rawTitle: String(byExternalReq.data.public_title ?? byExternalReq.data.title ?? ""),
      location: byExternalReq.data.location ? String(byExternalReq.data.location) : null,
    };
  }

  const byExternalRequisition = await supabase
    .from("job_requisitions")
    .select(select)
    .eq("tenant_id", tenantId)
    .eq("external_requisition_id", trimmed)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (byExternalRequisition.error) throw byExternalRequisition.error;
  if (!byExternalRequisition.data) return null;
  const summary = toJobSummary(byExternalRequisition.data as Record<string, unknown>);
  return {
    ...summary,
    rawTitle: String(byExternalRequisition.data.public_title ?? byExternalRequisition.data.title ?? ""),
    location: byExternalRequisition.data.location ? String(byExternalRequisition.data.location) : null,
  };
}

export async function createInboundJob(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    actorUserId: string | null;
    body: InboundCreateJobBody;
  }
): Promise<InboundJobSummary> {
  const status = normalizeStatus(input.body.status);
  const externalReqId = inboundExternalReqId(input.body);
  let mapped = status === "open" && externalReqId ? null : mapBodyToJobInput(input.body);
  let existingDraftId: string | undefined;
  let publishInput = mapped?.input ?? null;

  if (externalReqId) {
    const existing = await findJobByExternalReqId(
      supabase,
      input.tenantId,
      externalReqId
    );
    if (existing) {
      const inboundSource = asString(input.body.source_type)?.toLowerCase();
      const incomingTitle = mapped
        ? mapped.input.sourceType === "MSP"
          ? mapped.input.sourceJobTitle ?? mapped.input.publicTitle
          : mapped.input.publicTitle
        : inboundSource === "internal"
          ? asString(input.body.title) ?? asString(input.body.public_title)
          : asString(input.body.source_job_title) ?? asString(input.body.title) ?? asString(input.body.public_title);
      const incomingLocation = asString(input.body.location) ?? mapped?.input.location ?? null;
      const titleChanged = Boolean(
        incomingTitle &&
          existing.rawTitle &&
          normalizeTitleForCompare(incomingTitle) !== normalizeTitleForCompare(existing.rawTitle)
      );
      const locationChanged = Boolean(
        incomingLocation &&
          existing.location &&
          normalizeLocationForCompare(incomingLocation) !== normalizeLocationForCompare(existing.location)
      );
      if (titleChanged || locationChanged) {
        throw new JobValidationError(
          `Job with external_req_id "${externalReqId}" already exists with different attributes.`,
          { externalRequisitionId: `Job with external_req_id "${externalReqId}" already exists with different attributes` },
          "CONFLICT"
        );
      }
      if (existing.status === "draft" && status === "open") {
        existingDraftId = existing.id;
        const stored = await loadStoredJobInput(supabase, input.tenantId, existing.id);
        mapped = mapBodyToJobInput(inboundBodyFromStoredJob(stored, externalReqId, input.body));
        publishInput = mergeStoredJobForPublish(stored, mapped.input, input.body);
      } else {
        return { ...existing, created: false };
      }
    }
  }

  if (!publishInput) {
    mapped = mapBodyToJobInput(input.body);
    publishInput = mapped.input;
  }

  const jobSourceId = await resolveJobSourceId(supabase, mapped?.jobSourceCode ?? asString(input.body.job_source_code));
  const actorUserId = await resolveInboundActorUserId(
    supabase,
    input.tenantId,
    input.actorUserId
  );

  const result = await saveJobRequisition(
    supabase,
    input.tenantId,
    actorUserId,
    publishInput,
    {
      publish: status === "open",
      enforceServiceArea: true,
      ...(existingDraftId ? { jobId: existingDraftId } : {}),
    }
  );

  const job = result.job as Record<string, unknown>;
  const jobId = String(job.id);

  if (jobSourceId) {
    await supabase
      .from("job_requisitions")
      .update({
        job_source_id: jobSourceId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("tenant_id", input.tenantId);
  }

  if (asString(input.body.specialty)) {
    await supabase
      .from("job_requisitions")
      .update({
        specialty: asString(input.body.specialty),
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("tenant_id", input.tenantId);
  }

  return {
    id: jobId,
    external_req_id:
      externalReqId ??
      (job.external_req_id ? String(job.external_req_id) : null) ??
      (job.external_requisition_id ? String(job.external_requisition_id) : null),
    title: String(job.public_title ?? job.title ?? publishInput.publicTitle ?? ""),
    status: String(job.status ?? status),
    created: !existingDraftId,
  };
}

export async function searchInboundJob(
  supabase: SupabaseClient,
  tenantId: string,
  params: URLSearchParams
): Promise<InboundJobSummary | null> {
  const allowed = ["id", "external_req_id", "title"];
  const keys = [...params.keys()];
  if (keys.length !== 1 || !allowed.includes(keys[0]!)) {
    throw new JobValidationError(
      "Provide exactly one of: id, external_req_id, or title",
      {},
      "VALIDATION_ERROR"
    );
  }

  const paramKey = keys[0]!;
  const paramVal = asString(params.get(paramKey));
  if (!paramVal) {
    throw new JobValidationError(
      `${paramKey} cannot be empty`,
      {},
      "VALIDATION_ERROR"
    );
  }

  const id = paramKey === "id" ? paramVal : null;
  // external_req_id search treats unsupported syntax as a literal miss (404), not a 400.
  if (paramKey !== "external_req_id") validateInboundSearchText(paramVal, paramKey);
  if (id && !isUuid(id)) throw new JobValidationError("id must be a valid UUID", {}, "VALIDATION_ERROR");
  const externalReqId = paramKey === "external_req_id" ? paramVal : null;
  const title = paramKey === "title" ? paramVal : null;

  const select =
    "id, external_req_id, external_requisition_id, title, public_title, status, created_at";

  if (id) {
    const { data, error } = await supabase
      .from("job_requisitions")
      .select(select)
      .eq("tenant_id", tenantId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data ? toJobSummary(data as Record<string, unknown>) : null;
  }

  if (externalReqId) {
    // Literal search: injection-style text cannot match a stored requisition id (BUG-499).
    if (hasUnsupportedInboundSearchSyntax(externalReqId)) return null;
    return findJobByExternalReqId(supabase, tenantId, externalReqId);
  }

  if (title) {
    const byPublic = await supabase
      .from("job_requisitions")
      .select(select)
      .eq("tenant_id", tenantId)
      .eq("public_title", title)
      .limit(1)
      .maybeSingle();
    if (byPublic.error) throw byPublic.error;
    if (byPublic.data) return toJobSummary(byPublic.data as Record<string, unknown>);

    const byTitle = await supabase
      .from("job_requisitions")
      .select(select)
      .eq("tenant_id", tenantId)
      .eq("title", title)
      .limit(1)
      .maybeSingle();
    if (byTitle.error) throw byTitle.error;
    return byTitle.data ? toJobSummary(byTitle.data as Record<string, unknown>) : null;
  }

  return null;
}
