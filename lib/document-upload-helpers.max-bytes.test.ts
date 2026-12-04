import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_REQUIRED_FILE_UPLOAD_BYTES,
  maxRequiredFileUploadLabel,
  resolveMaxRequiredFileUploadBytes,
} from "@/lib/document-upload-helpers";
import {
  isSensitiveDocumentFormKind,
  sensitiveDocumentFieldAlias,
} from "@/lib/admin/sensitive-document-kinds";
import { unifiedDocumentTypeLabel } from "@/lib/professions/profession-documents";

describe("BUG-458 document upload ceiling", () => {
  it("defaults to 4 MB when env is unset", () => {
    expect(DEFAULT_MAX_REQUIRED_FILE_UPLOAD_BYTES).toBe(4 * 1024 * 1024);
    expect(resolveMaxRequiredFileUploadBytes()).toBe(4 * 1024 * 1024);
    expect(maxRequiredFileUploadLabel()).toBe("4 MB");
  });
});

describe("BUG-411 sensitive document kinds", () => {
  it("maps identity kinds to legacy documentField aliases", () => {
    expect(isSensitiveDocumentFormKind("ssn_card")).toBe(true);
    expect(isSensitiveDocumentFormKind("drivers_license")).toBe(true);
    expect(isSensitiveDocumentFormKind("i9")).toBe(true);
    expect(isSensitiveDocumentFormKind("other")).toBe(false);
    expect(sensitiveDocumentFieldAlias("ssn_card")).toBe("ssn_front");
    expect(sensitiveDocumentFieldAlias("drivers_license")).toBe("dl_front");
    expect(sensitiveDocumentFieldAlias("i9")).toBe("agreement_i9");
  });

  it("labels identity kinds for the Add Document type list", () => {
    expect(unifiedDocumentTypeLabel("ssn_card")).toBe("SSN card");
    expect(unifiedDocumentTypeLabel("drivers_license")).toBe("Driver's license");
    expect(unifiedDocumentTypeLabel("i9")).toBe("I-9");
  });
});
