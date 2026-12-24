import { beforeEach, describe, expect, it, vi } from "vitest";

const prepare = vi.hoisted(() => vi.fn());
const ensureWorker = vi.hoisted(() => vi.fn());
vi.mock("@/lib/jobs/admin-add-candidate-from-resume", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/jobs/admin-add-candidate-from-resume")>(),
  prepareResumeCandidate: prepare,
}));
vi.mock("@/lib/jobs/ensure-admin-candidate-worker", () => ({ ensureAdminCandidateWorker: ensureWorker }));
vi.mock("@/lib/interviews/ensure-applicant", () => ({ ensureApplicantForWorker: vi.fn().mockResolvedValue("applicant-a") }));
vi.mock("@/lib/onboarding/sync-worker-primary-resume-path", () => ({ syncWorkerPrimaryResumePath: vi.fn().mockResolvedValue(undefined) }));

import { uploadInboundApplicantResume } from "./applicants";

describe("inbound resume QA", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ensureWorker.mockResolvedValue({ workerId: "worker-a" });
  });

  it.each([
    ["ANAND", "RAJKUMAR", {}, "Anand Rajkumar"],
    ["anand", "rajkumar", {}, "Anand Rajkumar"],
    ["Jane", "McDonald", {}, "Jane McDonald"],
    ["Jane", "DeLuca", {}, "Jane DeLuca"],
    ["Chandra", "G", {}, "Chandra G."],
    ["c", "Gupta", {}, "C. Gupta"],
    ["", "", { firstName: "Chandra", lastName: "G." }, "Chandra G."],
    ["", "", { fullName: "CHANDRA G" }, "Chandra G."],
    ["Jane", "Doe", { firstName: "Wrong", lastName: "Person" }, "Jane Doe"],
    ["Jane", "123", { lastName: "DOE" }, "Jane Doe"],
  ])("saves %s %s with fallback %j as %s", async (first, last, fallback, expected) => {
    prepare.mockResolvedValue({
      parsed: { first_name: first, last_name: last, email: "person@example.com", phone: "" },
      qualityOk: true, resumeBytes: Buffer.from("%PDF"), resumeFileName: "resume.pdf",
      resumeContentType: "application/pdf", resumeFileType: "pdf", parsedJson: {}, extractedText: "resume",
    });
    const inserted: Record<string, unknown> = {};
    const filters: unknown[] = [];
    const from = vi.fn((table: string) => {
      const query = {
        select: () => query, update: () => query, limit: () => query, not: () => query, order: () => query,
        eq: (field: string, value: unknown) => { filters.push([table, field, value]); return query; },
        insert: (row: unknown) => { inserted[table] = row; return query; },
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: { id: table === "applicant_profiles" ? "profile-a" : "resume-a" }, error: null }),
      };
      return query;
    });
    const upload = vi.fn().mockResolvedValue({ error: null });
    const result = await uploadInboundApplicantResume({ from, storage: { from: () => ({ upload }) } } as never, {
      tenantId: "tenant-a", actorUserId: "staff-a",
      file: new File(["resume"], "resume.pdf"), ...fallback,
    });
    expect(result.full_name).toBe(expected);
    expect(result.created).toBe(true);
    const [firstName, ...lastName] = expected.split(" ");
    expect(inserted.applicant_profiles).toMatchObject({ tenant_id: "tenant-a", first_name: firstName, last_name: lastName.join(" ") });
    expect(ensureWorker).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ firstName, lastName: lastName.join(" "), tenantId: "tenant-a" }));
    expect(filters).toContainEqual(["applicant_profiles", "tenant_id", "tenant-a"]);
    expect(upload).toHaveBeenCalledWith(expect.stringContaining("tenants/tenant-a/"), expect.any(Buffer), expect.objectContaining({ contentType: "application/pdf" }));
  });
});
