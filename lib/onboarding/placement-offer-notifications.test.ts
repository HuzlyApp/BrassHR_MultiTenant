import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  email: vi.fn(),
  notify: vi.fn(),
  staff: vi.fn(),
}));
vi.mock("@/lib/email/send-templated-email", () => ({
  sendOnboardingApplicantEmail: mocks.email,
  sendTemplatedEmail: vi.fn(),
}));
vi.mock("@/lib/notifications/create-notification", () => ({
  createNotificationsForUsers: mocks.notify,
  listTenantStaffUserIds: mocks.staff,
}));
import { sendPlacementOfferEmail } from "./unlock-post-hire-when-ready";
const params = {
  tenantId: "tenant",
  workerId: "worker",
  origin: "https://example.com",
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.email.mockResolvedValue({ sent: true });
  mocks.staff.mockResolvedValue(["staff"]);
  mocks.notify.mockResolvedValue(1);
});
it("emits offer_sent only after a successful send", async () => {
  expect(await sendPlacementOfferEmail({} as never, params)).toBe(true);
  expect(mocks.notify).toHaveBeenCalledWith(
    {},
    expect.objectContaining({
      tenantId: "tenant",
      userIds: ["staff"],
      type: "offer_sent",
      link: "/admin_recruiter/candidates/worker/hire-journey",
    }),
  );
});
it("does not notify when delivery was skipped", async () => {
  mocks.email.mockResolvedValue({ sent: false });
  expect(await sendPlacementOfferEmail({} as never, params)).toBe(false);
  expect(mocks.notify).not.toHaveBeenCalled();
});
it("does not report an undelivered offer as sent", async () => {
  mocks.email.mockRejectedValue(new Error("email unavailable"));
  expect(await sendPlacementOfferEmail({} as never, params)).toBe(false);
  expect(mocks.notify).not.toHaveBeenCalled();
});
it("keeps successful delivery when notification storage fails", async () => {
  mocks.notify.mockRejectedValue(new Error("storage unavailable"));
  expect(await sendPlacementOfferEmail({} as never, params)).toBe(true);
});
