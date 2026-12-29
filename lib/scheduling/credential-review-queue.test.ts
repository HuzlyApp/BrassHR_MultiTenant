import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notify: vi.fn(),
}));

vi.mock("@/lib/scheduling/schedule-notifications", async (orig) => {
  const actual = await orig<typeof import("@/lib/scheduling/schedule-notifications")>();
  return {
    ...actual,
    notifyWorkersMultiChannel: mocks.notify,
  };
});

import {
  listPendingSchedulingCredentialReviews,
  reviewSchedulingCredential,
} from "@/lib/scheduling/credential-review-queue";
import { SchedulingError } from "@/lib/scheduling/v1-contract";

describe("credential-review-queue", () => {
  it("lists pending under_review and uploaded worker credentials with candidate details", async () => {
    const sb = {
      from(table: string) {
        if (table === "worker_credentials") {
          return {
            select: () => ({
              eq: () => ({
                in: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [
                        {
                          id: "cred-1",
                          worker_id: "cand-1",
                          license_name: "RN License",
                          issuing_organization: "NC BON",
                          issued_date: "2024-01-01",
                          expiry_date: "2027-01-01",
                          document_url: "https://example.com/rn.pdf",
                          original_file_name: "rn-license.pdf",
                          status: "under_review",
                          review_notes: null,
                          created_at: "2026-12-28T00:00:00Z",
                          updated_at: "2026-12-28T10:00:00Z",
                        },
                      ],
                      error: null,
                    }),
                  }),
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
                  data: [{ id: "cand-1", first_name: "Keisha", last_name: "Brooks", job_role: "RN" }],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "workers") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [{ id: "emp-1", candidate_id: "cand-1", first_name: "Keisha", last_name: "Brooks", job_role: "RN" }],
                  error: null,
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const list = await listPendingSchedulingCredentialReviews(sb as never, "tenant-1");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "cred-1",
      workerId: "cand-1",
      employmentWorkerId: "emp-1",
      workerName: "Keisha Brooks",
      credentialName: "RN License",
      originalFileName: "rn-license.pdf",
      status: "under_review",
    });
  });

  it("requires a reason when sending a credential back and notifies the worker on review", async () => {
    mocks.notify.mockReset().mockResolvedValue({ inApp: 1, email: 1, sms: 0 });
    const updatedPayloads: Array<Record<string, unknown>> = [];

    const sb = {
      from(table: string) {
        if (table === "worker_credentials") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: "cred-1", worker_id: "cand-1", license_name: "RN License", status: "under_review" },
                    error: null,
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updatedPayloads.push(payload);
              return {
                eq: () => ({
                  eq: async () => ({ error: null }),
                }),
              };
            },
          };
        }
        return {};
      },
    };

    await expect(
      reviewSchedulingCredential(sb as never, "tenant-1", "admin-1", {
        id: "cred-1",
        decision: "needs_revision",
        reason: "no",
      }),
    ).rejects.toThrow(SchedulingError);

    const sentBack = await reviewSchedulingCredential(sb as never, "tenant-1", "admin-1", {
      id: "cred-1",
      decision: "needs_revision",
      reason: "Expiry date is cutoff",
    });

    expect(sentBack.status).toBe("needs_revision");
    expect(updatedPayloads[0]).toMatchObject({
      status: "needs_revision",
      review_notes: "Expiry date is cutoff",
      reviewed_by: "admin-1",
    });
    expect(mocks.notify).toHaveBeenCalledWith(
      sb,
      expect.objectContaining({
        candidateIds: ["cand-1"],
        type: "credential_review",
        title: "RN License needs attention",
      }),
    );
  });
});
