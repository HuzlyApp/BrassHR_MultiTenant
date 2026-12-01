import { describe, expect, it, vi } from "vitest";
import { saveStaffLegacyDocumentUpload, saveStaffProfessionDocumentUpload, saveStaffRequiredDocumentUpload } from "./staff-document-upload";

describe("BUG-460 staff document spoofing", () => {
  it.each(["pdf", "jpg", "png"])("rejects renamed text .%s through all three upload paths before querying or writing", async (ext) => {
    const from = vi.fn(); const storageFrom = vi.fn();
    const db = { from, storage: { from: storageFrom } } as never;
    const file = new File(["renamed plain text"], `fake.${ext}`, { type: ext === "pdf" ? "application/pdf" : `image/${ext === "jpg" ? "jpeg" : ext}` });
    const input = { tenantId: "tenant-a", workerId: "worker-a", actorUserId: "staff-a", file };
    for (const result of [
      await saveStaffLegacyDocumentUpload(db, { ...input, column: "document_url" }),
      await saveStaffProfessionDocumentUpload(db, { ...input, professionDocumentId: "field-a" }),
      await saveStaffRequiredDocumentUpload(db, { ...input, requiredDocumentId: "field-a", uploadedByUserId: "staff-a" }),
    ]) expect(result).toMatchObject({ ok: false, status: 400, error: "File contents do not match an allowed document type." });
    expect(from).not.toHaveBeenCalled(); expect(storageFrom).not.toHaveBeenCalled();
  });
  it("rejects empty files immediately", async () => {
    const from = vi.fn();
    expect(await saveStaffProfessionDocumentUpload({ from } as never, {
      tenantId: "tenant-a", workerId: "worker-a", actorUserId: "staff-a", professionDocumentId: "field-a", file: new File([], "empty.pdf", { type: "application/pdf" }),
    })).toMatchObject({ ok: false, status: 400 });
    expect(from).not.toHaveBeenCalled();
  });
});
