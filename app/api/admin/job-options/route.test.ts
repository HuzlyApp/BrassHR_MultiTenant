import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ library: vi.fn(), from: vi.fn(), smb: vi.fn(), rows: {} as Record<string, unknown[]>, selects: [] as Array<[string, string]>, filters: [] as Array<[string, string, unknown]> }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff", role: "admin" }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/onboarding/onboarding-libraries", () => ({ resolveOnboardingLibraryForFlows: mocks.library }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/tenant/smb-gating", () => ({ isSmbTenant: mocks.smb }));
import { GET } from "./route";
beforeEach(() => {
  mocks.filters = []; mocks.selects = []; mocks.rows = {}; mocks.smb.mockReset().mockResolvedValue(false); mocks.library.mockReset().mockResolvedValue({ id: "library-a" });
  mocks.from.mockReset().mockImplementation((table: string) => {
    const query = { select: (columns: string) => { mocks.selects.push([table, columns]); return query; }, is: (key: string, value: unknown) => { mocks.filters.push([table, key, value]); return query; }, eq: (key: string, value: unknown) => { mocks.filters.push([table, key, value]); return query; }, or: () => query, order: () => query,
      maybeSingle: async () => ({ data: { id: "tenant-a", name: "QA company" }, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: mocks.rows[table] ?? (table === "onboarding_flows" ? [{ id: "flow-a", name: "Published workflow" }] : []), error: null }).then(resolve) };
    return query;
  });
});
describe("published workflow override options", () => {
  it("uses the same tenant and default library as the Workflows list", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).workflows).toEqual([{ id: "flow-a", name: "Published workflow" }]);
    expect(mocks.filters).toContainEqual(["onboarding_flows", "tenant_id", "tenant-a"]);
    expect(mocks.filters).toContainEqual(["onboarding_flows", "library_id", "library-a"]);
    expect(mocks.filters).toContainEqual(["onboarding_flows", "status", "published"]);
  });
  it("does not fall back to unrelated tenant libraries when the default library is missing", async () => {
    mocks.library.mockResolvedValue(null);
    const response = await GET();
    expect((await response.json()).workflows).toEqual([]);
    expect(mocks.from).not.toHaveBeenCalledWith("onboarding_flows");
  });
});

describe("SMB job location options", () => {
  it("loads canonical facility columns and omits archived locations and clients", async () => {
    mocks.smb.mockResolvedValue(true);
    mocks.rows.facility = [
      { id: "site-a", name: "Active location", client_id: "client-a" },
      { id: "site-b", name: "Archived employer location", client_id: "client-b" },
      { id: "site-c", name: "Independent location", client_id: null },
    ];
    mocks.rows.clients = [{ id: "client-a" }];
    mocks.rows.departments = [{ id: "department-a", name: "Operations" }];
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).locations).toEqual([
      { id: "site-a", name: "Active location" }, { id: "site-c", name: "Independent location" },
    ]);
    expect(mocks.from).not.toHaveBeenCalledWith("facilities");
    expect(mocks.selects).toContainEqual(["facility", "id, name, client_id"]);
    for (const table of ["facility", "clients", "departments"]) {
      expect(mocks.filters).toContainEqual([table, "tenant_id", "tenant-a"]);
    }
    expect(mocks.filters).toContainEqual(["facility", "archived_at", null]);
    expect(mocks.filters).toContainEqual(["clients", "archived_at", null]);
    expect(mocks.filters).toContainEqual(["departments", "is_active", true]);
  });
});
