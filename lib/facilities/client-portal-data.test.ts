import { describe, expect, it, vi } from "vitest";
import { loadClientPortalData } from "./client-portal-data";
import type { FacilityWorkspace } from "./workspace-types";

const workspace = { facilities: [{ id: "north" }, { id: "south" }], people: [{ kind: "worker", person_id: "worker", facility_id: "north" }], managers: [], activity: [] } as unknown as FacilityWorkspace;
function client(rows: unknown[] = [], error: Error | null = null) {
  const filters: [string, unknown][] = [];
  const from = vi.fn(() => chain);
  const chain = { select: vi.fn(() => chain), eq: (key: string, value: unknown) => { filters.push([key, value]); return chain; }, in: (key: string, value: unknown) => { filters.push([key, value]); return chain; },
    order: vi.fn(() => chain), limit: vi.fn(() => chain), maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error }).then(resolve) };
  return { sb: { from } as never, from, filters, chain };
}
describe("client portal records", () => {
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
});
