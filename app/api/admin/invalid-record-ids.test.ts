import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: mocks.auth }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/tenant/smb-gating", () => ({ requireStaffingEdition: async () => null, isSmbTenant: async () => false, redactStaffingJobFields: (value: unknown) => value }));
import { GET as job } from "./jobs/[id]/route";
import { GET as client } from "./clients/[clientId]/route";
import { GET as worker } from "./worker-profile/route";
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ userId: "staff-a", role: "admin" }); });
describe("malformed detail record IDs", () => {
  it.each(["0", "not-a-real-id"])("returns the canonical 404 before database lookup for %s", async (id) => {
    const jobs = await job(new Request("https://qa.test/api/admin/jobs/" + id), { params: Promise.resolve({ id }) });
    const clients = await client(new NextRequest("https://qa.test/api/admin/clients/" + id), { params: Promise.resolve({ clientId: id }) });
    const workers = await worker(new NextRequest("https://qa.test/api/admin/worker-profile?workerId=" + id));
    for (const [response, message] of [[jobs, "Job not found"], [clients, "Client not found"], [workers, "Worker not found"]] as const) {
      expect(response.status).toBe(404); expect(await response.json()).toEqual({ error: message });
    }
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("keeps job and client detail authentication ahead of lookup", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    expect((await job(new Request("https://qa.test/api/admin/jobs/0"), { params: Promise.resolve({ id: "0" }) })).status).toBe(401);
    expect((await client(new NextRequest("https://qa.test/api/admin/clients/0"), { params: Promise.resolve({ clientId: "0" }) })).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
