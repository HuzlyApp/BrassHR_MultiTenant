import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveApplicantContinuationTarget } from "@/lib/onboarding/applicant-continuation-link";
import type { TenantOnboardingConfig, TenantOnboardingStep } from "@/lib/onboarding/types";

const mocks = vi.hoisted(() => ({
  config: null as TenantOnboardingConfig | null,
  progress: null as {
    progressId: string;
    status: "in_progress";
    steps: Array<{
      onboarding_step_id: string;
      status: "pending" | "completed" | "skipped" | "in_progress";
      completed_at: string | null;
      data: Record<string, unknown>;
    }>;
  } | null,
  hasResume: false,
}));

vi.mock("@/lib/onboarding/load-tenant-config", () => ({
  loadTenantOnboardingConfig: vi.fn(async () => mocks.config),
}));

vi.mock("@/lib/onboarding/ensure-worker-progress", () => ({
  ensureWorkerOnboardingProgress: vi.fn(async () => mocks.progress),
}));

vi.mock("@/lib/onboarding/resolve-application-workflow-phase", () => ({
  resolveApplicationWorkflowPhase: vi.fn(async () => ({
    phase: "pre_hire",
    applicationId: "app-1",
    jobRequisitionId: null,
  })),
}));

vi.mock("@/lib/onboarding/filter-applicant-steps", () => ({
  applyApplicantConfigFilters: (config: TenantOnboardingConfig) => config,
  filterApplicantVisibleSteps: (steps: TenantOnboardingStep[]) => steps,
}));

vi.mock("@/lib/onboarding/load-config-for-job-workflow", () => ({
  loadApplicantConfigForJobToken: vi.fn(),
  loadApplicantConfigForExistingApplication: vi.fn(),
}));

const steps: TenantOnboardingStep[] = [
  {
    id: "step-resume",
    step_key: "resume_upload",
    title: "Resume",
    description: null,
    step_type: "resume_upload",
    sort_order: 10,
    is_required: true,
    is_enabled: true,
    metadata: {},
  },
  {
    id: "step-license",
    step_key: "professional_license",
    title: "License",
    description: null,
    step_type: "professional_license",
    sort_order: 20,
    is_required: true,
    is_enabled: true,
    metadata: {},
  },
  {
    id: "step-summary",
    step_key: "review_submit",
    title: "Summary",
    description: null,
    step_type: "review_submit",
    sort_order: 90,
    is_required: true,
    is_enabled: true,
    metadata: {},
  },
];

function makeConfig(extra?: Partial<TenantOnboardingConfig>): TenantOnboardingConfig {
  return {
    configId: "cfg-1",
    tenantId: "tenant-1",
    version: 1,
    steps,
    requiredDocuments: [],
    skillAssessments: [],
    ...extra,
  };
}

function makeProgress(
  rows: Array<{ id: string; status: "pending" | "completed" | "skipped" | "in_progress" }>
) {
  return {
    progressId: "prog-1",
    status: "in_progress" as const,
    steps: rows.map((row) => ({
      onboarding_step_id: row.id,
      status: row.status,
      completed_at: row.status === "completed" ? "2026-01-01" : null,
      data: {},
    })),
  };
}

function supabaseStub() {
  return {
    from: (table: string) => {
      if (table === "worker_resumes") {
        const chain: Record<string, unknown> = {};
        const self = () => chain;
        for (const method of ["select", "eq", "is", "limit"]) {
          chain[method] = self;
        }
        chain.maybeSingle = async () => ({
          data: mocks.hasResume ? { id: "resume-1" } : null,
          error: null,
        });
        return chain;
      }
      if (table === "job_requisitions") {
        const chain: Record<string, unknown> = {};
        const self = () => chain;
        for (const method of ["select", "eq"]) chain[method] = self;
        chain.maybeSingle = async () => ({ data: null, error: null });
        return chain;
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  } as never;
}

beforeEach(() => {
  mocks.config = makeConfig();
  mocks.progress = makeProgress([
    { id: "step-resume", status: "completed" },
    { id: "step-license", status: "pending" },
  ]);
  mocks.hasResume = false;
});

describe("resolveApplicantContinuationTarget", () => {
  it("routes status links to the next incomplete onboarding step", async () => {
    const target = await resolveApplicantContinuationTarget(supabaseStub(), {
      workerId: "worker-1",
      tenantId: "tenant-1",
      tenantSlug: "zipstaff",
    });

    expect(target.stepKey).toBe("professional_license");
    expect(target.path).toContain("professional-license");
    expect(target.path).toContain("tenant=zipstaff");
  });

  it("skips a completed resume step and never reopens it", async () => {
    mocks.progress = makeProgress([
      { id: "step-resume", status: "completed" },
      { id: "step-license", status: "completed" },
      { id: "step-summary", status: "pending" },
    ]);

    const target = await resolveApplicantContinuationTarget(supabaseStub(), {
      workerId: "worker-1",
      tenantId: "tenant-1",
      tenantSlug: "testcompany",
      applicationId: "app-1",
    });

    expect(target.stepKey).toBe("review_submit");
    expect(target.path).not.toContain("add-resume");
  });

  it("treats an attached application resume as done even when progress is still pending", async () => {
    mocks.hasResume = true;
    mocks.progress = makeProgress([
      { id: "step-resume", status: "pending" },
      { id: "step-license", status: "pending" },
    ]);

    const target = await resolveApplicantContinuationTarget(supabaseStub(), {
      workerId: "worker-1",
      tenantId: "tenant-1",
      tenantSlug: "testcompany",
      applicationId: "app-1",
    });

    expect(target.stepKey).toBe("professional_license");
    expect(target.path).not.toContain("add-resume");
  });

  it("sends candidates to the waiting/status screen when no candidate work remains", async () => {
    mocks.progress = makeProgress([
      { id: "step-resume", status: "completed" },
      { id: "step-license", status: "completed" },
      { id: "step-summary", status: "completed" },
    ]);

    const target = await resolveApplicantContinuationTarget(supabaseStub(), {
      workerId: "worker-1",
      tenantId: "tenant-1",
      tenantSlug: "testcompany",
      applicationId: "app-1",
    });

    expect(target.stepKey).toBeNull();
    expect(target.path).toContain("/application/application-status");
    expect(target.path).toContain("completion=pre_hire");
    expect(target.path).not.toContain("add-resume");
  });

  it("waits when the next unlocked work is a recruiter-owned engine step", async () => {
    mocks.config = makeConfig({
      candidateEngineOrder: [
        {
          id: "step-resume",
          step_key: "resume_upload",
          sort_order: 10,
          required: true,
          candidateVisible: true,
        },
        {
          id: "internal-screen",
          step_key: "recruiter_screening",
          sort_order: 15,
          required: true,
          candidateVisible: false,
        },
        {
          id: "step-license",
          step_key: "professional_license",
          sort_order: 20,
          required: true,
          candidateVisible: true,
        },
      ],
    });
    mocks.progress = makeProgress([{ id: "step-resume", status: "completed" }]);

    const target = await resolveApplicantContinuationTarget(supabaseStub(), {
      workerId: "worker-1",
      tenantId: "tenant-1",
      tenantSlug: "testcompany",
      applicationId: "app-1",
    });

    expect(target.stepKey).toBeNull();
    expect(target.path).toContain("/application/application-status");
  });
});
