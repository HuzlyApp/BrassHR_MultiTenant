import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  edition: { category: "Staffing" as string | null, error: null as unknown },
  listWorkflowTemplates: vi.fn(async () => ({ presets: [], savedTemplates: [] })),
}));

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: vi.fn(async () => ({ userId: "staff-1", authUser: {}, godAdmin: false, role: "admin" })),
}));
vi.mock("@/lib/auth/workflow-admin", () => ({ requireWorkflowAdmin: vi.fn(() => null) }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({
  resolveEffectiveAdminTenantId: vi.fn(async () => "tenant-a"),
}));
vi.mock("@/lib/onboarding/workflow-templates", () => ({
  listWorkflowTemplates: mocks.listWorkflowTemplates,
  createWorkflowTemplate: vi.fn(),
  applyPublishedTemplateToEmploymentFlow: vi.fn(),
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

async function listedEdition() {
  const res = await GET();
  expect(res.status).toBe(200);
  const call = mocks.listWorkflowTemplates.mock.calls.at(-1) as unknown[] | undefined;
  return call?.[2];
}

describe("workflow templates list by edition", () => {
  beforeEach(() => {
    mocks.edition.category = "Staffing";
    mocks.edition.error = null;
    mocks.listWorkflowTemplates.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("lists the Staffing presets for Staffing tenants", async () => {
    expect(await listedEdition()).toBe("staffing");
  });

  it("lists the SMB presets for SMB tenants", async () => {
    mocks.edition.category = "SMB";
    expect(await listedEdition()).toBe("smb");
  });

  it("falls back to the Staffing presets when the edition lookup fails", async () => {
    mocks.edition.error = new Error("db down");
    expect(await listedEdition()).toBe("staffing");
  });
});
