import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";

const state = vi.hoisted(() => ({
  revision: "2026-12-01T00:00:00.000Z",
  name: "Original",
  archived: null as string | null,
  updatedAt: "2026-12-01T00:00:00.000Z",
  filters: [] as unknown[],
  mutations: 0,
}));
const REVISION = state.revision;

vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff-a" }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    from: () => {
      let patch: { company_name?: string; archived_at?: string | null; updated_at?: string } = {};
      let matches = true;
      let mutation = false;
      const chain: object = new Proxy(
        {},
        {
          get: (_, key) =>
            key === "then"
              ? (resolve: (value: unknown) => void) => {
                  if (mutation && matches) {
                    state.name = patch.company_name ?? state.name;
                    if ("archived_at" in patch) state.archived = patch.archived_at!;
                    if (patch.updated_at) state.updatedAt = patch.updated_at;
                    state.mutations++;
                  }
                  return resolve({
                    data:
                      mutation && matches
                        ? {
                            company_name: state.name,
                            archived_at: state.archived,
                            updated_at: state.updatedAt,
                          }
                        : null,
                    error: null,
                  });
                }
              : (...args: unknown[]) => {
                  state.filters.push([key, ...args]);
                  if (key === "update") {
                    patch = args[0] as typeof patch;
                    mutation = true;
                  }
                  if (key === "eq" && args[0] === "updated_at") {
                    matches = matches && args[1] === state.updatedAt;
                  }
                  return chain;
                },
        },
      );
      return chain;
    },
  }),
}));

describe("BUG-450 client concurrent edits", () => {
  it("accepts the first tab and rejects a stale second tab atomically", async () => {
    state.name = "Original";
    state.archived = null;
    state.updatedAt = REVISION;
    state.mutations = 0;
    state.filters = [];
    const context = { params: Promise.resolve({ clientId: "11111111-1111-4111-8111-111111111111" }) };
    const request = (companyName: string, expectedUpdatedAt = REVISION) =>
      new NextRequest("https://qa.test/api/admin/clients/id", {
        method: "PATCH",
        body: JSON.stringify({ action: "edit", companyName, expectedUpdatedAt }),
      });

    expect((await PATCH(request("First Tab"), context)).status).toBe(200);
    const stale = await PATCH(request("Second Tab"), context);
    expect(stale.status).toBe(409);
    expect((await stale.json()).error).toMatch(/another tab/);
    expect(state.name).toBe("First Tab");
    expect(state.mutations).toBe(1);
    expect(state.filters).toContainEqual(["eq", "tenant_id", "tenant-a"]);
    expect(state.filters).toContainEqual(["eq", "updated_at", REVISION]);
  });

  it("rejects malformed revisions before attempting a write", async () => {
    state.mutations = 0;
    const response = await PATCH(
      new NextRequest("https://qa.test/api/admin/clients/id", {
        method: "PATCH",
        body: JSON.stringify({ action: "edit", companyName: "Janet", expectedUpdatedAt: "invalid" }),
      }),
      { params: Promise.resolve({ clientId: "11111111-1111-4111-8111-111111111111" }) },
    );
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/Reload this client/);
    expect(state.mutations).toBe(0);
  });
});
