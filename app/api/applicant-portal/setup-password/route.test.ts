import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ send: vi.fn(), tenant: vi.fn(), applicant: vi.fn(), mutateAuth: vi.fn() }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ auth: { admin: { updateUserById: mocks.mutateAuth, createUser: mocks.mutateAuth } } }) }));
vi.mock("@/lib/applicant-portal", () => ({ resolveTenantIdForApplicantPortal: mocks.tenant, findApplicantByEmail: mocks.applicant }));
vi.mock("@/lib/applicant-portal/send-access-email", () => ({ sendApplicantPortalAccessEmail: mocks.send }));
vi.mock("@/lib/security/rate-limit", () => ({ enforceRateLimit: async () => null }));
import { POST } from "./route";
function request(origin = "https://example.com") {
  return new NextRequest("https://example.com/api/applicant-portal/setup-password", { method: "POST",
    headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify({ email: "candidate@example.com", tenantSlug: "clinic", password: "attacker-password" }) });
}
beforeEach(() => { vi.clearAllMocks(); mocks.tenant.mockResolvedValue("tenant"); mocks.applicant.mockResolvedValue({ id: "worker" }); mocks.send.mockResolvedValue({ sent: true }); });
describe("BUG-426 verified password setup", () => {
  it("sends an email ownership link without setting a password or confirming an email", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ verificationRequired: true });
    expect(mocks.mutateAuth).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledWith(expect.anything(), { tenantId: "tenant", workerId: "worker", origin: "https://example.com" });
  });
  it("rejects a foreign origin before sending", async () => { expect((await POST(request("https://evil.example"))).status).toBe(403); expect(mocks.send).not.toHaveBeenCalled(); });
  it("rejects an unknown organization before looking up an applicant", async () => { mocks.tenant.mockResolvedValue(null); expect((await POST(request())).status).toBe(404); expect(mocks.applicant).not.toHaveBeenCalled(); });
  it("reports delivery failure without pretending the account is verified", async () => { mocks.send.mockResolvedValue({ sent: false }); expect((await POST(request())).status).toBe(502); expect(mocks.mutateAuth).not.toHaveBeenCalled(); });
});
