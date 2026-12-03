import { expect, it } from "vitest";
import { loadFacilitiesForTenant } from "./facility-management-service";
it("includes archived-client facilities in the archived view while omitting them from active facilities", async () => {
  const filters: unknown[][] = [];
  const db = { from: (table: string) => {
    const query: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ error: null, data: table === "facility" ? [{ id: "facility-a", tenant_id: "tenant-a", client_id: "archived-client", name: "Archived facility" }] : [] }) : (...args: unknown[]) => { filters.push([table, key, ...args]); return query; } });
    return query;
  } };
  expect((await loadFacilitiesForTenant(db as never, "tenant-a", undefined, true)).facilities.map(f => f.id)).toEqual(["facility-a"]);
  expect(filters).toContainEqual(["facility", "not", "archived_at", "is", null]);
  expect((await loadFacilitiesForTenant(db as never, "tenant-a")).facilities).toEqual([]);
  expect(filters).toContainEqual(["facility", "eq", "tenant_id", "tenant-a"]);
});
