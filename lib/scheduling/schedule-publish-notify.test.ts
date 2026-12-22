import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendCandidateEmail: vi.fn(),
  sendCandidateSms: vi.fn(),
  createNotification: vi.fn(),
}));

vi.mock("@/lib/communication/send-candidate-email", () => ({ sendCandidateEmail: mocks.sendCandidateEmail }));
vi.mock("@/lib/communication/send-candidate-sms", () => ({ sendCandidateSms: mocks.sendCandidateSms }));
vi.mock("@/lib/notifications/create-notification", () => ({ createNotification: mocks.createNotification }));
vi.mock("web-push", () => ({ default: { sendNotification: vi.fn() } }));

import { notifyPublishedScheduleWorkers } from "./schedule-publish-notify";

function supabaseStub() {
  return {
    from(table: string) {
      const query = {
        select: () => query,
        eq: () => query,
        in: async () => {
          if (table === "workers") {
            return {
              data: [
                {
                  id: "w1",
                  first_name: "Devon",
                  last_name: "Brooks",
                  email: "devon@example.com",
                  phone: "5125550114",
                  candidate_id: "c1",
                },
              ],
              error: null,
            };
          }
          if (table === "worker") {
            return { data: [{ id: "c1", user_id: "user-1", email: "devon@example.com", phone: "5125550114" }], error: null };
          }
          return { data: [], error: null };
        },
      };
      return query;
    },
  };
}

describe("notifyPublishedScheduleWorkers", () => {
  beforeEach(() => {
    mocks.sendCandidateEmail.mockReset().mockResolvedValue({ ok: true, messageId: "email-1" });
    mocks.sendCandidateSms.mockReset().mockResolvedValue({ ok: true, messageId: "sms-1" });
    mocks.createNotification.mockReset().mockResolvedValue({ id: "n1" });
  });

  it("sends email, SMS, and push for the selected worker", async () => {
    const result = await notifyPublishedScheduleWorkers(supabaseStub() as never, {
      tenantId: "tenant-1",
      workerIds: ["w1"],
      changes: [
        {
          title: "Assigned Devon Brooks to RN shift",
          subtitle: "Raleigh Main Campus · Fri Dec 11 · 7a–3p",
          notifyWorkerIds: ["w1"],
        },
      ],
      channels: { push: true, sms: true, email: true },
    });

    expect(mocks.sendCandidateEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "devon@example.com", subject: "Your BrassHR schedule was updated" })
    );
    expect(mocks.sendCandidateSms).toHaveBeenCalledWith(expect.objectContaining({ to: "5125550114" }));
    expect(mocks.createNotification).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: "user-1", type: "schedule_published" })
    );
    expect(result.peopleNotified).toBe(1);
    expect(result.email.sent).toBe(1);
    expect(result.sms.sent).toBe(1);
    expect(result.push.sent).toBe(1);
  });
});
