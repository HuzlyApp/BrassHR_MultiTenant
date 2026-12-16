import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), external: vi.fn(), tenant: vi.fn(), from: vi.fn(), calls: [] as unknown[][] }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: m.auth }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: m.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: m.from }) }));
vi.mock("@/lib/auth/external-users", () => ({ resolveExternalUserAccess: m.external }));
import { GET } from "./route";
beforeEach(() => { vi.clearAllMocks(); m.calls = []; m.external.mockResolvedValue({ isExternal: false }); m.auth.mockResolvedValue({ userId: "manager" }); m.tenant.mockResolvedValue("verified-tenant");
  m.from.mockImplementation((table: string) => { m.calls.push(["from", table]); const q = { select: (columns: string) => { m.calls.push(["select",columns]); return q; }, eq: (key: string, value: unknown) => { m.calls.push([key,value]); return q; }, order: async () => ({ data: [{ id: "department", name: "Bakery" }], error: null }) }; return q; });
});
it("returns only department filter IDs/names under the verified staff tenant", async () => {
  expect(await (await GET()).json()).toEqual({ departments: [{ id: "department", name: "Bakery" }] });
  expect(m.calls).toContainEqual(["select", "id, name"]); expect(m.calls).toContainEqual(["tenant_id", "verified-tenant"]); expect(m.calls).toContainEqual(["is_active",true]);
});
it("preserves denied People access before querying departments", async () => {
  m.auth.mockResolvedValue(NextResponse.json({}, { status: 403 })); expect((await GET()).status).toBe(403); expect(m.from).not.toHaveBeenCalled();
});
it("never queries departments without an authorized tenant", async () => {
  m.tenant.mockResolvedValue(null); expect((await GET()).status).toBe(400); expect(m.from).not.toHaveBeenCalled();
});

it("does not expose the tenant-wide catalog to externally scoped viewers", async () => { m.external.mockResolvedValue({ isExternal: true }); expect(await (await GET()).json()).toEqual({ departments: [] }); expect(m.from).not.toHaveBeenCalled(); });
