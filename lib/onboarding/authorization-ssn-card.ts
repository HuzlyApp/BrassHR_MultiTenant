import { workflowStepIdFromMetadata } from "@/lib/onboarding/firma-step-settings";
import type { TenantOnboardingConfig, TenantOnboardingStep } from "@/lib/onboarding/types";

const STEPS_WITHOUT_SSN_CARD = new Set(["authorization-esign", "conditional-offer"]);

export const AUTHORIZATION_CANDIDATE_MESSAGE =
  "Please review and sign to authorize your drug test and background check.";

export function isAuthorizationEsignStep(
  step: Pick<TenantOnboardingStep, "metadata"> | null | undefined
): boolean {
  return workflowStepIdFromMetadata(step?.metadata) === "authorization-esign";
}

function isSsnCardDocumentTitle(title: string | null | undefined): boolean {
  return (
    String(title ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim() === "ssn card"
  );
}

/** Authorization and Conditional Offer are signature steps. They do not collect an SSN card. */
export function withoutConditionalOfferSsnCard(
  config: TenantOnboardingConfig
): TenantOnboardingConfig {
  const stepIds = new Set(
    config.steps
      .filter((step) => STEPS_WITHOUT_SSN_CARD.has(workflowStepIdFromMetadata(step.metadata) ?? ""))
      .map((step) => step.id)
  );
  if (!stepIds.size) return config;

  const requiredDocuments = config.requiredDocuments.filter(
    (doc) => !(stepIds.has(doc.onboarding_step_id) && isSsnCardDocumentTitle(doc.title))
  );
  if (requiredDocuments.length === config.requiredDocuments.length) return config;
  return { ...config, requiredDocuments };
}
