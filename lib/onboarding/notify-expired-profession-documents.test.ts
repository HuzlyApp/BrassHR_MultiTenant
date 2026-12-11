import { describe, expect, it, vi } from "vitest";
import {
  pickLatestExpiredUploads,
  resolveProfessionExpiredAlertTargets,
} from "@/lib/onboarding/notify-expired-profession-documents";

describe("pickLatestExpiredUploads", () => {
  it("notifies from the newest file and skips a current replacement", () => {
    const notices = pickLatestExpiredUploads(
      [
        {
          id: "old",
          tenantId: "tenant",
          workerId: "worker",
          professionDocumentId: "java",
          expiryDate: "2024-01-01",
          uploadedAt: "2024-01-02T00:00:00.000Z",
          title: "Java",
          candidateName: "Goutham K",
        },
        {
          id: "new",
          tenantId: "tenant",
          workerId: "worker",
          professionDocumentId: "java",
          expiryDate: "2027-01-01",
          uploadedAt: "2026-10-01T00:00:00.000Z",
          title: "Java",
          candidateName: "Goutham K",
        },
        {
          id: "cpp",
          tenantId: "tenant",
          workerId: "worker",
          professionDocumentId: "cpp",
          expiryDate: "2025-06-01",
          uploadedAt: "2025-01-01T00:00:00.000Z",
          title: "C++",
          candidateName: "Goutham K",
        },
      ],
      "2026-10-20"
    );

    expect(notices).toEqual([
      {
        uploadId: "cpp",
        tenantId: "tenant",
        workerId: "worker",
        title: "C++",
        expiryDate: "2025-06-01",
        candidateName: "Goutham K",
      },
    ]);
  });
});

describe("resolveProfessionExpiredAlertTargets (S5 responsible party routing)", () => {
  const sampleNotice = {
    uploadId: "up-1",
    tenantId: "tenant-1",
    workerId: "w-1",
    title: "RN License",
    expiryDate: "2026-01-01",
    candidateName: "Jane Doe",
    professionId: "prof-1",
    workerEmail: "jane@example.com",
  };

  const mockSupabase = { from: vi.fn() } as never;
  const activeMembers = [
    { user_id: "admin-1", role: "admin", is_active: true, user_category: "internal" },
    { user_id: "ext-comp", role: "support", is_active: true, user_category: "external", external_role_type: "compliance_contact", access_expires_at: null },
    { user_id: "hr-1", role: "hr", is_active: true, user_category: "internal" },
    { user_id: "ext-expired", role: "recruiter", is_active: true, user_category: "external", external_role_type: "outsourced_recruiter", access_expires_at: "2020-01-01T00:00:00.000Z" },
  ];
  const activeUsers = new Set(["admin-1", "ext-comp", "hr-1", "ext-expired"]);

  it("routes email_alias to email-only without in-app staff users", async () => {
    const result = await resolveProfessionExpiredAlertTargets(
      mockSupabase,
      "tenant-1",
      { id: "prof-1", responsible_party_type: "email_alias", responsible_email_alias: "alerts@clinic.org" },
      ["admin-1"],
      activeMembers,
      activeUsers,
      sampleNotice
    );
    expect(result).toEqual({ mode: "email_only", email: "alerts@clinic.org" });
  });

  it("routes active internal_user directly to that user", async () => {
    const result = await resolveProfessionExpiredAlertTargets(
      mockSupabase,
      "tenant-1",
      { id: "prof-1", responsible_party_type: "internal_user", responsible_user_id: "hr-1" },
      ["admin-1"],
      activeMembers,
      activeUsers,
      sampleNotice
    );
    expect(result).toEqual({ mode: "users", userIds: ["hr-1"] });
  });

  it("falls back to compliance admin / admin users when assigned external_user is expired", async () => {
    const result = await resolveProfessionExpiredAlertTargets(
      mockSupabase,
      "tenant-1",
      { id: "prof-1", responsible_party_type: "external_user", responsible_user_id: "ext-expired" },
      ["admin-1"],
      activeMembers,
      activeUsers,
      sampleNotice
    );
    expect(result).toEqual({ mode: "users", userIds: ["admin-1", "ext-comp"] });
  });
});
