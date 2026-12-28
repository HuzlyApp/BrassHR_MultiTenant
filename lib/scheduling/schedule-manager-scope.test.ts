import { describe, expect, it } from "vitest";
import {
  assertFacilityInScope,
  assertShiftIdsInScope,
  filterFacilitiesByScope,
  filterShiftsByScope,
  isFacilityAllowedByScope,
  resolveScheduleManagerScope,
} from "./schedule-manager-scope";

const TENANT = "10000000-0000-4000-8000-000000000001";
const USER = "10000000-0000-4000-8000-000000000002";
const CLIENT_A = "20000000-0000-4000-8000-000000000001";
const CLIENT_B = "20000000-0000-4000-8000-000000000002";
const FAC_A1 = "30000000-0000-4000-8000-000000000001";
const FAC_A2 = "30000000-0000-4000-8000-000000000002";
const FAC_B1 = "30000000-0000-4000-8000-000000000003";

const FACILITIES = [
  { id: FAC_A1, name: "Raleigh Main Campus", client_id: CLIENT_A },
  { id: FAC_A2, name: "Garner Care Center", client_id: CLIENT_A },
  { id: FAC_B1, name: "Durham Rehab", client_id: CLIENT_B },
];

function mockDb(tables: Record<string, unknown[]>) {
  return {
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        is: () => chain,
        in: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: tables[table] ?? [], error: null }).then(resolve),
      };
      return chain;
    },
  } as never;
}

describe("schedule manager location and client scope (REM-ADM-05)", () => {
  it("leaves Admin, Owner, and God Admin unscoped", async () => {
    const db = mockDb({
      facility_manager_facilities: [{ facility_id: FAC_A1, client_id: CLIENT_A }],
      facility: FACILITIES,
    });

    await expect(resolveScheduleManagerScope(db, { userId: USER, role: "admin", godAdmin: false }, TENANT))
      .resolves.toMatchObject({ isScoped: false });
    await expect(resolveScheduleManagerScope(db, { userId: USER, role: "owner", godAdmin: false }, TENANT))
      .resolves.toMatchObject({ isScoped: false });
    await expect(resolveScheduleManagerScope(db, { userId: USER, role: "manager", godAdmin: true }, TENANT))
      .resolves.toMatchObject({ isScoped: false });
  });

  it("leaves managers with no configured scope rows unscoped for backwards compatibility", async () => {
    const db = mockDb({
      facility_manager_facilities: [],
      external_user_scopes: [],
      facility: FACILITIES,
    });
    const scope = await resolveScheduleManagerScope(db, { userId: USER, role: "manager", godAdmin: false }, TENANT);
    expect(scope.isScoped).toBe(false);
    expect(isFacilityAllowedByScope(scope, FAC_B1)).toBe(true);
  });

  it("expands client-level scopes to all locations of that client and rejects out-of-scope locations with 403", async () => {
    const db = mockDb({
      facility_manager_facilities: [{ facility_id: FAC_A1, client_id: CLIENT_A }],
      external_user_scopes: [],
      facility: FACILITIES,
      employee_schedule_shifts: [{ id: "sh-other", facility_id: FAC_B1 }],
    });

    const scope = await resolveScheduleManagerScope(db, { userId: USER, role: "manager", godAdmin: false }, TENANT);
    expect(scope).toEqual({
      isScoped: true,
      facilityIds: [FAC_A1, FAC_A2],
      clientIds: [CLIENT_A],
      facilityNames: ["Raleigh Main Campus", "Garner Care Center"],
    });

    expect(filterFacilitiesByScope(FACILITIES, scope).map((f) => f.id)).toEqual([FAC_A1, FAC_A2]);
    expect(
      filterShiftsByScope(
        [
          { id: "s1", facilityId: FAC_A1 },
          { id: "s2", facilityId: FAC_B1 },
        ],
        scope,
      ).map((s) => s.id),
    ).toEqual(["s1"]);

    expect(() => assertFacilityInScope(scope, FAC_B1)).toThrow(/outside your assigned scope/i);
    await expect(assertShiftIdsInScope(db, TENANT, scope, ["sh-other"])).rejects.toMatchObject({ status: 403 });
  });

  it("resolves external_user_scopes location entries by facility name or ID", async () => {
    const db = mockDb({
      facility_manager_facilities: [],
      external_user_scopes: [{ scope_type: "location", scope_value: "Durham Rehab", scope_label: "Durham Rehab" }],
      facility: FACILITIES,
    });

    const scope = await resolveScheduleManagerScope(db, { userId: USER, role: "manager", godAdmin: false }, TENANT);
    expect(scope.isScoped).toBe(true);
    expect(scope.facilityIds).toEqual([FAC_B1]);
    expect(scope.clientIds).toEqual([CLIENT_B]);
  });
});
