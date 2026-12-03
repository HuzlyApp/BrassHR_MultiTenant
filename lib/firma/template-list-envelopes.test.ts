import { afterEach, expect, it, vi } from "vitest";
import { listFirmaTemplateFields, listFirmaTemplateUsers } from "./client";
afterEach(() => {vi.unstubAllGlobals(); vi.unstubAllEnvs();});
it.each(["results", "fields", "array"])("reads template fields in the %s envelope (BUG-362)", async envelope => {
  vi.stubEnv("FIRMA_API_KEY", "mock-only");
  const fields = [{id: "field-a", type: "signature", required: true, assigned_to_user_id: "signer-a"}];
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(envelope === "array" ? fields : {[envelope]: fields})));
  expect(await listFirmaTemplateFields("template-a", "workspace-a")).toEqual(fields);
});
it("reads the documented results envelope for template signers", async () => {
  vi.stubEnv("FIRMA_API_KEY", "mock-only");
  const users = [{id: "signer-a", designation: "Signer", order: 1}];
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({results: users})));
  expect(await listFirmaTemplateUsers("template-a", "workspace-a")).toEqual(users);
});
it("normalizes the provider recipient_id into the signing assignment", async () => {
  vi.stubEnv("FIRMA_API_KEY", "mock-only");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({results: [{id: "field-a", type: "signature", required: true, recipient_id: "signer-a"}]})));
  expect(await listFirmaTemplateFields("template-a", "workspace-a")).toEqual([
    expect.objectContaining({assigned_to_user_id: "signer-a", recipient_id: "signer-a"}),
  ]);
});
