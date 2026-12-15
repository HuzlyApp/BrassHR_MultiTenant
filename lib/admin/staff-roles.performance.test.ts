import { expect, it, vi } from "vitest";
import { loadAssignableStaffRoles } from "./staff-roles";

it("loads custom roles before the system-role request completes and preserves both catalogs", async () => {
  let release!: (value: unknown) => void;
  const pending = new Promise(resolve => { release = resolve; });
  const reads: string[] = [];
  const filters: unknown[][] = [];
  const sb = { from(table: string) {
    const query = {
      select: () => query, order: () => query,
      eq: (column: string, value: unknown) => { filters.push([table, column, value]); return query; },
      then: (resolve: (value: unknown) => unknown) => {
        reads.push(table);
        return (table === "staff_roles" ? pending : Promise.resolve({ data: [{ role_key: "custom", label: "Custom role", is_admin: false }], error: null })).then(resolve);
      },
    };
    return query;
  } };
  const loading = loadAssignableStaffRoles(sb as never, "tenant-a");
  try {
    await vi.waitFor(() => expect(reads).toContain("tenant_roles"));
  } finally {
    release({ data: [{ key: "hr", label: "HR", storage_key: "hr", is_staff: true, is_assignable: true }], error: null });
  }
  expect((await loading).map(role => role.key)).toEqual(["hr", "custom"]);
  expect(filters).toContainEqual(["tenant_roles", "tenant_id", "tenant-a"]);
  expect(filters).toContainEqual(["tenant_roles", "is_system", false]);
});
