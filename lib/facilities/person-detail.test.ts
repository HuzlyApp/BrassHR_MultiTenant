import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { facilityPersonDetailResponse } from "./person-detail";
import type { RosterPerson } from "./workspace-types";

const state = vi.hoisted(() => ({ resolveUrl: vi.fn() }));
vi.mock("@/lib/supabase/resolve-storage-accessible-url", () => ({ resolveStorageAccessibleUrl: state.resolveUrl }));
const person = { person_id: "applicant", kind: "applicant", job_role: "Nurse", status: "new" } as RosterPerson;
const profile = { first_name: "Assigned", last_name: "Person", email: "person@example.com" };

function client(overrides: Record<string, unknown> = {}) {
  const rows: Record<string, unknown> = {
    worker: profile, workers: { candidate_id: "candidate" },
    worker_resumes: [{ id: "one", original_file_name: "Resume.pdf", storage_path: "tenant/person/resume.pdf" }],
    worker_portal_documents: [{ id: "two", title: "License", storage_path: "tenant/person/license.pdf" }],
    worker_submitted_documents: [], worker_documents: null, worker_requirements: null, ...overrides,
  };
  const queries: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const sign = vi.fn().mockResolvedValue({ data: { signedUrl: "https://storage.test/resume?token=short" }, error: null });
  const bucket = vi.fn(() => ({ createSignedUrl: sign }));
  const from = vi.fn((table: string) => {
    const query = { table, filters: [] as Array<[string, unknown]> };
    queries.push(query);
    const result = { data: rows[table], error: null };
    const chain = {
      select: vi.fn(() => chain), order: vi.fn(() => chain), is: vi.fn(() => chain),
      eq: vi.fn((key: string, value: unknown) => { query.filters.push([key, value]); return chain; }),
      maybeSingle: vi.fn(async () => result),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    return chain;
  });
  return { sb: { from, storage: { from: bucket } } as unknown as SupabaseClient, queries, sign, bucket };
}

beforeEach(() => { state.resolveUrl.mockReset().mockResolvedValue("https://storage.test/document?token=short"); });

it("does not query resume or document tables for Main Profile", async () => {
  const { sb, queries, sign } = client();
  const response = await facilityPersonDetailResponse(sb, "tenant", person, null, "profile");
  expect((await response.json()).files).toEqual([]);
  expect(queries.map(q => q.table)).toEqual(["worker"]);
  expect(sign).not.toHaveBeenCalled();
});

it.each(["resume", "documents"] as const)("loads only %s file tables", async section => {
  const { sb, queries } = client();
  await facilityPersonDetailResponse(sb, "tenant", person, null, section);
  const tables = queries.map(q => q.table);
  if (section === "resume") {
    expect(tables).toEqual(["worker", "worker_resumes", "worker_requirements"]);
  } else {
    expect(tables).toEqual(["worker", "worker_portal_documents", "worker_submitted_documents", "worker_documents"]);
  }
  expect(queries.every(q => q.filters.some(([key, value]) => key === "tenant_id" && value === "tenant"))).toBe(true);
});

it("scopes every query to the tenant and projects files without paths or internal records", async () => {
  const { sb, queries } = client();
  const response = await facilityPersonDetailResponse(sb, "tenant", person, null);
  const payload = await response.json();
  expect(payload).toEqual({ profile: { ...profile, job_role: "Nurse", status: "new" }, files: [
    { id: "resume:one", name: "Resume.pdf", kind: "resume" }, { id: "portal:two", name: "License", kind: "document" },
  ] });
  for (const query of queries) {
    expect(query.filters).toContainEqual(["tenant_id", "tenant"]);
    expect(query.filters).toContainEqual([query.table === "worker" ? "id" : "worker_id", "applicant"]);
  }
  expect(response.headers.get("Cache-Control")).toContain("no-store");
});

it("resolves an employment worker through its tenant-scoped candidate link", async () => {
  const { sb, queries } = client();
  await facilityPersonDetailResponse(sb, "tenant", { ...person, kind: "worker", person_id: "employee" }, null);
  expect(queries[0]).toEqual({ table: "workers", filters: [["tenant_id", "tenant"], ["id", "employee"]] });
  expect(queries.find(q => q.table === "worker")?.filters).toContainEqual(["id", "candidate"]);
});

it("rejects guessed file IDs and raw paths without signing anything", async () => {
  const { sb, sign } = client();
  const response = await facilityPersonDetailResponse(sb, "tenant", person, "outside/secret.pdf");
  expect(response.status).toBe(404);
  expect(sign).not.toHaveBeenCalled();
  expect(state.resolveUrl).not.toHaveBeenCalled();
});

it("opens only the selected person's stored resume with a short-lived URL", async () => {
  const { sb, sign, bucket } = client();
  const response = await facilityPersonDetailResponse(sb, "tenant", person, "resume:one");
  expect(response.status).toBe(302);
  expect(bucket).toHaveBeenCalledWith("worker-resumes");
  expect(sign).toHaveBeenCalledWith("tenant/person/resume.pdf", 60);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
});

it("resolves documents from stored rows, rejecting unavailable or unsafe destinations", async () => {
  const { sb } = client();
  expect((await facilityPersonDetailResponse(sb, "tenant", person, "portal:two")).status).toBe(302);
  expect(state.resolveUrl).toHaveBeenCalledWith(sb, "tenant/person/license.pdf", { expiresIn: 60 });
  state.resolveUrl.mockResolvedValueOnce("javascript:alert(1)");
  expect((await facilityPersonDetailResponse(sb, "tenant", person, "portal:two")).status).toBe(404);
});
