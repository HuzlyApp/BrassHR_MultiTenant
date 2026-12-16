import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
const mocks = vi.hoisted(() => ({ from: vi.fn(), slug: "", selected: "22222222-2222-4222-8222-222222222222" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => mocks.slug ? { value: mocks.slug } : undefined }) }));
vi.mock("@/lib/godadmin/view-as-tenant", () => ({ readValidatedViewAsTenantId: async () => null }));
vi.mock("@/lib/tenant/resolve-tenant-id-by-slug", () => ({ resolveTenantIdBySlug: async () => mocks.selected }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({ from: mocks.from }) }));
import { resolveAppRoleForUser } from "./resolve-role";

const user = { id: "auth-1", app_metadata: { role: "admin", tenant_id: "tenant-a" } } as unknown as User;
let active: boolean;
let membership: { role: string; is_active: boolean } | null;
beforeEach(() => {
    mocks.from.mockClear(); mocks.slug = "";
    active = true; membership = { role: "candidate", is_active: true };
    mocks.from.mockImplementation((table: string) => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({
        data: table === "users" ? { role: "admin", tenant_id: "11111111-1111-4111-8111-111111111111", is_active: active } : membership,
        error: null,
      }) };
      return chain;
    });
  });

describe("tenant portal role resolution", () => {
  it("uses membership in the requested tenant instead of another tenant's global role", async () => {
    expect(await resolveAppRoleForUser(user, "tenant-b")).toBe("candidate");
  });
  it("preserves the hired worker role for that tenant", async () => {
    membership = { role: "worker", is_active: true };
    expect(await resolveAppRoleForUser(user, "tenant-b")).toBe("worker");
  });
  it("rejects inactive profiles and absent or revoked memberships", async () => {
    active = false;
    expect(await resolveAppRoleForUser(user, "tenant-b")).toBe("revoked");
    active = true; membership = null;
    expect(await resolveAppRoleForUser(user, "tenant-b")).toBe("revoked");
    membership = { role: "candidate", is_active: false };
    expect(await resolveAppRoleForUser(user, "tenant-b")).toBe("revoked");
  });
  it("does not grant portal membership to anonymous onboarding identities", async () => {
    expect(await resolveAppRoleForUser({ ...user, is_anonymous: true }, "tenant-b")).toBe("revoked");
  });
});

describe("staff role read reuse", () => {
  it("reads the current profile and selected membership once each", async () => {
    membership = { role: "recruiter", is_active: true };
    mocks.slug = "other-tenant";
    expect(await resolveAppRoleForUser(user)).toBe("recruiter");
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual(["users", "user_roles"]);
  });
  it("does not fall back to a global admin role when the selected membership is absent", async () => {
    mocks.slug = "other-tenant"; membership = null;
    expect(await resolveAppRoleForUser(user)).toBe("worker");
  });
  it("keeps same-tenant profile fallback for a missing membership", async () => {
    membership = null;
    expect(await resolveAppRoleForUser(user)).toBe("admin");
  });
  it("does not restore a disabled selected membership through the profile role", async () => {
    membership = { role: "admin", is_active: false };
    expect(await resolveAppRoleForUser(user)).toBe("worker");
  });
});
