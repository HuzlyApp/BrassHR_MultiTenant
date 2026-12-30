import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  auth: { userId: "user-1", role: "admin", godAdmin: false, authUser: { id: "user-1" } },
  row: null as Record<string, unknown> | null,
  missingTable: false,
}));

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: async () => state.auth,
}));

vi.mock("@/lib/auth/staff-tenant-scope", () => ({
  resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "tenant-a" }),
}));

vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    from: () => {
      let pendingPayload: Record<string, unknown> | null = null;
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        insert: (payload: Record<string, unknown>) => {
          pendingPayload = payload;
          return chain;
        },
        upsert: (payload: Record<string, unknown>) => {
          pendingPayload = payload;
          return chain;
        },
        maybeSingle: () =>
          Promise.resolve(
            state.missingTable
              ? { data: null, error: { code: "42P01", message: "relation tenant_scheduling_rules does not exist" } }
              : { data: state.row, error: null },
          ),
        single: () => {
          if (state.missingTable) {
            return Promise.resolve({
              data: null,
              error: { code: "42P01", message: "relation tenant_scheduling_rules does not exist" },
            });
          }
          if (pendingPayload) state.row = { ...pendingPayload };
          return Promise.resolve({ data: state.row, error: null });
        },
      };
      return chain;
    },
  }),
}));

import { GET, PATCH } from "./route";

describe("/api/admin/scheduling/rules", () => {
  beforeEach(() => {
    state.auth = { userId: "user-1", role: "admin", godAdmin: false, authUser: { id: "user-1" } };
    state.row = {
      tenant_id: "tenant-a",
      availability_feeds_auto_fill: true,
      require_approved_credentials: true,
      availability_changes_immediate: true,
      max_hours_per_week_default: 40,
      updated_at: "2026-12-30T00:00:00Z",
    };
    state.missingTable = false;
  });

  it("returns default rules gracefully when migration is pending", async () => {
    state.missingTable = true;
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.canManage).toBe(true);
    expect(body.rules).toMatchObject({
      availabilityFeedsAutoFill: true,
      requireApprovedCredentials: true,
      availabilityChangesImmediate: true,
      maxHoursPerWeekDefault: 40,
      migrationPending: true,
    });
  });

  it("allows Admin to update scheduling rules and rejects Manager with 403", async () => {
    state.auth = { userId: "user-2", role: "manager", godAdmin: false, authUser: { id: "user-2" } };
    const getRes = await GET();
    expect((await getRes.json()).canManage).toBe(false);

    const mgrPatch = await PATCH(
      new NextRequest("http://localhost/api/admin/scheduling/rules", {
        method: "PATCH",
        body: JSON.stringify({ availabilityFeedsAutoFill: false }),
      }),
    );
    expect(mgrPatch.status).toBe(403);

    state.auth = { userId: "user-1", role: "admin", godAdmin: false, authUser: { id: "user-1" } };
    const adminPatch = await PATCH(
      new NextRequest("http://localhost/api/admin/scheduling/rules", {
        method: "PATCH",
        body: JSON.stringify({ availabilityFeedsAutoFill: false, maxHoursPerWeekDefault: 48 }),
      }),
    );
    expect(adminPatch.status).toBe(200);
    const updated = await adminPatch.json();
    expect(updated.rules).toMatchObject({
      availabilityFeedsAutoFill: false,
      requireApprovedCredentials: true,
      maxHoursPerWeekDefault: 48,
    });
  });
});
