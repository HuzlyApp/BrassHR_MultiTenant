import { expect, it, vi } from "vitest";
import { loadClientFacilityRoster } from "./client-roster";
import type { FacilityWorkspace } from "./workspace-types";
const workspace = { facilities: [{ id: "assigned", name: "Assigned", can_manage_assignments: false }], people: [], managers: [], activity: [], isManager: true, isClient: true } as FacilityWorkspace;
function client(error = false) {
  const rows: Record<string, unknown[]> = {
    facility_people: [{ id: "a", facility_id: "assigned", applicant_id: "applicant", assigned_at: "today" }, { id: "w", facility_id: "assigned", worker_id: "worker", assigned_at: "today" }],
    facility_manager_facilities: [{ user_id: "manager", facility_id: "assigned", assigned_at: "today" }, { user_id: "other-client", facility_id: "assigned", assigned_at: "today" }],
    worker: [{ id: "applicant", first_name: "Applicant", city: "Austin", state: "TX" }], workers: [{ id: "worker", first_name: "Worker", location: "Austin" }], user_roles: [{ user_id: "manager" }], users: [{ id: "manager", first_name: "Manager" }, { id: "other-client", first_name: "Hidden" }],
  };
  const queries: { table: string; filters: [string, unknown][] }[] = [];
  const from = vi.fn((table: string) => {
    const record = { table, filters: [] as [string, unknown][] }; queries.push(record);
    const chain = { select: () => chain, eq: (key: string, value: unknown) => { record.filters.push([key, value]); return chain; }, in: (key: string, value: unknown) => { record.filters.push([key, value]); return chain; }, is: () => chain,
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows[table], error: error ? new Error("database unavailable") : null }).then(resolve) };
    return chain;
  }); return { sb: { from } as never, queries, from };
}
it("projects only assigned people and active facility managers with tenant filters on every query", async () => {
  const { sb, queries } = client();
  const result = await loadClientFacilityRoster(sb, "tenant", workspace, "assigned");
  expect(result.people.map(p => [p.person_id, p.kind])).toEqual([["applicant", "applicant"], ["worker", "worker"]]);
  expect(result.managers.map(m => m.user_id)).toEqual(["manager"]);
  expect(result.managers[0].can_manage_assignments).toBe(false);
  for (const query of queries) expect(query.filters).toContainEqual(["tenant_id", "tenant"]);
  for (const query of queries.filter(q => ["facility_people", "facility_manager_facilities"].includes(q.table))) expect(query.filters).toContainEqual(["facility_id", ["assigned"]]);
  expect(result.people[0]).not.toHaveProperty("email");
});
it.each(["outside", undefined])("does not query people without an authorized facility (%s)", async id => {
  const { sb, from } = client();
  const result = await loadClientFacilityRoster(sb, "tenant", id ? workspace : { ...workspace, facilities: [] }, id);
  expect(result.people).toEqual([]); expect(result.managers).toEqual([]); expect(from).not.toHaveBeenCalled();
});
it("fails closed on database errors", async () => {
  await expect(loadClientFacilityRoster(client(true).sb, "tenant", workspace)).rejects.toThrow("database unavailable");
});
