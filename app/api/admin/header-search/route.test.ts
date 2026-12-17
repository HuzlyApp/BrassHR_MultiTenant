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
  const queries: Array<{ table: string; select?: string; filters: Array<[string, unknown]> }> = [];
  const client = {
    from: (table: string) => {
      const entry = { table, select: undefined as string | undefined, filters: [] as Array<[string, unknown]> };
      queries.push(entry);
      const chain = {
        select: (columns?: string) => {
          entry.select = columns;
          return chain;
        },
        maybeSingle: () =>
          Promise.resolve({ data: (tables[table] ?? [])[0] ?? null, error: null }),
        eq: (col: string, val: unknown) => {
          entry.filters.push([col, val]);
          return chain;
        },
        not: () => chain,
        is: () => chain,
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

describe("GET /api/admin/header-search (BUG-538)", () => {
  it("searches SMB jobs on real columns and hides staffing-only requisitions", async () => {
    const { client, queries } = mockDb({
      tenant_categories: [{ category: "SMB" }],
      worker: [
        {
          id: "candidate-smb",
          first_name: "Kitchen",
          last_name: "Lead",
          email: "kitchen@example.com",
          job_role: "Cashier",
          status: "approved",
        },
        {
          id: "candidate-msp",
          first_name: "MSP",
          last_name: "Only",
          email: "msp@example.com",
          job_role: "RN",
          status: "approved",
        },
      ],
      workers: [],
      job_requisitions: [
        {
          id: "job-smb",
          public_title: "Kitchen Cashier",
          status: "published",
          location: "Austin",
          employment_type: "W2",
          placement_type: "Internal",
          source_type: "Internal",
        },
        {
          id: "job-msp",
          public_title: "Travel RN",
          status: "published",
          location: "Dallas",
          employment_type: "Contract",
          placement_type: "Recruit_and_Release",
          source_type: "MSP",
          msp_name: "Aya",
          external_requisition_id: "REQ-9",
        },
      ],
      job_applications: [
        {
          worker_id: "candidate-msp",
          job_requisitions: {
            employment_type: "Contract",
            placement_type: "Recruit_and_Release",
            source_type: "MSP",
            external_requisition_id: "REQ-9",
          },
        },
      ],
    });
    mocks.createServiceRoleClient.mockReturnValue(client);

    const res = await GET(new NextRequest("https://app.test/api/admin/header-search?q=Kitchen"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      people: Array<{ id: string }>;
      jobs: Array<{ id: string; label: string }>;
    };
    expect(json.jobs).toEqual([
      expect.objectContaining({ id: "job:job-smb", label: "Kitchen Cashier" }),
    ]);
    expect(json.people.map((person) => person.id)).toEqual(["person:candidate-smb"]);

    const jobSelect = queries.find((query) => query.table === "job_requisitions")?.select ?? "";
    expect(jobSelect).toContain("external_requisition_id");
    expect(jobSelect).not.toContain("source_job_id");
    const applicationSelect = queries.find((query) => query.table === "job_applications")?.select ?? "";
    expect(applicationSelect).toContain("external_requisition_id");
    expect(applicationSelect).not.toContain("source_job_id");
  });
});
