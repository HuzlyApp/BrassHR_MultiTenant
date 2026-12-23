import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET, PATCH, POST } from "./route";
import { loadEmployeeScheduleWeek } from "@/lib/scheduling/employee-schedule-service";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  remove: vi.fn(),
  transition: vi.fn(),
  sb: {},
  auth: { authUser: { id: "staff" }, role: "admin", godAdmin: false },
  billing: { canViewBilling: true, edition: "staffing" as "smb" | "staffing" },
}));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => mocks.auth }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => mocks.sb }));
vi.mock("@/lib/scheduling/employee-schedule-service", () => ({ createEmployeeScheduleShift: mocks.create, deleteEmployeeScheduleShift: mocks.remove, loadEmployeeScheduleWeek: vi.fn(), updateEmployeeScheduleShift: vi.fn(), transitionEmployeeScheduleShiftStatus: mocks.transition, parseScheduleWeekScope: (value: string | null) => value || "full" }));
vi.mock("@/lib/scheduling/schedule-billing-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/scheduling/schedule-billing-access")>("@/lib/scheduling/schedule-billing-access");
  return { ...actual, resolveScheduleBillingAccess: async () => mocks.billing };
});
const id = "123e4567-e89b-42d3-a456-426614174000";
function request(method: string, body: unknown) { return new NextRequest("http://localhost/api/admin/scheduling/week", { method, body: JSON.stringify(body) }); }
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { authUser: { id: "staff" }, role: "admin", godAdmin: false };
  mocks.billing = { canViewBilling: true, edition: "staffing" };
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
    expect(mocks.create).toHaveBeenCalledWith(mocks.sb, "tenant-a", expect.objectContaining({ confirmPastDate: true }));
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
});
