import { describe, expect, it, vi } from "vitest";
import { loadClientPortalData } from "./client-portal-data";
import type { FacilityWorkspace } from "./workspace-types";

const workspace = { facilities: [{ id: "north" }, { id: "south" }], people: [{ kind: "worker", person_id: "worker", facility_id: "north" }], managers: [], activity: [] } as unknown as FacilityWorkspace;
function client(rows: unknown[] = [], error: Error | null = null) {
  const filters: [string, unknown][] = [];
  const from = vi.fn(() => chain);
  const chain = { select: vi.fn(() => chain), eq: (key: string, value: unknown) => { filters.push([key, value]); return chain; }, in: (key: string, value: unknown) => { filters.push([key, value]); return chain; }, gte: (key: string, value: unknown) => { filters.push([key, value]); return chain; }, lte: (key: string, value: unknown) => { filters.push([key, value]); return chain; },
    order: vi.fn(() => chain), limit: vi.fn(() => chain), maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error }).then(resolve) };
  return { sb: { from } as never, from, filters, chain };
}
describe("client portal records", () => {
  it("omits disabled People, spend and Time capabilities from reports", async () => {
    const c = client();
    const result=await loadClientPortalData(c.sb,"tenant","actor",workspace,"reports",undefined,new Set(["client_reports"]));
    expect(result.people).toEqual([]);
    expect(result.commercial).toEqual({staffRequests:[],invoices:[],budgets:[]});
    expect(c.from).not.toHaveBeenCalled();
  });
  it.each(["timesheets", "reports"] as const)("scopes %s by tenant, granted facilities, and worker assignment pairs", async view => {
    const c = client([{ id: "allowed", worker_id: "worker", facility_id: "north" }, { id: "unassigned-pair", worker_id: "worker", facility_id: "south" }]);
    const result = await loadClientPortalData(c.sb, "tenant", "actor", workspace, view);
    expect(c.from).toHaveBeenCalledWith("employee_timesheet_entries");
    expect(c.filters).toEqual([["tenant_id", "tenant"], ["facility_id", ["north", "south"]], ["worker_id", ["worker"]]]);
    expect(result.timesheetEntries?.map(e => e.id)).toEqual(["allowed"]);
    expect(c.chain.limit).toHaveBeenCalledWith(200);
    expect(c.chain.select).not.toHaveBeenCalledWith(expect.stringContaining("pay"));
  });
  it.each(["timesheets", "audit-log"] as const)("makes no data queries without facility grants for %s", async view => {
    const c = client();
    await loadClientPortalData(c.sb, "tenant", "actor", { ...workspace, facilities: [] }, view);
    expect(c.from).not.toHaveBeenCalled();
  });
  it("does not query time without assigned workers", async () => {
    const c = client();
    await loadClientPortalData(c.sb, "tenant", "actor", { ...workspace, people: [] }, "timesheets");
    expect(c.from).not.toHaveBeenCalled();
  });
  it("projects audit events without private details and limits them to granted facilities", async () => {
    const c = client(); await loadClientPortalData(c.sb, "tenant", "actor", workspace, "audit-log");
    expect(c.filters).toEqual([["tenant_id", "tenant"], ["facility_id", ["north", "south"]]]);
    expect(c.chain.select).toHaveBeenCalledWith("id,facility_id,occurred_at,action");
  });
  it("loads only the signed-in user's name", async () => {
    const c = client([{ id: "actor", first_name: "Client", last_name: "User" }]);
    const result = await loadClientPortalData(c.sb, "tenant", "actor", workspace, "users-roles");
    expect(c.filters).toEqual([["tenant_id", "tenant"], ["id", "actor"]]);
    expect(result.portalUser?.id).toBe("actor");
  });
  it("propagates database failures instead of presenting an empty result", async () => {
    const c = client([], new Error("unavailable"));
    await expect(loadClientPortalData(c.sb, "tenant", "actor", workspace, "audit-log")).rejects.toThrow("unavailable");
  });
  it("loads schedule shifts scoped by tenant and granted facilities without pay rates", async () => {
    const c = client([{ id: "sh-1", facility_id: "north", department_id: null, worker_id: "worker", work_date: "2026-12-18", start_time: "08:00", end_time: "16:00", title: "Registered Nurse", notes: null, status: "confirmed", tags: ["Float OK"], unpaid_break_minutes: 30, repeat_rule: null }]);
    const namedWorkspace = { ...workspace, facilities: [{ id: "north", name: "North Clinic" }, { id: "south", name: "South Clinic" }] } as unknown as FacilityWorkspace;
    const result = await loadClientPortalData(c.sb, "tenant", "actor", namedWorkspace, "schedule", { start: "2026-12-14", end: "2026-12-20" });
    expect(c.from).toHaveBeenCalledWith("employee_schedule_shifts");
    expect(c.filters).toContainEqual(["tenant_id", "tenant"]);
    expect(c.filters).toContainEqual(["facility_id", ["north", "south"]]);
    expect(c.filters).toContainEqual(["work_date", "2026-12-14"]);
    expect(c.filters).toContainEqual(["work_date", "2026-12-20"]);
    expect(c.chain.select).not.toHaveBeenCalledWith(expect.stringContaining("rate"));
    expect(c.chain.select).not.toHaveBeenCalledWith(expect.stringContaining("pay"));
    expect(result.scheduleShifts?.[0]).toMatchObject({ id: "sh-1", facility_name: "North Clinic", status: "confirmed", unpaid_break_minutes: 30 });
  });
});

it.each(["staff-requests", "people"] as const)("uses only freshly authorized RPC data for %s, never an earlier stale roster", async view => {
  const rpc = vi.fn().mockResolvedValue({data:{facilities:[],client:{id:"verified-client"},requests:[],people:[]},error:null});
  const stale = {...workspace,people:[{person_id:"revoked-person"}]};
  const result = await loadClientPortalData({rpc} as never,"verified-tenant","verified-actor",stale as never,view);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("client_staffing_portal",{
    p_actor:"verified-actor",p_tenant:"verified-tenant",
    p_action:view==="people"?"people":"list",p_payload:view==="people"?{view:"all"}:{},
  });
  expect(result.people).toEqual([]);expect(result.facilities).toEqual([]);
  expect(result.staffingRequests).toEqual([]);
});
