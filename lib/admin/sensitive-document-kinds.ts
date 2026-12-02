/** Add Document kinds that map to restricted identity/compliance slots (BUG-411). */

export const SENSITIVE_DOCUMENT_FORM_KINDS = ["ssn_card", "drivers_license", "i9"] as const;
export type SensitiveDocumentFormKind = (typeof SENSITIVE_DOCUMENT_FORM_KINDS)[number];

export function isSensitiveDocumentFormKind(
  kind: string
): kind is SensitiveDocumentFormKind {
  return (SENSITIVE_DOCUMENT_FORM_KINDS as readonly string[]).includes(kind);
}

/** Maps Add Document sensitive kinds to worker-attachment `documentField` aliases. */
export function sensitiveDocumentFieldAlias(kind: SensitiveDocumentFormKind): string {
  if (kind === "ssn_card") return "ssn_front";
  if (kind === "drivers_license") return "dl_front";
  return "agreement_i9";
}

export function defaultDocumentNameForKind(kind: string): string {
  if (kind === "ssn_card") return "SSN card";
  if (kind === "drivers_license") return "Driver's license";
  if (kind === "i9") return "I-9";
  if (kind === "resume") return "Resume";
  return "";
}
