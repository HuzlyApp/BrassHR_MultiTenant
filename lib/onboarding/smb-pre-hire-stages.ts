/**
 * SMB Edition pre-hire stage display (FSD P1, P2, P3, section 3.2).
 *
 * Display only. Stored stage names, workflow steps, step order and hire rules are the
 * same for both editions; SMB tenants just see SMB wording and no Submission stage.
 * Staffing tenants always get the stage key unchanged.
 *
 * Steps keep their current order (Compliance runs before the final offer), so SMB shows
 * these stages in that order. Conditional Offer sits after Interview and before Checks.
 * Product-owner decision (Q4, BUG-537, Dec 2026): Checks stays before Offer, instead of
 * the FSD's five-stage "Offer before Checks & Hire" order.
 */
import type { Edition } from "@/lib/tenant/edition-features";

type SmbPreHireStage = {
  /** Stored stage name (status catalog key, step settings.stageName). */
  key: string;
  label: string;
  summary: string;
};

/** SMB board, in step order. Submission is Staffing-only and left out. */
export const SMB_PRE_HIRE_STAGES: readonly SmbPreHireStage[] = [
  { key: "Intake", label: "Applied", summary: "New applicants, profile and documents" },
  { key: "Screening", label: "Screening", summary: "Screen, skills and references" },
  { key: "Interview", label: "Interview", summary: "Interviews and candidate selection" },
  {
    key: "Conditional Offer",
    label: "Conditional Offer",
    summary: "Authorization and conditional offer",
  },
  { key: "Compliance", label: "Checks", summary: "Background, credentials and identity checks" },
  { key: "Offer & Agreement", label: "Offer", summary: "Pay, offer and signed agreements" },
  { key: "Approvals", label: "Hire", summary: "Final approval before hire" },
];

/** Staffing-only stage keys that SMB tenants never configure. */
export const SMB_HIDDEN_PRE_HIRE_STAGE_KEYS: ReadonlySet<string> = new Set(["Submission"]);

/**
 * FSD 5.3: steps already in the Submission stage (from before a switch to SMB) stay visible
 * under a legacy label instead of disappearing.
 */
export const SMB_LEGACY_SUBMISSION_LABEL = "Legacy: Submission";

const SMB_STAGE_BY_KEY = new Map(SMB_PRE_HIRE_STAGES.map((stage) => [stage.key.toLowerCase(), stage]));

/** Label shown for a stored pre-hire stage name. Staffing (or unknown edition) gets the name as is. */
export function preHireStageDisplayName(
  stageName: string,
  edition: Edition | null | undefined
): string {
  if (edition !== "smb") return stageName;
  const rawKey = stageName.trim().toLowerCase();
  const key = rawKey === "offer and agreement" ? "offer & agreement" : rawKey;
  if (key === "submission") return SMB_LEGACY_SUBMISSION_LABEL;
  return SMB_STAGE_BY_KEY.get(key)?.label ?? stageName;
}

/** Short description for a stored stage name on SMB tenants; null keeps the Staffing text. */
export function smbPreHireStageSummary(stageName: string): string | null {
  return SMB_STAGE_BY_KEY.get(stageName.trim().toLowerCase())?.summary ?? null;
}

/** Stage keys a tenant can configure statuses for, in board order. */
export function preHireStageKeysForEdition<T extends string>(
  stageKeys: readonly T[],
  edition: Edition | null | undefined
): T[] {
  if (edition !== "smb") return [...stageKeys];
  return stageKeys.filter((key) => !SMB_HIDDEN_PRE_HIRE_STAGE_KEYS.has(key));
}
