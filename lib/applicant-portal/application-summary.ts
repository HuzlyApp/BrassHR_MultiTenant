export function applicationAnswerRows(data: unknown): Array<{ label: string; value: string }> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const record = data as Record<string, unknown>;
  const answers = record.answers ?? record.responses;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return [];
  return Object.entries(answers).flatMap(([key, value]) => {
    if (/password|secret|token|ssn|social.security/i.test(key) || !["string", "number", "boolean"].includes(typeof value)) return [];
    return [{ label: key.replace(/_/g, " "), value: typeof value === "boolean" ? value ? "Yes" : "No" : String(value) }];
  });
}
