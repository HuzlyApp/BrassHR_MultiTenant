import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ frozen: vi.fn(async () => true), send: vi.fn() }));
vi.mock("@/lib/onboarding/application-freeze", () => ({ isApplicationFrozen: mocks.frozen, APPLICATION_FROZEN_MESSAGE: "Application frozen" }));
vi.mock("@/lib/onboarding/staff-workflow-step-review", () => ({
  loadStaffStepContext: async () => ({ ok: true, applicationId: "sibling-app" }),
}));
vi.mock("@/lib/onboarding/step-ready-email", () => ({ sendStepReadyEmail: mocks.send }));
import { sendCandidateStepEmail } from "./candidate-step-email";
it("does not send an offer or step reminder for a frozen application", async () => {
  const result = await sendCandidateStepEmail({} as never, { tenantId: "tenant", workerId: "worker", stepRecordId: "step", origin: "https://example.com", actor: { userId: "staff", email: null } });
  expect(result).toMatchObject({ ok: false, status: 409, code: "APPLICATION_FROZEN" });
  expect(mocks.frozen).toHaveBeenCalledWith(expect.anything(), "tenant", "sibling-app");
  expect(mocks.send).not.toHaveBeenCalled();
});
