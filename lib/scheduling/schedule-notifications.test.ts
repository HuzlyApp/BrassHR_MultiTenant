import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sendCandidateEmail: vi.fn(),
  sendCandidateSms: vi.fn(),
  createNotification: vi.fn(),
}));

vi.mock("@/lib/communication/send-candidate-email", () => ({
  sendCandidateEmail: mocks.sendCandidateEmail,
}));
vi.mock("@/lib/communication/send-candidate-sms", () => ({
  sendCandidateSms: mocks.sendCandidateSms,
}));
vi.mock("@/lib/notifications/create-notification", () => ({
  createNotification: mocks.createNotification,
}));

import { notifyWorkersMultiChannel } from "@/lib/scheduling/schedule-notifications";

describe("notifyWorkersMultiChannel (API-30)", () => {
  it("dispatches in-app, email, and SMS notifications to resolved workers", async () => {
    mocks.createNotification.mockReset().mockResolvedValue({ id: "notif-1" });
    mocks.sendCandidateEmail.mockReset().mockResolvedValue({ ok: true, messageId: "em-1" });
    mocks.sendCandidateSms.mockReset().mockResolvedValue({ ok: true, messageId: "sms-1" });

    const sb = {
      from(table: string) {
        if (table === "workers") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [
                    {
                      id: "emp-1",
                      first_name: "Maya",
                      last_name: "Patel",
                      email: "maya@example.com",
                      phone: "+19195550101",
                      candidate_id: "cand-1",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "worker") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [
                    {
                      id: "cand-1",
                      first_name: "Maya",
                      last_name: "Patel",
                      email: "maya@example.com",
                      phone: "+19195550101",
                      user_id: "user-1",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const result = await notifyWorkersMultiChannel(sb as never, {
      tenantId: "tenant-1",
      employmentWorkerIds: ["emp-1"],
      type: "shift_offer_sent",
      title: "Shift offer: RN",
      body: "2026-12-20 07:00–15:00 · Raleigh Memorial",
    });

    expect(result).toEqual({ inApp: 1, email: 1, sms: 1 });
    expect(mocks.createNotification).toHaveBeenCalledWith(
      sb,
      expect.objectContaining({ tenantId: "tenant-1", userId: "user-1", type: "shift_offer_sent" }),
    );
    expect(mocks.sendCandidateEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "maya@example.com", subject: "Shift offer: RN" }),
    );
    expect(mocks.sendCandidateSms).toHaveBeenCalledWith(
      expect.objectContaining({ to: "+19195550101" }),
    );
  });
});
