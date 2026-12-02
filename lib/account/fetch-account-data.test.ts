import type { SupabaseClient, User } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAccountData, syncAccountChecklist } from "./fetch-account-data";
import { computeChecklistState } from "./completion";
import { DEFAULT_ACCOUNT_SETTINGS, type AccountChecklist } from "./types";

const mocks = vi.hoisted(() => ({ roles: vi.fn(), photo: vi.fn() }));
vi.mock("@/lib/admin/staff-roles", () => ({
  loadStaffRoles: (...args: unknown[]) => mocks.roles(...args),
  matchStaffRole: () => ({ label: "HR", isAdmin: false }),
  labelForRole: () => "HR",
}));
vi.mock("./staff-profile-photo", () => ({
  resolveStaffProfilePhotoUrl: (...args: unknown[]) => mocks.photo(...args),
}));

const user = { id: "staff-1", email_confirmed_at: "2026-11-01" } as User;
const settings = { user_id: user.id, ...DEFAULT_ACCOUNT_SETTINGS, created_at: null, updated_at: null };
const profileRow = { id: user.id, first_name: "Carl", last_name: "QA", tenant_id: "tenant-1", role: "hr" };
const organization = { id: "tenant-1", name: "QA" };
const checklist: AccountChecklist = {
  user_id: user.id, profile_completed: true, business_info_completed: true,
  account_settings_completed: true, security_completed: true, email_verified: true,
  organization_created: true, payment_setup_completed: false, team_invited: false,
  completed_at: "2026-11-01T00:00:00.000Z", created_at: null, updated_at: null,
};
const input = {
  user, profile: { ...profileRow, organization_id: "tenant-1" }, organization, settings, checklist,
} as unknown as Parameters<typeof syncAccountChecklist>[1];

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("shared account bootstrap", () => {
  it("overlaps independent reads and skips unchanged checklist writes", async () => {
    vi.useFakeTimers();
    const started: string[] = [];
    const delay = <T,>(name: string, data: T) => {
      started.push(name);
      return new Promise<T>(resolve => setTimeout(() => resolve(data), 100));
    };
    mocks.roles.mockImplementation(() => delay("roles", []));
    mocks.photo.mockImplementation(() => delay("photo", null));
    const rows: Record<string, unknown> = { users: profileRow, tenants: organization, account_settings: settings, account_checklist: checklist };
    const filters: unknown[][] = [];
    const upsert = vi.fn(() => { throw new Error("Unnecessary write"); });
    const from = vi.fn((table: string) => {
      const query = { select: () => query, eq: (column: string, value: unknown) => {
        filters.push([table, column, value]); return query;
      }, maybeSingle: () => delay(table, { data: rows[table], error: null }), upsert };
      return query;
    });
    const sb = { auth: { getUser: async () => ({ data: { user }, error: null }) }, from } as unknown as SupabaseClient;
    const result = fetchAccountData(sb);
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["users", "account_settings", "account_checklist", "roles"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(started.slice(4)).toEqual(expect.arrayContaining(["photo", "tenants"]));
    await vi.advanceTimersByTimeAsync(100);
    expect((await result).checklist).toBe(checklist);
    expect(upsert).not.toHaveBeenCalled();
    expect(filters).toContainEqual(["users", "id", user.id]);
    expect(filters).toContainEqual(["account_settings", "user_id", user.id]);
    expect(filters).toContainEqual(["account_checklist", "user_id", user.id]);
    expect(filters).toContainEqual(["tenants", "id", "tenant-1"]);
  });

  it("does not read account data when signed out", async () => {
    const from = vi.fn();
    const sb = { auth: { getUser: async () => ({ data: { user: null }, error: null }) }, from } as unknown as SupabaseClient;
    expect((await fetchAccountData(sb)).profile).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });

  it("still persists changed checklist flags and preserves the first completion date", async () => {
    const changed = { ...checklist, team_invited: true };
    const single = vi.fn().mockResolvedValue({ data: changed, error: null });
    const upsert = vi.fn(() => ({ select: () => ({ single }) }));
    const sb = { from: () => ({ upsert }) } as unknown as SupabaseClient;
    // Recompute a stale flag while retaining the completion timestamp.
    const stale = { ...checklist, profile_completed: false };
    await syncAccountChecklist(sb, { ...input, checklist: stale });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ profile_completed: true, completed_at: checklist.completed_at }));
  });

  it("clears completion when a required profile field is removed", async () => {
    const single = vi.fn().mockResolvedValue({ data: checklist, error: null });
    const upsert = vi.fn(() => ({ select: () => ({ single }) }));
    const sb = { from: () => ({ upsert }) } as unknown as SupabaseClient;
    await syncAccountChecklist(sb, { ...input, profile: null });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ profile_completed: false, completed_at: null }));
  });

  it("propagates failed checklist writes", async () => {
    const failure = new Error("write failed");
    const sb = { from: () => ({ upsert: () => ({ select: () => ({ single: async () => ({ data: null, error: failure }) }) }) }) } as unknown as SupabaseClient;
    await expect(syncAccountChecklist(sb, { ...input, checklist: null })).rejects.toBe(failure);
    expect(computeChecklistState(input).profile_completed).toBe(true);
  });
});
