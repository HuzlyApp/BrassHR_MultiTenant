import { beforeEach, expect, it, vi } from "vitest";
import { publishRecruiterTemplate } from "./service";
const mocks = vi.hoisted(() => ({ fields: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/firma/resolve-tenant-workspace", () => ({
  resolveTenantFirmaWorkspaceId: async () => "workspace-a", isStoredFirmaWorkspaceMismatch: () => false,
}));
vi.mock("@/lib/firma/client", async original => ({
  ...await original<typeof import("@/lib/firma/client")>(), isFirmaConfigured: () => true,
  getFirmaTemplate: async () => ({id: "firma-a", document_url: "https://example.test/document.pdf", document_url_expires_at: "2099-01-01T00:00:00Z"}),
  listFirmaTemplateFields: mocks.fields,
}));
const template = {
  id: "template-a", tenant_id: "tenant-a", name: "Agreement", category: "contractor_agreement", status: "draft",
  document_storage_path: "tenant-a/document.pdf", firma_template_id: "firma-a", firma_workspace_id: "workspace-a",
  firma_settings: {synced_document_storage_path: "tenant-a/document.pdf", synced_document_url_expires_at: "2099-01-01T00:00:00Z"},
};
function database() {
  return {from: (table: string) => {
    const q = {select: () => q, eq: () => q, maybeSingle: async () => ({data: template, error: null}),
      update: (patch: unknown) => {mocks.update(patch); return q;},
      order: async () => ({data: table === "recruiter_template_roles" ? [{role_key: "candidate", designation: "Signer", signing_order: 1}] : [], error: null}),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({error: null}).then(resolve),
    }; return q;
  }} as never;
}
beforeEach(() => {mocks.fields.mockReset(); mocks.update.mockReset();});
it.each([[], [{type: "text", required: true, assigned_to_user_id: "signer-a"}], [{type: "signature", required: false, assigned_to_user_id: "signer-a"}], [{type: "signature", required: true}]].map(fields => ({fields})))(
  "blocks publishing a template without a required assigned signature (BUG-362): $fields", async ({fields}) => {
    mocks.fields.mockResolvedValue(fields);
    await expect(publishRecruiterTemplate(database(), "tenant-a", "template-a", "staff-a")).rejects.toMatchObject({code: "PUBLISH_BLOCKED"});
    expect(mocks.update.mock.calls.some(([patch]) => patch.status === "active")).toBe(false);
  }
);
it("allows a required signature assigned to its signer", async () => {
  mocks.fields.mockResolvedValue([{type: "signature", required: true, assigned_to_user_id: "signer-a"}]);
  await publishRecruiterTemplate(database(), "tenant-a", "template-a", "staff-a");
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({status: "active"}));
});
