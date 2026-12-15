/** Values buildWorkerAgreementSections understands for the employment agreement title. */
export function normalizeAgreementEmploymentType(value: string | null | undefined): string | null {
  const compact = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!compact) return null;
  if (compact === "w2") return "W2";
  if (compact === "1099") return "1099";
  if (compact === "contract" || compact === "contractor") return "Contract";
  if (compact === "rnr") return "RNR";
  return String(value).trim();
}

/** Job type wins, then the payroll worker type, then the conversion type. */
export function pickAgreementEmploymentType(
  sources: Array<string | null | undefined>
): string | null {
  for (const source of sources) {
    const normalized = normalizeAgreementEmploymentType(source);
    if (normalized) return normalized;
  }
  return null;
}
