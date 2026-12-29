import { beforeEach, describe, expect, it, vi } from "vitest";

const createNotificationsForUsers = vi.fn();
const listTenantStaffUserIds = vi.fn();
const resolveHrNotifyEmails = vi.fn();
const sendCandidateEmail = vi.fn();
const sendTemplatedEmail = vi.fn();
const resolveEmailTemplate = vi.fn();
const writeActivityLog = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/notifications/create-notification", () => ({
  createNotificationsForUsers: (...args: unknown[]) => createNotificationsForUsers(...args),
  listTenantStaffUserIds: (...args: unknown[]) => listTenantStaffUserIds(...args),
}));
vi.mock("@/lib/onboarding/resolve-hr-notify-emails", () => ({
  resolveHrNotifyEmails: (...args: unknown[]) => resolveHrNotifyEmails(...args),
}));
vi.mock("@/lib/communication/send-candidate-email", () => ({
  sendCandidateEmail: (...args: unknown[]) => sendCandidateEmail(...args),
}));
vi.mock("@/lib/email/send-templated-email", () => ({
  sendTemplatedEmail: (...args: unknown[]) => sendTemplatedEmail(...args),
}));
vi.mock("@/lib/email-templates/resolver", () => ({
  resolveEmailTemplate: (...args: unknown[]) => resolveEmailTemplate(...args),
}));
vi.mock("@/lib/audit/activity-log", () => ({
  writeActivityLog: (...args: unknown[]) => writeActivityLog(...args),
}));

import {
  notifyRecruiterOnOfferAccepted,
  offerAcceptedNoticeCopy,
} from "./notify-recruiter-on-offer-accepted";

describe("offerAcceptedNoticeCopy", () => {
  it("builds a dynamic candidate and job message", () => {
    expect(offerAcceptedNoticeCopy("Rakesh Reddy", "IT Project Coordinator")).toEqual({
      title: "Offer accepted",
      body: "Rakesh Reddy accepted offer for IT Project Coordinator",
    });
  });

  it("falls back when the candidate or job name is blank", () => {
    expect(offerAcceptedNoticeCopy("  ", "")).toEqual({
      title: "Offer accepted",
      body: "Candidate accepted offer for this job",
    });
  });
});

describe("notifyRecruiterOnOfferAccepted", () => {
  function createFakeSupabase(overrides?: {
    workerProgressData?: Record<string, unknown> | null;
    existingNotifs?: Array<{ id: string }> | null;
  }) {
    return {
      from: vi.fn((table: string) => {
        if (table === "worker") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: "w-1",
                first_name: "Rakesh",
                last_name: "Reddy",
                email: "rakesh@example.com",
                job_role: "Coordinator",
                assigned_recruiter_user_id: "rec-1",
              },
            }),
          };
        }
        if (table === "job_applications") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            order: vi.fn().mockReturnThis(),
            limit: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: "app-1",
                assigned_recruiter_user_id: "rec-1",
                job_requisitions: [
                  { public_title: "IT Project Coordinator", assigned_recruiter_user_id: "rec-1" },
                ],
              },
            }),
          };
        }
        if (table === "tenants") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { name: "Test Company" } }),
          };
        }
        if (table === "users") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { email: "admin@testcompany.com" },
            }),
          };
        }
        if (table === "worker_onboarding_step_progress") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            update: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data:
                overrides?.workerProgressData !== undefined
                  ? { data: overrides.workerProgressData }
                  : { data: {} },
            }),
          };
        }
        if (table === "notifications") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            ilike: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue({ data: overrides?.existingNotifs ?? [] }),
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null }),
        };
      }),
    } as never;
  }

  beforeEach(() => {
    createNotificationsForUsers.mockReset();
    listTenantStaffUserIds.mockReset();
    resolveHrNotifyEmails.mockReset();
    sendCandidateEmail.mockReset();
    sendTemplatedEmail.mockReset();
    resolveEmailTemplate.mockReset();
    writeActivityLog.mockReset();

    createNotificationsForUsers.mockResolvedValue(2);
    listTenantStaffUserIds.mockResolvedValue(["admin-1", "rec-1"]);
    resolveHrNotifyEmails.mockResolvedValue(["hr@testcompany.com"]);
    resolveEmailTemplate.mockResolvedValue({ template: { status: "active" } });
    sendTemplatedEmail.mockResolvedValue({ sent: true });
    writeActivityLog.mockResolvedValue(undefined);
  });

  it("sends a dynamic staff email and offer_accepted push payload", async () => {
    const result = await notifyRecruiterOnOfferAccepted(createFakeSupabase(), {
      tenantId: "t-1",
      workerId: "w-1",
      applicationId: "app-1",
      stepId: "step-offer",
      origin: "https://brasshr-devmode.example",
    });

    expect(result).toMatchObject({
      notified: true,
      candidateName: "Rakesh Reddy",
      jobTitle: "IT Project Coordinator",
      emailsSentCount: 2,
    });
    expect(createNotificationsForUsers).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        type: "offer_accepted",
        title: "Offer accepted",
        body: "Rakesh Reddy accepted offer for IT Project Coordinator",
      })
    );
    expect(sendTemplatedEmail).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        templateKey: "recruiter_offer_accepted",
        variables: expect.objectContaining({
          candidateName: "Rakesh Reddy",
          jobTitle: "IT Project Coordinator",
          tenantName: "Test Company",
        }),
      })
    );
  });

  it("skips a second notice after the step is already marked notified", async () => {
    const result = await notifyRecruiterOnOfferAccepted(
      createFakeSupabase({
        workerProgressData: { offer_accepted_notified_at: "2026-12-29T08:00:00Z" },
      }),
      {
        tenantId: "t-1",
        workerId: "w-1",
        applicationId: "app-1",
        stepId: "step-offer",
      }
    );

    expect(result.reason).toBe("ALREADY_NOTIFIED");
    expect(createNotificationsForUsers).not.toHaveBeenCalled();
    expect(sendTemplatedEmail).not.toHaveBeenCalled();
  });
});
