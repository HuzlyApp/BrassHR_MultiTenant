import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const pay = vi.hoisted(() => ({ locked: false }));
beforeEach(() => { pay.locked = false; });
const mocks = vi.hoisted(() => ({row: {id: "11111111-1111-4111-8111-111111111111", tenant_id: "tenant-a", user_id: null, email: "qa@example.com", first_name: "Jane", last_name: "Doe", updated_at: "2026-12-01T00:00:00.000Z"} as Record<string, unknown>, raced: false, filters: [] as unknown[][], writes: 0}));
vi.mock("@/lib/jobs/application-statuses/attach-worker-application-status", () => ({getApplicationStatusSummaryForWorker: async () => null}));
vi.mock("@/lib/auth/api-session", () => ({requireStaffApiSession: async () => ({userId: "staff-a", role: "admin"})}));
vi.mock("@/lib/auth/worker-record-access", () => ({canAccessWorkerRecord: async () => true, canAccessWorkerSensitiveData: () => true}));
vi.mock("@/lib/supabase-env", () => ({getSupabaseUrl: () => "https://qa.invalid"}));
vi.mock("@/lib/audit/activity-log", () => ({writeActivityLog: async () => {}}));
vi.mock("@/lib/cache", () => ({invalidateResourceCache: async () => {}, invalidateTableCache: async () => {}, invalidateTenantCache: async () => {}}));
vi.mock("@/lib/admin/sync-applicant-profile-from-worker", () => ({syncApplicantProfileFromWorkerField: async () => {}}));
vi.mock("@supabase/supabase-js", () => ({createClient: () => ({from: () => {
  let patch: Record<string, unknown> | null = null; const filters: unknown[][] = [];
  const q = {select: () => q, eq: (...args: unknown[]) => {filters.push(args); mocks.filters.push(args); return q;}, update: (value: Record<string, unknown>) => {patch = value;return q;}, maybeSingle: async () => {
    if (!patch) return {data: {...mocks.row}, error: null};
    if (pay.locked && "hourly_rate" in patch) return {data: null, error: {code: "23514", message: "Agreed pay is locked for a sent or accepted offer."}};
    if (mocks.raced || filters.some(([key, value]) => mocks.row[String(key)] !== value)) return {data: null, error: null};
    Object.assign(mocks.row, patch); mocks.writes++; return {data: {id: mocks.row.id}, error: null};
  }}; return q;
}})}));
import { PATCH } from "./route";
beforeEach(() => {vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only"); mocks.row = {...mocks.row, first_name: "Jane", last_name: "Doe", updated_at: "2026-12-01T00:00:00.000Z"}; mocks.raced = false; mocks.filters = []; mocks.writes = 0;});
const save = (field: string, value: unknown) => PATCH(new NextRequest("https://qa.invalid/api/admin/worker-profile", {method: "PATCH", body: JSON.stringify({workerId: mocks.row.id, field, value, expectedUpdatedAt: "2026-12-01T00:00:00.000Z"})}));
it("returns a clear conflict for the database-enforced accepted pay lock (BUG-372)", async () => {
  pay.locked = true;
  const response = await save("pay_rate", {amount: "42", period: "Hourly"});
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({code: "OFFER_PAY_LOCKED"});
  expect(mocks.writes).toBe(0);
});
it("keeps the first tab's saved field when another tab submits an old revision", async () => {
  expect((await save("first_name", "Janet")).status).toBe(200);
  expect((await save("last_name", "Smith")).status).toBe(409);
  expect(mocks.row).toMatchObject({first_name: "Janet", last_name: "Doe"}); expect(mocks.writes).toBe(1);
  expect(mocks.filters).toContainEqual(["tenant_id", "tenant-a"]); expect(mocks.filters).toContainEqual(["updated_at", "2026-12-01T00:00:00.000Z"]);
});
it.each(["first_name", "city_with_state", "pay_rate"])("rejects a write racing after the initial revision read for %s", async field => {
  mocks.raced = true;
  expect((await save(field, field === "pay_rate" ? {amount: "42", period: "Hourly"} : field === "first_name" ? "Janet" : {city: "Raleigh", state: "NC"})).status).toBe(409);
  expect(mocks.writes).toBe(0);
});

it("rejects malformed revisions before attempting a write", async () => {
 const response = await PATCH(new NextRequest("https://qa.invalid/api/admin/worker-profile", {method: "PATCH", body: JSON.stringify({workerId: mocks.row.id, field: "first_name", value: "Janet", expectedUpdatedAt: "invalid"})}));
 expect(response.status).toBe(400); expect(mocks.writes).toBe(0);
});
