import { isOfferAcceptanceStep } from "@/lib/onboarding/offer-acceptance";

export type OfferReleaseStepRecord = {
  position?: number | null;
  title?: string | null;
  step_type?: string | null;
  snapshot_step_id?: string | null;
  is_required?: boolean | null;
  status?: string | null;
  phase?: string | null;
};

function normalizeId(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replaceAll("_", "-");
}

function stepDone(status: string | null | undefined): boolean {
  const value = String(status ?? "")
    .trim()
    .toLowerCase();
  return value === "completed" || value === "skipped" || value === "not_required";
}

function isOfferAcceptanceRecord(record: OfferReleaseStepRecord): boolean {
  return isOfferAcceptanceStep({
    snapshotStepId: record.snapshot_step_id,
    stepType: record.step_type,
    title: record.title,
  });
}

function isOfferPrepRecord(record: OfferReleaseStepRecord): boolean {
  const ids = [record.step_type, record.snapshot_step_id].map(normalizeId);
  if (ids.includes("offer-prep")) return true;
  return String(record.title ?? "")
    .trim()
    .toLowerCase()
    .includes("offer prep");
}

function isPayAndStartDateRecord(record: OfferReleaseStepRecord): boolean {
  const ids = [record.step_type, record.snapshot_step_id].map(normalizeId);
  if (ids.includes("pay-and-start-date")) return true;
  return String(record.title ?? "")
    .trim()
    .toLowerCase()
    .includes("pay and start date");
}

function isOfferPrepGate(record: OfferReleaseStepRecord): boolean {
  return isOfferPrepRecord(record) || isPayAndStartDateRecord(record);
}

/**
 * Dynamic hiring unlocks Pay Rate Accepted after recruiter offer steps complete.
 * That workflow release is enough for the candidate to accept, even when staff
 * never clicked the separate Send Offer email action.
 */
export function workflowHasReleasedOffer(
  records: OfferReleaseStepRecord[],
  offerStepStatus?: string | null
): boolean {
  const ordered = records
    .filter((record) => String(record.phase ?? "pre_hire") !== "post_hire")
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  const offerIndex = ordered.findIndex(isOfferAcceptanceRecord);
  if (offerIndex < 0) return false;

  const offer = ordered[offerIndex]!;
  if (stepDone(offer.status)) return true;

  const prior = ordered.slice(0, offerIndex);
  const requiredPrepGates = prior.filter(
    (record) => record.is_required !== false && isOfferPrepGate(record)
  );
  if (requiredPrepGates.some((record) => !stepDone(record.status))) return false;

  const offerStatus = String(offerStepStatus ?? offer.status ?? "")
    .trim()
    .toLowerCase();
  if (offerStatus === "in_progress") return true;

  const nearestRequired = [...prior].reverse().find((record) => record.is_required !== false);
  if (nearestRequired && !stepDone(nearestRequired.status)) return false;

  return true;
}
