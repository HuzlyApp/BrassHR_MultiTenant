import { describe, expect, it } from "vitest";
import { withoutConditionalOfferSsnCard } from "@/lib/onboarding/authorization-ssn-card";
import type { TenantOnboardingConfig, TenantOnboardingStep, TenantRequiredDocument } from "@/lib/onboarding/types";

function step(id: string, libraryId: string): TenantOnboardingStep {
  return {
    id,
    step_key: id,
    title: id,
    description: null,
    step_type: "authorizations",
    sort_order: 10,
    is_required: true,
    is_enabled: true,
    metadata: { workflow_step_id: libraryId },
  };
}

function doc(stepId: string, title: string): TenantRequiredDocument {
  return {
    id: `${stepId}-${title}`,
    onboarding_step_id: stepId,
    title,
    description: null,
    is_required: true,
    sort_order: 10,
    accepted_file_types: ["application/pdf"],
    max_file_size_mb: 10,
  };
}

describe("withoutConditionalOfferSsnCard", () => {
  it("removes the SSN card from Authorization and Conditional Offer only", () => {
    const config = {
      configId: "cfg",
      tenantId: "tenant",
      version: 1,
      steps: [
        step("auth", "authorization-esign"),
        step("offer", "conditional-offer"),
        step("agreement", "employee-agreement"),
      ],
      requiredDocuments: [
        doc("auth", "SSN Card"),
        doc("offer", "SSN Card"),
        doc("agreement", "SSN Card"),
      ],
      skillAssessments: [],
    } as TenantOnboardingConfig;

    const next = withoutConditionalOfferSsnCard(config);
    expect(next.requiredDocuments.map((item) => item.onboarding_step_id)).toEqual(["agreement"]);
  });
});
