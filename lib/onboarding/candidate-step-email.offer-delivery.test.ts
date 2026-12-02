import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  send: vi.fn(), from: vi.fn(), update: vi.fn(), offer: true,
}));
const step = () => ({ id: "offer-step", step_key: "candidate-decision", title: mocks.offer ? "Offer Acceptance" : "Skills", step_type: mocks.offer ? "offer-acceptance" : "skill-quiz", metadata: {} });
vi.mock("@/lib/onboarding/application-freeze", () => ({ isApplicationFrozen: async () => false }));
vi.mock("@/lib/onboarding/staff-workflow-step-review", () => ({
  loadStaffStepContext: async () => ({ ok: true, applicationId: "app-a", record: { id: "record-a", step_type: step().step_type }, mapped: { tenantStepId: "offer-step", title: step().title }, tenantStep: {} }),
  resolveStaffStepEligibility: () => ({ allowed: false }),
  loadApplicationApplicantConfig: async () => ({ config: { steps: [step()] }, engineConfig: {}, activePhase: "pre_hire", jobToken: "job", jobTitle: "QA Job" }),
  loadProgressPayload: async () => ({ steps: [], submittedAt: null }),
}));
vi.mock("@/lib/onboarding/tenant-step-navigation", () => ({ getEnabledTenantSteps: (config: { steps: unknown[] }) => config.steps }));
vi.mock("@/lib/onboarding/ensure-worker-progress", () => ({ ensureWorkerOnboardingProgress: async () => ({ progressId: "progress-a" }) }));
vi.mock("@/lib/onboarding/compute-max-allowed-from-progress", () => ({ buildProgressStatusMaps: () => new Map() }));
vi.mock("@/lib/onboarding/candidate-onboarding-projection", () => ({ computeCandidateOnboardingFrontier: () => ({ maxAllowedStepIndex: 1 }) }));
vi.mock("@/lib/email/applicant-email-context", () => ({ buildApplicantEmailContext: async () => ({ applicantEmail: "qa@example.invalid", applicantContinuationLink: "https://qa.invalid/continue" }), contextToTemplateVariables: () => ({}) }));
vi.mock("@/lib/onboarding/step-ready-email", () => ({ sendStepReadyEmail: mocks.send }));
vi.mock("@/lib/onboarding/notify-candidate-step-ready", () => ({ notifyCandidateStepReadyInPortal: async () => {} }));
vi.mock("@/lib/audit/activity-log", () => ({ writeActivityLog: async () => {} }));
import { sendCandidateStepEmail } from "./candidate-step-email";
beforeEach(() => {
  vi.clearAllMocks(); mocks.offer = true;
  mocks.send.mockResolvedValue({ sent: true });
  const query = { update: mocks.update, eq: () => query, select: () => query, maybeSingle: async () => ({ data: { id: "app-a" }, error: null }) };
  mocks.update.mockReturnValue(query); mocks.from.mockReturnValue(query);
});
const send = () => sendCandidateStepEmail({ from: mocks.from } as never, { workerId: "worker-a", tenantId: "tenant-a", stepRecordId: "record-a", origin: "https://qa.invalid", actor: { userId: "staff-a", email: null } });
it("releases the application after staff successfully sends its offer", async () => {
  expect(await send()).toMatchObject({ ok: true, email: { sent: true } });
  expect(mocks.update).toHaveBeenCalledWith({ offer_sent_at: expect.any(String) });
});
it("does not release an offer when delivery is skipped", async () => {
  mocks.send.mockResolvedValue({ sent: false, skipped: true });
  expect(await send()).toMatchObject({ ok: true, email: { sent: false } });
  expect(mocks.update).not.toHaveBeenCalled();
});
it("does not release an offer when the provider throws", async () => {
  mocks.send.mockRejectedValue(new Error("Provider unavailable"));
  await expect(send()).rejects.toThrow("Provider unavailable");
  expect(mocks.update).not.toHaveBeenCalled();
});
it("does not release an offer when staff sends a different step", async () => {
  mocks.offer = false;
  expect(await send()).toMatchObject({ ok: true });
  expect(mocks.update).not.toHaveBeenCalled();
});
