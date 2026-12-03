import { afterEach, expect, it, vi } from "vitest";
import { clearFirmaWorkspaceApiKeyCache, listFirmaTemplateFields, listFirmaTemplateUsers } from "./client";
afterEach(() => {clearFirmaWorkspaceApiKeyCache(); vi.unstubAllGlobals(); vi.unstubAllEnvs();});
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
it("uses only the requested tenant workspace key when a company key cannot read its template (BUG-362)", async () => {
  vi.stubEnv("FIRMA_API_KEY", "company-key");
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/workspaces")) return Response.json([{id: "workspace-a", api_key: "workspace-key"}, {id: "foreign-workspace", api_key: "foreign-key"}]);
    if ((init?.headers as Record<string,string>).Authorization === "workspace-key") return Response.json({results: [{id: "field-a",type: "signature",recipient_id: "signer-a"}]});
    return Response.json({error: "Template not found"}, {status: 404});
  });
  vi.stubGlobal("fetch", fetch);
  expect(await listFirmaTemplateFields("template-a", "workspace-a")).toEqual([expect.objectContaining({assigned_to_user_id: "signer-a"})]);
  expect(fetch.mock.calls.filter(([,init])=>(init?.headers as Record<string,string>).Authorization === "foreign-key")).toHaveLength(0);
  expect(fetch.mock.calls).toHaveLength(3);
});
