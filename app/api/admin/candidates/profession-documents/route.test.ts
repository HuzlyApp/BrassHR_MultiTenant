import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), tenant: vi.fn(), catalog: vi.fn(), filters: [] as unknown[] }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: mocks.auth }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({
  from: () => {
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { mocks.filters.push([key, value]); return query; },
      maybeSingle: async () => ({ data: null, error: null }),
    };
    return query;
  },
}) }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: mocks.tenant }));
vi.mock("@/lib/ai-catalog/industry-catalog", () => ({ industryLabelForKey: () => "Healthcare" }));
vi.mock("@/lib/onboarding/profession-attachment-requirements", () => ({ resolveWorkerTenantProfessionId: async () => "profession-a" }));
vi.mock("@/lib/professions/service", () => ({
  listTenantProfessions: mocks.catalog,
  listAvailableCatalogProfessions: async () => [],
}));
vi.mock("@/lib/professions/profession-documents", () => ({
  listProfessionDocuments: async () => new Map(),
  savedWorkerProfessionId: async () => null,
  normalizeProfessionDocumentDrafts: () => ({ documents: [] }),
}));
import { GET, PUT } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.filters = [];
  mocks.auth.mockResolvedValue({ userId: "staff-a", authUser: { id: "staff-a" }, role: "recruiter", godAdmin: false });
  mocks.tenant.mockResolvedValue("tenant-a");
  mocks.catalog.mockResolvedValue({ industryKey: "healthcare", industries: [], professions: [{ id: "profession-a", name: "Registered Nurse" }] });
});

describe("candidate profession documents", () => {
  it("lets a recruiter load tenant professions without granting catalog administration", async () => {
    const response = await GET(new NextRequest("https://qa.test/api/admin/candidates/profession-documents?workerId=11111111-1111-4111-8111-111111111111"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      canManage: false, canEditCandidateCredentials: true,
      professions: [{ id: "profession-a", name: "Registered Nurse" }],
    });
    expect(mocks.catalog).toHaveBeenCalledWith(expect.anything(), "tenant-a");
  });

  it("does not let recruiters use the candidate endpoint to edit settings without a worker", async () => {
    const response = await PUT(new NextRequest("https://qa.test/api/admin/candidates/profession-documents", {
      method: "PUT", body: JSON.stringify({ professionId: "profession-a", documents: [] }),
    }));
    expect(response.status).toBe(403);
  });

  it("does not load a catalog without an authorized tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect((await GET(new NextRequest("https://qa.test/api/admin/candidates/profession-documents"))).status).toBe(400);
    expect(mocks.catalog).not.toHaveBeenCalled();
  });

  it("rejects a worker outside the tenant before changing profession documents", async () => {
    const response = await PUT(new NextRequest("https://qa.test/api/admin/candidates/profession-documents", {
      method: "PUT", body: JSON.stringify({ workerId: "22222222-2222-4222-8222-222222222222", professionId: "profession-a", documents: [] }),
    }));
    expect(response.status).toBe(404);
    expect(mocks.filters).toEqual([["id", "22222222-2222-4222-8222-222222222222"], ["tenant_id", "tenant-a"]]);
  });

  it("preserves a denied staff session", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    expect((await GET(new NextRequest("https://qa.test/api/admin/candidates/profession-documents"))).status).toBe(403);
    expect(mocks.catalog).not.toHaveBeenCalled();
  });
});
