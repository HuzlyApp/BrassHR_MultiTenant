import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ owned: true, tables: [] as string[], filters: [] as unknown[][] }));
vi.mock("@/lib/applicant-portal/request", () => ({ requireApprovedApplicant: async () => ({ applicant: { id: "worker-a", tenant_id: "tenant-a" }, supabase: { from: (table: string) => {
  state.tables.push(table);
  const result = () => ({ error: null, data: table === "job_applications" ? state.owned ? { id: "app-a", submitted_at: "2026-01-01" } : null
    : table === "worker" ? { first_name: "QA", last_name: "Candidate", email: "qa@example.invalid", ssn: "must not expose" }
    : table === "worker_references" ? [{ id: "ref-a", reference_first_name: "Reference" }]
    : [{ id: "step-a", data: { answers: { available: true } }, tenant_onboarding_steps: { title: "Availability" } }] });
  const query: object = new Proxy({}, { get: (_, key) => key === "then" ? (resolve: (value: unknown) => void) => resolve(result()) : key === "maybeSingle" ? async () => result() : (...args: unknown[]) => { state.filters.push([table, key, ...args]); return query; } });
  return query;
} } }) }));
import { GET } from "./route";
const request = () => GET(new NextRequest("http://localhost/api/summary"), { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) });
it("returns only safe fields for the owned application with tenant and worker filters", async () => {
  state.owned = true; state.tables = []; state.filters = [];
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(JSON.stringify(body)).not.toContain("must not expose");
  expect(body.summary.answers[0].fields).toEqual([{ label: "available", value: "Yes" }]);
  for (const table of state.tables) expect(state.filters).toContainEqual([table, "eq", "tenant_id", "tenant-a"]);
  expect(state.filters).toContainEqual(["job_applications", "eq", "worker_id", "worker-a"]);
});
it("does not read profile or references when the application is not owned", async () => {
  state.owned = false; state.tables = [];
  expect((await request()).status).toBe(404);
  expect(state.tables).toEqual(["job_applications"]);
});
