import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  edition: { category: "Staffing" as string | null, error: null as unknown },
  library: [
    { id: "screening", name: "Screening", steps: [{ id: "phone-screen" }] },
    { id: "submission", name: "Submission", steps: [{ id: "submit-to-msp" }, { id: "submit-to-client" }] },
    { id: "post-hire", name: "Post-hire", steps: [{ id: "facility-access-setup" }] },
  ],
}));

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: vi.fn(async () => ({ userId: "staff-1", authUser: {}, godAdmin: false })),
}));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({
  resolveEffectiveAdminTenantId: vi.fn(async () => "tenant-a"),
}));
vi.mock("@/lib/onboarding/load-step-library", () => ({
  loadOnboardingStepLibrary: vi.fn(async () => structuredClone(mocks.library)),
}));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      if (table !== "tenant_categories") throw new Error(`unexpected table ${table}`);
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: mocks.edition.category ? { category: mocks.edition.category } : null,
          error: mocks.edition.error,
        }),
      };
      return query;
    },
  }),
}));

import { GET } from "./route";

async function categoryIds() {
  const res = await GET();
  expect(res.status).toBe(200);
  const body = (await res.json()) as { categories: Array<{ id: string }> };
  return body.categories.map((c) => c.id);
}

describe("onboarding builder step library by edition", () => {
  beforeEach(() => {
    mocks.edition.category = "Staffing";
    mocks.edition.error = null;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("shows the Submission stage to Staffing tenants", async () => {
    expect(await categoryIds()).toEqual(["screening", "submission", "post-hire"]);
  });

  it("hides the Submission stage from SMB tenants", async () => {
    mocks.edition.category = "SMB";
    expect(await categoryIds()).toEqual(["screening", "post-hire"]);
  });

  it("keeps the full library when the edition lookup fails", async () => {
    mocks.edition.error = new Error("db down");
    expect(await categoryIds()).toEqual(["screening", "submission", "post-hire"]);
  });
});
