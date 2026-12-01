import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";
import { Document, Packer, Paragraph } from "docx";
import { POST } from "./route";
const mocks = vi.hoisted(() => ({ upload: vi.fn(), update: vi.fn(), context: vi.fn() }));
vi.mock("@/lib/recruiter-templates/api-helpers", () => ({ requireRecruiterTemplateAdminContext: mocks.context, handleRecruiterTemplateRouteError: (e: unknown) => { throw e; } }));
vi.mock("@/lib/recruiter-templates/service", () => ({ getRecruiterTemplateDetail: async () => ({ status: "draft" }) }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.upload.mockResolvedValue({ error: null });
  const chain: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ error: null }) : () => chain });
  mocks.update.mockReturnValue(chain);
  mocks.context.mockResolvedValue({ tenantId: "tenant-a", auth: { userId: "staff-a" }, supabase: {
    storage: { from: () => ({ upload: mocks.upload }) }, from: () => ({ update: mocks.update }),
  } });
});
async function upload(bytes: Uint8Array | string, name: string, type: string) {
  const form = new FormData(); form.set("file", new File([bytes], name, { type }));
  return POST(new NextRequest("https://qa.test/api/admin/recruiter-templates/template/document", { method: "POST", body: form }), { params: Promise.resolve({ id: "template" }) });
}
describe("BUG-402 template file contents", () => {
  it.each(["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"])("rejects renamed text with allowed MIME %s before storage or update", async (type) => {
    expect((await upload("plain text", type.includes("pdf") ? "fake.pdf" : "fake.docx", type)).status).toBe(400);
    expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
  });
  it("accepts a generated real PDF and scopes its storage path", async () => {
    const pdf = await PDFDocument.create(); pdf.addPage();
    expect((await upload(await pdf.save(), "qa.pdf", "application/pdf")).status).toBe(200);
    expect(mocks.upload).toHaveBeenCalledWith("tenant-a/template/document.pdf", expect.any(Buffer), expect.any(Object));
  });
  it("accepts a generated real DOCX", async () => {
    const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph("QA document")] }] }));
    expect((await upload(new Uint8Array(bytes), "qa.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).status).toBe(200);
  });
});
