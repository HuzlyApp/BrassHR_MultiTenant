import { beforeEach, describe, expect, it, vi } from "vitest";

const smb = vi.hoisted(() => ({ isSmbTenant: vi.fn(async () => true) }));
vi.mock("@/lib/tenant/smb-gating", () => smb);
vi.mock("@/lib/service-area/jobs", () => ({ evaluateJobServiceArea: vi.fn(async () => ({})), requireApplyWorkLocation: vi.fn() }));

import { applySmbDepartmentAndLocation } from "./service";
import type { JobRequisitionInput } from "./types";

const DEPARTMENT_ID = "11111111-1111-4111-8111-111111111111";
const LOCATION_ID = "22222222-2222-4222-8222-222222222222";

type Call = { table: string; filters: Array<[string, string, unknown]> };

/** Minimal Supabase stub: one row per table; records every filter. */
function database(rows: Record<string, Record<string, unknown> | null>, errors: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const from = vi.fn((table: string) => {
    const call: Call = { table, filters: [] };
    calls.push(call);
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        call.filters.push(["eq", column, value]);
        return query;
      },
      is: (column: string, value: unknown) => {
        call.filters.push(["is", column, value]);
        return query;
      },
      maybeSingle: async () => ({ data: rows[table] ?? null, error: errors[table] ?? null }),
    };
    return query;
  });
  return { db: { from } as never, from, calls };
}

const input = (overrides: Partial<JobRequisitionInput> = {}) =>
  ({ departmentId: DEPARTMENT_ID, facilityId: LOCATION_ID, location: "", ...overrides }) as JobRequisitionInput;

const company = { city: "Austin", state: "TX", postal_code: "78701" };

describe("applySmbDepartmentAndLocation", () => {
  beforeEach(() => smb.isSmbTenant.mockResolvedValue(true));

  it("resolves the Location from the canonical facility table, tenant-scoped and not archived (BUG-567)", async () => {
    const { db, from, calls } = database({
      departments: { id: DEPARTMENT_ID, name: "Kitchen" },
      facility: { id: LOCATION_ID, name: "Downtown Bakery", address: "12 Canal St, New Orleans, LA 70112" },
    });

    const result = await applySmbDepartmentAndLocation(db, "tenant-a", input(), true);

    expect(result).toMatchObject({
      departmentId: DEPARTMENT_ID,
      department: "Kitchen",
      facilityId: LOCATION_ID,
      facility: "Downtown Bakery",
    });
    expect(from).not.toHaveBeenCalledWith("facilities");
    expect(calls.find((call) => call.table === "facility")?.filters).toEqual(
      expect.arrayContaining([
        ["eq", "tenant_id", "tenant-a"],
        ["eq", "id", LOCATION_ID],
        ["is", "archived_at", null],
      ])
    );
  });

  it("sets the hidden Job Location from the chosen work site's address", async () => {
    const { db, from } = database({
      departments: { id: DEPARTMENT_ID, name: "Kitchen" },
      facility: { id: LOCATION_ID, name: "Downtown Bakery", address: "12 Canal St, New Orleans, LA 70112" },
      tenants: company,
    });

    const result = await applySmbDepartmentAndLocation(db, "tenant-a", input(), true);

    expect(result).toMatchObject({ location: "New Orleans, LA", postalCode: "70112" });
    expect(from).not.toHaveBeenCalledWith("tenants");
  });

  it("publishes without Department or Location, using the company address", async () => {
    const { db, calls } = database({ tenants: company });

    const result = await applySmbDepartmentAndLocation(
      db,
      "tenant-a",
      input({ departmentId: null, facilityId: null }),
      true
    );

    expect(result).toMatchObject({ departmentId: null, facilityId: null, location: "Austin, TX", postalCode: "78701" });
    expect(calls.find((call) => call.table === "tenants")?.filters).toEqual([["eq", "id", "tenant-a"]]);
  });

  it("keeps an existing job's city when no work site is chosen", async () => {
    const { db, from } = database({ tenants: company });

    const result = await applySmbDepartmentAndLocation(
      db,
      "tenant-a",
      input({ departmentId: null, facilityId: null, location: "Denver, CO" }),
      true
    );

    expect(result).toMatchObject({ location: "Denver, CO" });
    expect(from).not.toHaveBeenCalledWith("tenants");
  });

  it("asks for a work site or company address when no city can be found", async () => {
    const { db } = database({ tenants: { city: null, state: null } });

    await expect(
      applySmbDepartmentAndLocation(db, "tenant-a", input({ departmentId: null, facilityId: null }), true)
    ).rejects.toMatchObject({ fieldErrors: { facilityId: expect.stringContaining("Work Sites") } });
  });

  it("does not need a city for remote jobs or drafts", async () => {
    const { db } = database({ tenants: null });
    const bare = input({ departmentId: null, facilityId: null });

    await expect(applySmbDepartmentAndLocation(db, "tenant-a", { ...bare, jobLocationType: "Remote" }, true)).resolves.toBeDefined();
    await expect(applySmbDepartmentAndLocation(db, "tenant-a", bare, false)).resolves.toMatchObject({ facilityId: null });
  });

  it("rejects a Location that is not an active location of this tenant", async () => {
    const { db } = database({ departments: { id: DEPARTMENT_ID, name: "Kitchen" }, facility: null });

    await expect(applySmbDepartmentAndLocation(db, "tenant-a", input(), true)).rejects.toMatchObject({
      fieldErrors: { facilityId: "Select a location from your organization." },
    });
  });

  it("surfaces a database error instead of treating it as a missing Location", async () => {
    const failure = { message: "boom" };
    const { db } = database({ departments: { id: DEPARTMENT_ID, name: "Kitchen" } }, { facility: failure });

    await expect(applySmbDepartmentAndLocation(db, "tenant-a", input(), true)).rejects.toBe(failure);
  });

  it("leaves Staffing tenants untouched", async () => {
    smb.isSmbTenant.mockResolvedValue(false);
    const { db, from } = database({});
    const staffing = input({ departmentId: null, facilityId: null });

    await expect(applySmbDepartmentAndLocation(db, "tenant-a", staffing, true)).resolves.toBe(staffing);
    expect(from).not.toHaveBeenCalled();
  });
});
