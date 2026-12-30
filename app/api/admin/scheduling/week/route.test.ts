import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET, PATCH, POST } from "./route";
import { loadEmployeeScheduleWeek } from "@/lib/scheduling/employee-schedule-service";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  remove: vi.fn(),
  transition: vi.fn(),
  sb: {},
  auth: { authUser: { id: "staff" }, userId: "staff", role: "admin", godAdmin: false },
  billing: { canViewBilling: true, edition: "staffing" as "smb" | "staffing" },
  managerScope: { isScoped: false, facilityIds: [] as string[], clientIds: [] as string[], facilityNames: [] as string[] },
}));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => mocks.auth }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => mocks.sb }));
vi.mock("@/lib/scheduling/employee-schedule-service", () => ({ createEmployeeScheduleShift: mocks.create, deleteEmployeeScheduleShift: mocks.remove, loadEmployeeScheduleWeek: vi.fn(), updateEmployeeScheduleShift: vi.fn(), transitionEmployeeScheduleShiftStatus: mocks.transition, parseScheduleWeekScope: (value: string | null) => value || "full" }));
vi.mock("@/lib/scheduling/schedule-billing-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/scheduling/schedule-billing-access")>("@/lib/scheduling/schedule-billing-access");
  return { ...actual, resolveScheduleBillingAccess: async () => mocks.billing };
});
vi.mock("@/lib/scheduling/schedule-manager-scope", async () => {
  const actual = await vi.importActual<typeof import("@/lib/scheduling/schedule-manager-scope")>("@/lib/scheduling/schedule-manager-scope");
  return { ...actual, resolveScheduleManagerScope: async () => mocks.managerScope };
});
vi.mock("@/lib/scheduling/scheduling-rules", () => ({
  loadTenantSchedulingRules: async () => ({
    tenantId: "tenant-a",
    availabilityFeedsAutoFill: true,
    requireApprovedCredentials: true,
    availabilityChangesImmediate: true,
    maxHoursPerWeekDefault: 40,
    updatedAt: null,
  }),
}));
const id = "123e4567-e89b-42d3-a456-426614174000";
function request(method: string, body: unknown) { return new NextRequest("http://localhost/api/admin/scheduling/week", { method, body: JSON.stringify(body) }); }
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { authUser: { id: "staff" }, userId: "staff", role: "admin", godAdmin: false };
  mocks.billing = { canViewBilling: true, edition: "staffing" };
  mocks.managerScope = { isScoped: false, facilityIds: [], clientIds: [], facilityNames: [] };
  mocks.create.mockResolvedValue({ id, billRatePerHour: 58 });
  mocks.remove.mockResolvedValue(true);
  mocks.transition.mockResolvedValue({ id, status: "callout", billRatePerHour: 58 });
});
describe("schedule mutations", () => {
  it("requires explicit confirmation before creating a past shift", async () => {
    const response = await POST(request("POST", { workDate: "2000-01-01" }));
    expect(response.status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("accepts a confirmed past shift in the authenticated tenant", async () => {
    expect((await POST(request("POST", { workDate: "2000-01-01", confirmPastDate: true }))).status).toBe(201);
    expect(mocks.create).toHaveBeenCalledWith(
      mocks.sb,
      "tenant-a",
      expect.objectContaining({ confirmPastDate: true }),
      { canOverrideCredentials: true },
    );
  });
  it("deletes only through the authenticated tenant scope", async () => {
    expect((await DELETE(request("DELETE", { id, tenantId: "other" }))).status).toBe(200);
    expect(mocks.remove).toHaveBeenCalledWith(mocks.sb, "tenant-a", id);
  });
  it("rejects invalid deletion IDs without touching storage", async () => {
    expect((await DELETE(request("DELETE", { id: "invalid" }))).status).toBe(400);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("reports a missing shift", async () => {
    mocks.remove.mockResolvedValue(false);
    expect((await DELETE(request("DELETE", { id }))).status).toBe(404);
  });
  it("transitions shift confirmation and call-out state within tenant scope", async () => {
    expect((await PATCH(request("PATCH", { id, action: "callout", reason: "Sick" }))).status).toBe(200);
    expect(mocks.transition).toHaveBeenCalledWith(mocks.sb, "tenant-a", id, "callout", "Sick");
  });
  it("rejects invalid shift status actions", async () => {
    expect((await PATCH(request("PATCH", { id, action: "unknown_action" }))).status).toBe(400);
    expect(mocks.transition).not.toHaveBeenCalled();
  });
});

describe("schedule week billing visibility", () => {
  it("keeps bill rates for Admin on a Staffing week payload", async () => {
    vi.mocked(loadEmployeeScheduleWeek).mockResolvedValue({
      employees: [],
      shifts: [{ id, billRatePerHour: 58 } as never],
      meta: { tenantId: "tenant-a", start: "2026-12-21", end: "2026-12-27", total: 1 },
    });
    const response = await GET(new NextRequest("http://localhost/api/admin/scheduling/week?start=2026-12-21&end=2026-12-27"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      shifts: [{ id, billRatePerHour: 58 }],
      meta: { canViewBilling: true },
    });
  });

  it("omits bill rates when the signed-in role cannot view billing", async () => {
    mocks.billing = { canViewBilling: false, edition: "staffing" };
    vi.mocked(loadEmployeeScheduleWeek).mockResolvedValue({
      employees: [],
      shifts: [{ id, billRatePerHour: 58 } as never],
      meta: { tenantId: "tenant-a", start: "2026-12-21", end: "2026-12-27", total: 1 },
    });
    const payload = await (await GET(new NextRequest("http://localhost/api/admin/scheduling/week?start=2026-12-21&end=2026-12-27"))).json();
    expect(payload.meta.canViewBilling).toBe(false);
    expect(payload.shifts[0].billRatePerHour).toBeUndefined();
  });

  it("enforces scoped manager location access on GET and POST (REM-ADM-05)", async () => {
    mocks.auth = { authUser: { id: "mgr" }, userId: "mgr", role: "manager", godAdmin: false };
    mocks.managerScope = { isScoped: true, facilityIds: ["fac-1"], clientIds: ["client-1"], facilityNames: ["Raleigh"] };
    vi.mocked(loadEmployeeScheduleWeek).mockResolvedValue({
      employees: [],
      shifts: [],
      meta: { tenantId: "tenant-a", start: "2026-12-21", end: "2026-12-27", total: 0 },
    });

    const deniedGet = await GET(
      new NextRequest("http://localhost/api/admin/scheduling/week?start=2026-12-21&end=2026-12-27&facilityId=fac-2"),
    );
    expect(deniedGet.status).toBe(403);

    const allowedGet = await GET(
      new NextRequest("http://localhost/api/admin/scheduling/week?start=2026-12-21&end=2026-12-27"),
    );
    expect(allowedGet.status).toBe(200);
    expect(loadEmployeeScheduleWeek).toHaveBeenCalledWith(
      mocks.sb,
      "tenant-a",
      "2026-12-21",
      "2026-12-27",
      null,
      "full",
      ["fac-1"],
      mocks.managerScope,
    );
    const body = await allowedGet.json();
    expect(body.meta.locationScope).toEqual({ isScoped: true, facilityIds: ["fac-1"], clientIds: ["client-1"] });

    const deniedPost = await POST(request("POST", { facilityId: "fac-2", workDate: "2026-12-22" }));
    expect(deniedPost.status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("exposes canOverrideCredentials in GET meta and blocks credentialOverride for Managers on POST and PATCH", async () => {
    vi.mocked(loadEmployeeScheduleWeek).mockResolvedValue({
      employees: [],
      shifts: [],
      meta: { tenantId: "tenant-a", start: "2026-12-21", end: "2026-12-27", total: 0 },
    });

    // Admin sees canOverrideCredentials: true
    mocks.auth = { authUser: { id: "adm" }, userId: "adm", role: "admin", godAdmin: false };
    const adminMeta = await (await GET(new NextRequest("http://localhost/api/admin/scheduling/week?start=2026-12-21&end=2026-12-27"))).json();
    expect(adminMeta.meta.canOverrideCredentials).toBe(true);

    // Manager sees canOverrideCredentials: false and receives 403 on credentialOverride POST/PATCH
    mocks.auth = { authUser: { id: "mgr" }, userId: "mgr", role: "manager", godAdmin: false };
    const mgrMeta = await (await GET(new NextRequest("http://localhost/api/admin/scheduling/week?start=2026-12-21&end=2026-12-27"))).json();
    expect(mgrMeta.meta.canOverrideCredentials).toBe(false);

    const mgrPostOverride = await POST(request("POST", { facilityId: "fac-1", workDate: "2026-12-22", credentialOverride: true }));
    expect(mgrPostOverride.status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();

    const mgrPatchOverride = await PATCH(request("PATCH", { id, facilityId: "fac-1", credentialOverride: true }));
    expect(mgrPatchOverride.status).toBe(403);
  });
});
