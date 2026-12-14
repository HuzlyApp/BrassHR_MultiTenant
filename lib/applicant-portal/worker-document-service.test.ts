import { describe, expect, it } from "vitest";
import {
  applicantDocumentLists,
  inferUploaderFromStoragePath,
} from "@/lib/applicant-portal/worker-document-service";

describe("inferUploaderFromStoragePath", () => {
  it("treats portal paths as worker uploads", () => {
    expect(
      inferUploaderFromStoragePath(
        "portal/11111111-1111-4111-8111-111111111111/other/file.pdf"
      )
    ).toEqual({ role: "Worker", userId: null });
  });

  it("treats admin paths as recruiter uploads and reads staff id when present", () => {
    const staffId = "22222222-2222-4222-8222-222222222222";
    expect(
      inferUploaderFromStoragePath(
        `tenant/worker/admin/${staffId}/drivers_license_url/file.pdf`
      )
    ).toEqual({ role: "Admin", userId: staffId });
  });

  it("treats older admin paths without a staff id as recruiter uploads", () => {
    expect(
      inferUploaderFromStoragePath("tenant/worker/admin/drivers_license_url/file.pdf")
    ).toEqual({ role: "Admin", userId: null });
  });
});

describe("applicantDocumentLists", () => {
  it("keeps an uploaded other file when the latest application is closed", () => {
    const lists = applicantDocumentLists(
      [{ id: "doc-1", source: "portal", title: "QA-TEST Roundeleven worker doc" }],
      [{ id: "req-1", title: "License" }],
      true
    );
    expect(lists.portalDocuments).toEqual([
      { id: "doc-1", source: "portal", title: "QA-TEST Roundeleven worker doc" },
    ]);
    expect(lists.missingRequired).toEqual([]);
    expect(lists.documentsLocked).toBe(true);
  });
});
