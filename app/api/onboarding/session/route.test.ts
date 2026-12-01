import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { APPLICANT_ACCESS_COOKIE } from "@/lib/onboarding/request-access";
import { POST } from "./route";
const mocks = vi.hoisted(() => ({getUser: vi.fn(), signOut: vi.fn(), from: vi.fn(), grant: vi.fn()}));
vi.mock("@/lib/supabase/service-role", () => ({createServiceRoleClient: () => ({auth: {getUser: mocks.getUser, admin: {signOut: mocks.signOut}}, from: mocks.from})}));
vi.mock("@/lib/onboarding/initial-application-session", () => ({checkInitialApplicationSession: mocks.grant}));
beforeEach(() => vi.resetAllMocks());
it.each([true, false])("a second anonymous tab cannot revoke or replace the existing applicant session (anonymous=%s)", async anonymous => {
  mocks.getUser.mockImplementation(async token => ({data: {user: {id: token === "new-token" ? "new-user" : "existing-user", is_anonymous: token === "new-token" || anonymous}}, error: null}));
  const response = await POST(new NextRequest("https://qa.invalid/api/onboarding/session", {method: "POST", headers: {authorization: "Bearer new-token", cookie: `${APPLICANT_ACCESS_COOKIE}=existing-token`, origin: "https://qa.invalid"}}));
  expect(response.status).toBe(409); expect(await response.json()).toMatchObject({reason: "application_session_conflict"});
  expect(response.headers.get("set-cookie")).toBeNull(); expect(mocks.signOut).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.grant).not.toHaveBeenCalled();
});
