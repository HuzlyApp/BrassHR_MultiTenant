import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ create: vi.fn(), existing: vi.fn(), prepare: vi.fn(), identity: vi.fn() }));
vi.mock("@/lib/jobs/admin-add-candidate-from-resume", () => ({ prepareResumeCandidate: mocks.prepare, resolveAdminCandidateIdentity: mocks.identity }));
vi.mock("@/lib/jobs/service", () => ({ createAdminJobApplication: mocks.create, findActiveApplicationForJob: mocks.existing, validateAdminJobApplication: vi.fn() }));
vi.mock("@/lib/jobs/ensure-admin-candidate-worker", () => ({ ensureAdminCandidateWorker: vi.fn(async () => ({ workerId: "worker-a" })) }));
vi.mock("@/lib/interviews/ensure-applicant", () => ({ ensureApplicantForWorker: vi.fn(async () => "applicant-a") }));
vi.mock("@/lib/onboarding/sync-worker-primary-resume-path", () => ({ syncWorkerPrimaryResumePath: vi.fn(async () => {}) }));
import { uploadInboundApplicantResume } from "./applicants";
beforeEach(() => {
  vi.resetAllMocks();
  mocks.prepare.mockResolvedValue({ parsed: {}, resumeBytes: Buffer.from("%PDF"), resumeFileName: "qa.pdf", resumeContentType: "application/pdf", resumeFileType: "pdf", qualityOk: true, extractedText: "QA Tester", parsedJson: {} });
  mocks.identity.mockReturnValue({ firstName: "QA", lastName: "Tester", fullName: "QA Tester", email: "qa@brasshr.com", phone: null });
  mocks.create.mockResolvedValue({ application: { id: "application-a" } });
  mocks.existing.mockResolvedValue(null);
});
it.each([false, true])("ingests a resume without requesting a portal email (existing profile=%s)", async existing => {
  const from = vi.fn((table: string) => {
    const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), insert: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn(async () => ({ data: existing && table === "applicant_profiles" ? { id: "profile-a", worker_id: "worker-a" } : null, error: null })),
      single: vi.fn(async () => ({ data: { id: table + "-a", worker_id: "worker-a" }, error: null })),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve) };
    return q;
  });
  const db = { from, storage: { from: vi.fn(() => ({ upload: vi.fn(async () => ({ error: null })) })) } };
  const result = await uploadInboundApplicantResume(db as never, { tenantId: "tenant-a", actorUserId: "staff-a", file: new File(["%PDF"], "qa.pdf", { type: "application/pdf" }), preflight: { linkedJobId: "job-a", workLocation: null } });
  expect(result).toMatchObject({ application_id: "application-a", created: !existing });
  expect(mocks.create).toHaveBeenCalledWith(db, expect.objectContaining({ tenantId: "tenant-a", source: "api", deferPortalEmail: true }));
});
it("re-uploading an existing application does not create or invite again", async () => {
  mocks.existing.mockResolvedValue({ id: "existing-application" });
  const q = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(), insert: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), maybeSingle: vi.fn(async () => ({ data: { id: "profile-a", worker_id: "worker-a" }, error: null })), single: vi.fn(async () => ({ data: { id: "resume-a" }, error: null })), then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve) };
  await uploadInboundApplicantResume({ from: () => q, storage: { from: () => ({ upload: async () => ({ error: null }) }) } } as never, { tenantId: "tenant-a", actorUserId: null, file: new File(["%PDF"], "qa.pdf"), preflight: { linkedJobId: "job-a", workLocation: null } });
  expect(mocks.create).not.toHaveBeenCalled();
});
