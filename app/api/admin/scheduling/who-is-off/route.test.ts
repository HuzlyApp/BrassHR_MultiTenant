import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({
  filters: [] as unknown[][],
  timeOffRows: [] as unknown[],
  tableRows: {} as Record<string, unknown[]>,
}));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ authUser: { id: "staff" } }) }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }) }));
vi.mock("@/lib/scheduling/time-off-service", () => ({
  loadScheduledTimeOff: async () => [],
  tenantTimeOffQuery: () => {
    const query: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve({ data: state.timeOffRows, error: null }) : () => query });
    return query;
  },
}));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: (table: string) => {
  const query: object = new Proxy({}, { get: (_, key) => key === "then"
    ? (resolve: (value: unknown) => void) => {
        if (state.tableRows[table]) {
          resolve({ data: state.tableRows[table], error: null });
          return;
        }
        resolve({ data: state.filters.some(f => f[1] === "is" && f[2] === "archived_at" && f[3] === null) ? [{ id: "active", name: "Active" }, { id: "hidden", name: "Archived client facility", client_id: "client-a", clients: { tenant_id: "tenant-a", archived_at: "2026-01-01" } }] : [{ id: "archived", name: "Archived" }], error: null });
      }
    : (...args: unknown[]) => { state.filters.push([table, key, ...args]); return query; } });
  return query;
} }) }));
import { GET } from "./route";
it("only offers unarchived facilities in the current tenant", async () => {
  state.filters = [];
  state.timeOffRows = [];
  state.tableRows = {};
  const response = await GET(new NextRequest("http://localhost/api/admin/scheduling/who-is-off?start=2027-03-01&end=2027-03-07"));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ facilities: [{ id: "active", name: "Active" }] });
  expect(state.filters).toContainEqual(["facility", "eq", "tenant_id", "tenant-a"]);
});

it("resolves Client and Location from worker_shift_assignments and shifts without using personal home location", async () => {
  state.filters = [];
  state.timeOffRows = [
    {
      id: "to-1",
      worker_id: "cand-1",
      facility_id: null,
      off_type: "Sick Leave",
      start_date: "2026-12-28",
      end_date: "2026-12-28",
      days: 1,
      worker: { first_name: "Subhash", last_name: "Inampudi", job_role: "Product Owner" },
      facility: null,
    },
  ];
  state.tableRows = {
    facility: [
      {
        id: "fac-1",
        name: "check new Facility",
        client_id: "cli-1",
        clients: { company_name: "test client", tenant_id: "tenant-a", archived_at: null },
      },
    ],
    job_applications: [],
    worker: [{ id: "cand-1", user_id: "user-1" }],
    workers: [{ id: "emp-1", candidate_id: "cand-1", department: null }],
    worker_shift_assignments: [
      {
        worker_id: "user-1",
        shift_id: "shift-1",
        facility_id: null,
        client_id: null,
        status: "active",
        assigned_at: "2026-12-20T00:00:00Z",
      },
    ],
    shifts: [{ id: "shift-1", facility_id: "fac-1", client_id: "cli-1", department_id: "dept-1" }],
    employee_schedule_shifts: [],
    facility_people: [],
    departments: [{ id: "dept-1", name: "Engineering" }],
    clients: [{ id: "cli-1", company_name: "test client" }],
  };

  const response = await GET(new NextRequest("http://localhost/api/admin/scheduling/who-is-off?start=2026-12-27&end=2027-01-02"));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.records[0]).toMatchObject({
    name: "Subhash Inampudi",
    facilityId: "fac-1",
    facility: "check new Facility",
    clientName: "test client",
    departmentName: "Engineering",
  });
});
