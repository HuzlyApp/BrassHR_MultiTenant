import { describe, expect, it } from "vitest";
import { documentAccessLink, documentPreviewLink } from "./document-access-link";

const row = { id: "slot", stepType: null, submittedDocumentId: null, legacyDocumentKey: null };
const file = { id: "file-id", url: "https://storage.invalid/private.pdf?token=secret" };
describe("BUG-410 document access links", () => {
  it.each([
    [{ id: "resume" }, "resume", "resume"],
    [{ stepType: "resume_upload" }, "resume", "resume"],
    [{ submittedDocumentId: "submission" }, "required", "submission"],
    [{ id: "profession-doc-definition" }, "profession", "file-id"],
    [{ legacyDocumentKey: "ssn_url" }, "legacy", "ssn_url"],
  ] as const)("routes supported persisted files through authorized audit access: %s", (patch, source, id) => {
    const href = documentAccessLink("worker-id", { ...row, ...patch }, file)!;
    const url = new URL(href, "https://qa.invalid");
    expect(url.searchParams.get("source")).toBe(source);
    expect(url.searchParams.get("id")).toBe(id);
    expect(url.searchParams.get("workerId")).toBe("worker-id");
    expect(url.searchParams.get("action")).toBe("download");
    expect(url.searchParams.get("redirect")).toBe("true");
    expect(href).not.toContain("secret");
    expect(new URL(documentPreviewLink(href), url).searchParams.get("action")).toBe("view");
  });
  it("uses the submission rather than confusing it with a profession upload", () => {
    const href = documentAccessLink("worker", { ...row, id: "profession-doc-slot", submittedDocumentId: "file-id" }, file)!;
    expect(href).toContain("source=required");
  });
  it("keeps legacy profession fallbacks tied to their stored document field", () => {
    const href = documentAccessLink("worker", { ...row, id: "profession-doc-slot", legacyDocumentKey: "document_url" }, { ...file, id: "legacy-slot" })!;
    expect(href).toContain("source=legacy");
  });
  it("does not emit unaudited links for unrecognized persisted files", () => {
    expect(documentAccessLink("worker", row, file)).toBeNull();
    expect(documentAccessLink("worker", row, { ...file, url: null })).toBeNull();
  });
  it("preserves local upload previews without treating them as stored document access", () => {
    expect(documentAccessLink("worker", row, { ...file, url: "blob:local" })).toBe("blob:local");
    expect(documentPreviewLink("blob:local")).toBe("blob:local");
  });
});
