export type ApplicationSummaryStep = {
  id: string;
  data: unknown;
  onboarding_step_id?: string | null;
};

/** Saved answers for the application detail page. Step titles are looked up separately. */
export function applicationSummaryAnswers(
  steps: ApplicationSummaryStep[],
  titlesByStepId: ReadonlyMap<string, string>
): Array<{ id: string; title: string; fields: Array<{ label: string; value: string }> }> {
  return steps
    .map((step) => {
      const stepId = step.onboarding_step_id?.trim() || "";
      return {
        id: step.id,
        title: (stepId && titlesByStepId.get(stepId)) || "Application step",
        fields: applicationAnswerRows(step.data),
      };
    })
    .filter((step) => step.fields.length > 0);
}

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
