// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkerAccountHeader } from "./WorkerAccountHeader";
import type { WorkerAccountProfile } from "./worker-account-types";

vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({
  useTenantBranding: () => ({ primaryHex: "#2563EB", accentHex: "#F59E0B" }),
}));

vi.mock("./WorkerProfilePhotoUpload", () => ({
  WorkerProfilePhotoUpload: () => <div data-testid="photo-upload" />,
}));

afterEach(() => {
  cleanup();
});

function baseProfile(overrides: Partial<WorkerAccountProfile> = {}): WorkerAccountProfile {
  return {
    id: "w1",
    tenantId: "t1",
    firstName: "Ana",
    lastName: "Cruz",
    email: "ana@example.com",
    phone: "555-0100",
    address1: "1 Main",
    address2: "",
    city: "Austin",
    state: "TX",
    zip: "78701",
    jobRole: "RN",
    statusLabel: "approved",
    displayName: "Ana Cruz",
    fullAddress: "1 Main, Austin, TX 78701",
    employeeId: "E-1",
    hireDateLabel: "Jan 1, 2026",
    employmentType: "Full-time",
    department: "Nursing",
    supervisorName: null,
    hourlyRate: "58",
    positions: ["RN"],
    yearsExperience: 3,
    profileCompletionPercent: 43,
    onboardingCompletionPercent: 52,
    onboardingCompletedSteps: 13,
    onboardingTotalSteps: 25,
    profilePhotoUrl: null,
    hiredJobs: [],
    ...overrides,
  };
}

describe("WorkerAccountHeader (BUG-369)", () => {
  it("labels profile details and onboarding workflow as different metrics", () => {
    render(<WorkerAccountHeader profile={baseProfile()} readOnly />);

    expect(screen.getByText("Profile Details Completion")).toBeInTheDocument();
    expect(
      screen.getByText(/Not the same metric as Onboarding workflow progress on the admin worker profile/i)
    ).toBeInTheDocument();
    expect(screen.getByText("43% Complete")).toBeInTheDocument();

    expect(screen.getByText("Onboarding Workflow Progress")).toBeInTheDocument();
    expect(
      screen.getByText(/Matches the Onboarding percent on the admin worker profile/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/52% Complete · 13 of 25 steps/)).toBeInTheDocument();
  });

  it("shows an empty onboarding state when no workflow is assigned", () => {
    render(
      <WorkerAccountHeader
        profile={baseProfile({
          onboardingCompletionPercent: null,
          onboardingCompletedSteps: null,
          onboardingTotalSteps: null,
        })}
        readOnly
      />
    );

    expect(screen.getByText("No assigned onboarding workflow yet.")).toBeInTheDocument();
  });
});
