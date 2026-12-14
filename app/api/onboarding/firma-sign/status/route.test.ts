import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const state = vi.hoisted(() => ({ progress: vi.fn(), sync: vi.fn(), context: vi.fn(), inserts: [] as Record<string, unknown>[] }));
vi.mock("@/lib/onboarding/request-access", () => ({ authorizeOnboardingRequest: async () => null }));
vi.mock("@/lib/supabase-env", () => ({ getSupabaseUrl: () => "https://test.supabase.co" }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ from: () => ({ insert: async (row: Record<string, unknown>) => { state.inserts.push(row); return { error: null }; } }) }) }));
vi.mock("@/lib/onboarding/ensure-worker-progress", () => ({ ensureWorkerOnboardingProgress: state.progress }));
vi.mock("@/lib/jobs/resolve-application-context", () => ({ resolveApplicationContextForWorker: state.context }));
vi.mock("@/lib/onboarding/resolve-firma-onboarding-context", () => ({ resolveFirmaOnboardingContext: async () => ({ ok: true, tenantId: "tenant-a", workerId: "worker-a", step: { id: "tenant-step", step_key: "agreement", title: "Agreement" } }) }));
vi.mock("@/lib/onboarding/resolve-applicant-signing-profile", () => ({ resolveApplicantSigningProfile: async () => ({ email: "person@example.com", firstName: "Jane", lastName: "Doe" }) }));
vi.mock("@/lib/onboarding/firma-onboarding-signing", () => ({ FirmaOnboardingSigningError: class extends Error {}, syncFirmaSigningSessionStatus: state.sync, syncFirmaSigningStatusByRequestId: vi.fn(), shouldCompleteOnboardingStepFromFirmaStatus: (status: string) => status === "completed" }));
vi.mock("@/lib/firma/client", () => ({ tryGetFirmaSigningRequestDownload: async () => null }));
vi.mock("@/lib/firma/resolve-tenant-workspace", () => ({ resolveTenantFirmaWorkspaceId: async () => null }));
vi.mock("@/lib/onboarding/notify-recruiter-on-agreement-step", () => ({ notifyRecruiterOnAgreementStepCompletion: async () => undefined }));
import { GET } from "./route";
beforeEach(() => {
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test"; state.inserts = []; vi.clearAllMocks();
  state.context.mockResolvedValue({ applicationId: "application-a", ambiguous: false });
  state.progress.mockResolvedValue({ progressId: "progress-a", steps: [] });
  state.sync.mockResolvedValue({ firma_status: "completed", signing_request_id: "request-a" });
});
it("saves a completed signature to the same application progress read by the admin tracker", async () => {
  const response = await GET(new NextRequest("http://localhost/api/onboarding/firma-sign/status?applicantId=user-a&stepKey=agreement&applicationId=application-a"));
  expect(response.status).toBe(200);
  expect(state.progress).toHaveBeenCalledWith(expect.anything(), "worker-a", "tenant-a", "application-a");
  expect(state.inserts[0]).toMatchObject({ application_id: "application-a", worker_onboarding_progress_id: "progress-a", tenant_id: "tenant-a", status: "completed" });
});
it("rejects an ambiguous application before polling or writing signature progress", async () => {
  state.context.mockResolvedValue({ applicationId: null, ambiguous: true });
  expect((await GET(new NextRequest("http://localhost/api/onboarding/firma-sign/status?applicantId=user-a&stepKey=agreement"))).status).toBe(400);
  expect(state.sync).not.toHaveBeenCalled(); expect(state.inserts).toHaveLength(0);
});
