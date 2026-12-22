import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ getFlow: vi.fn(), db: {} }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: async () => ({ userId: "staff" }) }));
vi.mock("@/lib/auth/workflow-admin", () => ({ requireWorkflowAdmin: () => null }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => state.db }));
vi.mock("@/lib/email-templates/resolve-effective-tenant", () => ({ resolveEffectiveAdminTenantId: async () => "tenant-a" }));
vi.mock("@/lib/onboarding/onboarding-flows", () => ({ getOnboardingFlowById: state.getFlow }));
vi.mock("@/lib/onboarding/onboarding-libraries", () => ({}));
vi.mock("@/lib/onboarding/publish-onboarding-from-workflow", () => ({}));
vi.mock("@/lib/onboarding/sync-workflow-instances", () => ({}));
import { GET } from "./route";
const flowId = "11111111-1111-4111-8111-111111111111";
beforeEach(() => { state.getFlow.mockReset().mockResolvedValue({ id: flowId, status: "published", hasPendingDraft: true }); });
describe("BUG-466 published versus pending workflow reads", () => {
  it.each(["", "?includePendingDraft=false"])("defaults to published content for %s", async query => {
    const response = await GET(new NextRequest("https://qa.test/api/admin/onboarding-flows/"+flowId+query), { params: Promise.resolve({ id: flowId }) });
    expect(response.status).toBe(200);
    expect(state.getFlow).toHaveBeenCalledWith(state.db,"tenant-a",flowId,{includePendingDraft:false});
    expect((await response.json()).flow.status).toBe("published");
  });
  it("allows the editor to request pending edits explicitly", async () => {
    const response = await GET(new NextRequest("https://qa.test/api/admin/onboarding-flows/"+flowId+"?includePendingDraft=true"), { params: Promise.resolve({ id: flowId }) });
    expect(response.status).toBe(200);
    expect(state.getFlow).toHaveBeenCalledWith(state.db,"tenant-a",flowId,{includePendingDraft:true});
  });
});
