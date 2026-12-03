import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireStaffApiSession: vi.fn(),
  resolveStaffTenantScope: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: mocks.requireStaffApiSession,
}));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({
  resolveStaffTenantScope: mocks.resolveStaffTenantScope,
}));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: mocks.createServiceRoleClient,
}));

import { GET } from "./route";

function mockDb(tables: Record<string, unknown[]>) {
  const queries: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const client = {
    from: (table: string) => {
      const entry = { table, filters: [] as Array<[string, unknown]> };
      queries.push(entry);
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          entry.filters.push([col, val]);
          return chain;
        },
        not: () => chain,
        or: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: tables[table] ?? [], error: null }).then(resolve),
      };
      return chain;
    },
  };
  return { client, queries };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireStaffApiSession.mockResolvedValue({ authUser: { id: "staff-1" } });
  mocks.resolveStaffTenantScope.mockResolvedValue({ mode: "scoped", tenantId: "tenant-1" });
});

describe("GET /api/admin/header-search (BUG-529)", () => {
  it("resolves person hrefs using candidate_id / worker.id instead of employment workers.id", async () => {
    const { client, queries } = mockDb({
      worker: [
        {
          id: "candidate-1",
          first_name: "Maya",
          last_name: "Lin",
          email: "maya@example.com",
          job_role: "RN",
          status: "approved",
        },
      ],
      workers: [
        {
          id: "employment-row-999",
          candidate_id: "candidate-1",
          first_name: "Maya",
          last_name: "Lin",
          email: "maya@example.com",
          job_role: "ICU RN",
          status: "active",
        },
      ],
      job_requisitions: [],
    });
    mocks.createServiceRoleClient.mockReturnValue(client);

    const res = await GET(new NextRequest("https://app.test/api/admin/header-search?q=Maya"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { people: Array<{ id: string; href: string; description: string }> };
    expect(json.people).toEqual([
      expect.objectContaining({
        id: "person:candidate-1",
        href: "/admin_recruiter/new/profile/candidate-1",
        description: "ICU RN · active",
      }),
    ]);
    expect(queries.every((q) => q.filters.some(([col, val]) => col === "tenant_id" && val === "tenant-1"))).toBe(true);
  });

  it("excludes orphan workers rows that do not resolve to a valid candidate profile in worker", async () => {
    const { client } = mockDb({
      worker: [],
      workers: [
        {
          id: "employment-orphan",
          candidate_id: "missing-cand",
          first_name: "Ghost",
          last_name: "Worker",
          email: "ghost@example.com",
          job_role: "CNA",
          status: "active",
        },
      ],
      job_requisitions: [],
    });
    mocks.createServiceRoleClient.mockReturnValue(client);

    const res = await GET(new NextRequest("https://app.test/api/admin/header-search?q=Ghost"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { people: Array<{ href: string }> };
    expect(json.people).toEqual([]);
  });
});
