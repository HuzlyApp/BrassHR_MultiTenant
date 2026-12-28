import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listTenantAssignments } from "./assignment-service";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import { loadFacilityDepartments } from "@/lib/facilities/location-service";

vi.mock("@/lib/tenant/smb-gating", () => ({ isSmbTenant: vi.fn() }));
vi.mock("@/lib/facilities/location-service", () => ({ loadFacilityDepartments: vi.fn() }));

const tenantId = "assignment-test-tenant";
type Result = { data: unknown[] | null; error: { code?: string; message: string } | null };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function database(overrides: Record<string, Result | Promise<Result>> = {}) {
  const calls: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const defaults: Record<string, Result> = {
    worker_shift_assignments: { data: [{ id: "assignment-1", shift_id: "shift-1", worker_id: "worker-1", status: "assigned", assigned_at: "2026-01-01", facility_id: "facility-1", start_date: "2026-01-01" }], error: null },
    facility: { data: [{ id: "facility-1", client_id: "client-1", name: "Location", archived_at: null }, { id: "archived", archived_at: "2026-01-01" }], error: null },
    clients: { data: [{ id: "client-1", company_name: "Client", archived_at: null }], error: null },
  };
  const db = { from: (table: string) => {
    const call = { table, filters: [] as Array<[string, unknown]> };
    calls.push(call);
    const q = {
      select: () => q, order: () => q, limit: () => q,
      eq: (key: string, value: unknown) => { call.filters.push([key, value]); return q; },
      is: (key: string, value: unknown) => { call.filters.push([key, value]); return q; },
      in: (key: string, value: unknown) => { call.filters.push([key, value]); return q; },
      then: (done: (value: Result) => unknown, reject?: (error: unknown) => unknown) =>
        Promise.resolve(overrides[table] ?? defaults[table] ?? { data: [], error: null }).then(done, reject),
    };
    return q;
  } };
  return { db: db as unknown as SupabaseClient, calls };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isSmbTenant).mockResolvedValue(false);
  vi.mocked(loadFacilityDepartments).mockResolvedValue(new Map());
});

describe("assignment list dependency scheduling", () => {
  it("starts tenant-scoped list reads while edition lookup is pending", async () => {
    const edition = deferred<boolean>();
    vi.mocked(isSmbTenant).mockReturnValue(edition.promise);
    const { db, calls } = database();
    const result = listTenantAssignments(db, tenantId);
    try {
      await vi.waitFor(() => expect(calls.some((call) => call.table === "workers")).toBe(true), { timeout: 500 });
    } finally {
      edition.resolve(false);
      await result;
    }
    expect(calls.every((call) => call.filters.some(([key, value]) => key === "tenant_id" && value === tenantId))).toBe(true);
  });

  it("starts shifts and location departments before an unrelated client read finishes", async () => {
    const clients = deferred<Result>();
    const { db, calls } = database({ clients: clients.promise });
    const result = listTenantAssignments(db, tenantId);
    try {
      await vi.waitFor(() => {
        expect(calls.some((call) => call.table === "shifts")).toBe(true);
        expect(loadFacilityDepartments).toHaveBeenCalledWith(db, tenantId, ["facility-1"]);
      }, { timeout: 500 });
    } finally {
      clients.resolve({ data: [{ id: "client-1", company_name: "Client", archived_at: null }], error: null });
      await result;
    }
    const payload = await result;
    expect(payload.assignments).toHaveLength(1);
    expect(payload.metadata.locations).toHaveLength(1);
    expect(payload.metadata.clients[0]).toMatchObject({ id: "client-1", name: "Client" });
    expect(calls.find((call) => call.table === "shifts")?.filters).toContainEqual(["id", ["shift-1"]]);
  });

  it("keeps edition fallback, empty-shift handling and missing credential-table tolerance", async () => {
    vi.mocked(isSmbTenant).mockRejectedValue(new Error("edition unavailable"));
    const { db, calls } = database({ worker_shift_assignments: { data: [], error: null }, worker_credentials: { data: null, error: { message: "relation does not exist" } } });
    const payload = await listTenantAssignments(db, tenantId);
    expect(payload.edition).toBe("staffing");
    expect(payload.assignments).toEqual([]);
    expect(calls.some((call) => call.table === "shifts")).toBe(false);
  });

  it("preserves fatal query failures", async () => {
    const error = { message: "permission denied", code: "42501" };
    const { db } = database({ clients: { data: null, error } });
    await expect(listTenantAssignments(db, tenantId)).rejects.toBe(error);
  });
});
