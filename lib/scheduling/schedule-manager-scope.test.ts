import { describe, expect, it } from "vitest";
import {
  assertCanOverrideScheduleCredentials,
  assertClientInScope,
  assertFacilityInScope,
  assertShiftIdsInScope,
  assertWorkerInScheduleScope,
  canOverrideScheduleCredentials,
  filterFacilitiesByScope,
  filterShiftsByScope,
  isClientAllowedByScope,
  isFacilityAllowedByScope,
  resolveScheduleManagerScope,
  resolveScopedWorkerIds,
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

  it("fails closed when a manager has no configured scope rows", async () => {
    const db = mockDb({
      facility_manager_facilities: [],
      external_user_scopes: [],
      facility: FACILITIES,
    });
    const scope = await resolveScheduleManagerScope(db, { userId: USER, role: "manager", godAdmin: false }, TENANT);
    expect(scope.isScoped).toBe(true);
    expect(scope.facilityIds).toEqual([]);
    expect(isFacilityAllowedByScope(scope, FAC_B1)).toBe(false);
  });

  it("leaves other unassigned staff unscoped", async () => {
    const db = mockDb({
      facility_manager_facilities: [],
      external_user_scopes: [],
      facility: FACILITIES,
    });
    const scope = await resolveScheduleManagerScope(db, { userId: USER, role: "hr", godAdmin: false }, TENANT);
    expect(scope.isScoped).toBe(false);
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

  it("restricts credential override strictly to Admin, Owner, and God Admin", () => {
    expect(canOverrideScheduleCredentials({ role: "admin", godAdmin: false })).toBe(true);
    expect(canOverrideScheduleCredentials({ role: "owner", godAdmin: false })).toBe(true);
    expect(canOverrideScheduleCredentials({ role: "manager", godAdmin: true })).toBe(true);

    expect(canOverrideScheduleCredentials({ role: "manager", godAdmin: false })).toBe(false);
    expect(canOverrideScheduleCredentials({ role: "hr", godAdmin: false })).toBe(false);
    expect(canOverrideScheduleCredentials({ role: "recruiter", godAdmin: false })).toBe(false);
    expect(canOverrideScheduleCredentials({ role: "scheduler", godAdmin: false })).toBe(false);

    expect(() => assertCanOverrideScheduleCredentials({ role: "manager", godAdmin: false })).toThrow(/Only an Admin/i);
  });

  it("enforces client scope and worker location association assertions", async () => {
    const scope = {
      isScoped: true,
      facilityIds: [FAC_A1],
      clientIds: [CLIENT_A],
      facilityNames: ["Raleigh Main Campus"],
    };
    expect(isClientAllowedByScope(scope, CLIENT_A)).toBe(true);
    expect(isClientAllowedByScope(scope, CLIENT_B)).toBe(false);
    expect(() => assertClientInScope(scope, CLIENT_B)).toThrow(/outside your assigned scope/i);

    const db = {
      from: (table: string) => {
        const filters: Array<(row: Record<string, unknown>) => boolean> = [];
        const tables: Record<string, Array<Record<string, unknown>>> = {
          workers: [
            { id: "w-in", tenant_id: TENANT, candidate_id: "c-in" },
            { id: "w-out", tenant_id: TENANT, candidate_id: "c-out" },
          ],
          employee_schedule_shifts: [
            { tenant_id: TENANT, worker_id: "w-in", facility_id: FAC_A1 },
            { tenant_id: TENANT, worker_id: "w-out", facility_id: FAC_B1 },
          ],
          facility_people: [],
          worker_shift_assignments: [],
          worker_qualifications: [],
        };
        const exec = () => ({
          data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))),
          error: null,
        });
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return chain; },
          neq: (c: string, v: unknown) => { filters.push((r) => r[c] !== v); return chain; },
          in: (c: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[c])); return chain; },
          not: () => chain,
          or: (expr: string) => {
            const idPart = expr.match(/id\.eq\.([^,]+)/)?.[1];
            const candPart = expr.match(/candidate_id\.eq\.([^,]+)/)?.[1];
            filters.push((r) => r.id === idPart || r.candidate_id === candPart);
            return chain;
          },
          limit: () => chain,
          maybeSingle: () => Promise.resolve({ data: exec().data[0] ?? null, error: null }),
          then: (res: (v: unknown) => unknown) => Promise.resolve(exec()).then(res),
        };
        return chain;
      },
    } as never;

    const sets = await resolveScopedWorkerIds(db, TENANT, scope);
    expect(sets?.employmentWorkerIds.has("w-in")).toBe(true);
    expect(sets?.candidateWorkerIds.has("c-in")).toBe(true);
    expect(sets?.employmentWorkerIds.has("w-out")).toBe(false);

    await expect(assertWorkerInScheduleScope(db, TENANT, scope, "w-in")).resolves.toBeUndefined();
    await expect(assertWorkerInScheduleScope(db, TENANT, scope, "w-out")).rejects.toMatchObject({ status: 403 });
  });
});
