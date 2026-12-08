import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
const state = vi.hoisted(() => ({ boundary: vi.fn(), getUser: vi.fn() }));
vi.mock("@/lib/supabase-env", () => ({ getSupabaseUrl: () => "https://test.supabase.co", getSupabaseAnonKey: () => "test-key" }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser: state.getUser } }) }));
vi.mock("./manager-api-boundary.server", () => ({ facilityManagerApiDenial: state.boundary }));
import { proxy, config } from "../../proxy";

beforeEach(() => {
  state.getUser.mockReset().mockResolvedValue({ data: { user: { id: "manager", is_anonymous: false } }, error: null });
  state.boundary.mockReset().mockResolvedValue(NextResponse.json({ error: "Facility access only" }, { status: 403 }));
});
describe("manager boundary in the proxy", () => {
  it.each(["/api/requisitions", "/api/v1/timesheets", "/api/tenant-onboarding/update"])("checks external identities before legacy/public API %s", async path => {
    expect(config.matcher.some(pattern => new RegExp(pattern).test(path))).toBe(true);
    const response = await proxy(new NextRequest(`https://brass.example${path}`, { headers: { cookie: "sb-test-auth-token=test" } }));
    expect(response.status).toBe(403);
    expect(state.boundary).toHaveBeenCalledWith(expect.objectContaining({ id: "manager" }), path, "GET");
  });
  it("does not send inbound integration keys to Supabase Auth", async () => {
    const response = await proxy(new NextRequest("https://brass.example/api/v1/timesheets", { headers: { cookie: "sb-test-auth-token=test", authorization: "Bearer bhr_in_integration_key" } }));
    expect(response.status).toBe(403);
    expect(state.getUser).not.toHaveBeenCalledWith("bhr_in_integration_key");
  });
});
