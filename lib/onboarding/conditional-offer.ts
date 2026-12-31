import type { OfferDetails } from "@/lib/onboarding/offer-acceptance";

export const CONDITIONAL_OFFER_STEP_ID = "conditional-offer";
export const AUTHORIZATION_ESIGN_STEP_ID = "authorization-esign";

/** Authorization and Conditional Offer start optional. Admin can mark them required. */
export function isOptionalByDefaultOfferStageStep(stepId: string | null | undefined): boolean {
  const id = String(stepId ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("_", "-");
  return id === AUTHORIZATION_ESIGN_STEP_ID || id === CONDITIONAL_OFFER_STEP_ID;
}

function normalizeId(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("_", "-");
}

export function isConditionalOfferStep(step: {
  snapshotStepId?: string | null;
  stepKey?: string | null;
  stepType?: string | null;
  title?: string | null;
  metadata?: Record<string, unknown> | null;
} | null | undefined): boolean {
  if (!step) return false;
  const ids = [
    step.stepType,
    step.stepKey,
    step.snapshotStepId,
    typeof step.metadata?.workflow_step_id === "string" ? step.metadata.workflow_step_id : null,
  ].map(normalizeId);
  if (ids.includes(CONDITIONAL_OFFER_STEP_ID)) return true;
  return String(step.title ?? "")
    .trim()
    .toLowerCase()
    .includes("conditional offer");
}

export type ConditionalOfferStepRecord = {
  id?: string | null;
  position?: number | null;
  title?: string | null;
  step_type?: string | null;
  snapshot_step_id?: string | null;
  is_required?: boolean | null;
  status?: string | null;
  phase?: string | null;
};

export type ConditionalOfferPreviousStep = {
  ready: boolean;
  title: string | null;
  optional: boolean;
};

function stepDone(status: string | null | undefined): boolean {
  const value = String(status ?? "")
    .trim()
    .toLowerCase();
  return value === "completed" || value === "skipped" || value === "not_required";
}

function isConditionalOfferRecord(record: ConditionalOfferStepRecord): boolean {
  return isConditionalOfferStep({
    snapshotStepId: record.snapshot_step_id,
    stepType: record.step_type,
    title: record.title,
  });
}

/**
 * Recruiter can send the conditional offer once the step before it is optional
 * or already completed. A required previous step that is still open keeps the offer closed.
 */
export function conditionalOfferPreviousStep(
  records: ConditionalOfferStepRecord[],
  progressStatusByRecordId?: Map<string, string | null | undefined>
): ConditionalOfferPreviousStep {
  const ordered = records
    .filter((record) => String(record.phase ?? "pre_hire") !== "post_hire")
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const offerIndex = ordered.findIndex(isConditionalOfferRecord);
  if (offerIndex <= 0) {
    return { ready: true, title: null, optional: false };
  }
  const previous = ordered[offerIndex - 1]!;
  const optional = previous.is_required === false;
  const progressStatus = previous.id ? progressStatusByRecordId?.get(String(previous.id)) : null;
  const ready = optional || stepDone(previous.status) || stepDone(progressStatus);
  return {
    ready,
    title: String(previous.title ?? "").trim() || null,
    optional,
  };
}

export type ConditionalOfferSnapshot = Omit<OfferDetails, "startDate"> & {
  startDate: null;
};

function asText(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

/** Offer details the candidate sees. Start date is omitted because this is only a conditional offer. */
export function conditionalOfferDetails(details: OfferDetails | null): ConditionalOfferSnapshot | null {
  if (!details) return null;
  return { ...details, startDate: null };
}

export function readConditionalOfferSnapshot(data: Record<string, unknown> | null | undefined): ConditionalOfferSnapshot | null {
  const raw = data?.conditional_offer;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  return {
    position: asText(row.position),
    jobNumber: asText(row.jobNumber),
    client: asText(row.client),
    location: asText(row.location),
    employmentType: asText(row.employmentType),
    schedule: asText(row.schedule),
    compensation: asText(row.compensation),
    startDate: null,
  };
}

export function readConditionalOfferSentAt(data: Record<string, unknown> | null | undefined): string | null {
  return asText(data?.conditional_offer_sent_at);
}

export function conditionalOfferCompensation(payRate: string): string {
  const amount = Number(payRate);
  const formatted = Number.isFinite(amount)
    ? amount.toLocaleString("en-US", { style: "currency", currency: "USD" })
    : payRate;
  return `${formatted} / hour`;
}

/** Numeric pay rate for the recruiter input, taken from a stored compensation label. */
export function payRateInputFromCompensation(compensation: string | null | undefined): string {
  const match = String(compensation ?? "")
    .replace(/,/g, "")
    .match(/(\d+(?:\.\d{1,2})?)/);
  return match?.[1] ?? "";
}

export type ConditionalOfferInspection = {
  details: ConditionalOfferSnapshot | null;
  sentAt: string | null;
  previousStep: ConditionalOfferPreviousStep;
  needsPayRate: boolean;
};
