import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantOnboardingConfig } from "./types";

vi.mock("@/lib/cache", () => ({
  buildCacheKey: () => "config", CACHE_TTL_SECONDS: { tenantConfig: 60 },
  getOrSetCache: async (_key: string, load: () => Promise<unknown>) => load(),
  invalidateTenantCache: vi.fn(),
}));
vi.mock("./ensure-professional-license-documents", () => ({ ensureProfessionalLicenseRequiredDocuments: async () => false }));
vi.mock("./enforce-upload-resume-first", () => ({ enforceUploadResumeFirstInTenantSteps: (steps: unknown) => ({ steps, changed: false }) }));
vi.mock("./enrich-config-from-published-flow", () => ({ enrichTenantConfigFromPublishedFlow: async (_sb: unknown, _tenant: string, config: unknown) => config }));
vi.mock("@/lib/skill-assessment/load-settings", () => ({ attachPublishedSkillAssessmentToConfig: async (_sb: unknown, _tenant: string, config: unknown) => config }));

import { loadTenantOnboardingConfig } from "./load-tenant-config";

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

function database(options: { noAssessments?: boolean; documentError?: boolean } = {}) {
  const tenantGate = deferred();
  const documentGate = deferred();
  const reads: string[] = [];
  const filters: Array<[string, string, unknown]> = [];
  const data: Record<string, unknown> = {
    tenants: { onboarding_config_version: 7 }, tenant_onboarding_configs: { id: "config-1" },
    tenant_onboarding_steps: [{ id: "step-1", step_key: "quiz", title: "Quiz", step_type: "skill_assessment", is_enabled: true }],
    tenant_required_documents: [{ id: "doc-1", onboarding_step_id: "step-1", title: "License" }],
    tenant_skill_assessments: options.noAssessments ? [] : [{ id: "assessment-1", onboarding_step_id: "step-1", title: "Skills", is_enabled: true }],
    tenant_skill_assessment_questions: [{ id: "question-1", assessment_id: "assessment-1", question_text: "Question?", points: 2 }],
  };
  const sb = { from(table: string) {
    const read = async () => {
      reads.push(table);
      if (table === "tenants") await tenantGate.promise;
      if (table === "tenant_required_documents") await documentGate.promise;
      return { data: data[table], error: table === "tenant_required_documents" && options.documentError ? new Error("Document lookup failed") : null };
    };
    const query: Record<string, unknown> = {};
    for (const method of ["select", "order", "in"]) query[method] = () => query;
    query.eq = (key: string, value: unknown) => { filters.push([table, key, value]); return query; };
    query.maybeSingle = read;
    query.then = (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => read().then(resolve, reject);
    return query;
  } };
  return { sb: sb as never, reads, filters, tenantGate, documentGate };
}

describe("onboarding configuration read scheduling", () => {
  beforeEach(() => vi.clearAllMocks());

  it("overlaps independent reads and preserves documents, assessments and question links", async () => {
    const db = database();
    const loading = loadTenantOnboardingConfig(db.sb, "tenant-1", { workerFacing: true });
    try {
      await vi.waitFor(() => expect(db.reads).toContain("tenant_onboarding_configs"));
      db.tenantGate.release();
      await vi.waitFor(() => expect(db.reads).toContain("tenant_skill_assessments"));
    } finally {
      db.tenantGate.release();
      db.documentGate.release();
    }
    const config = await loading as TenantOnboardingConfig;
    expect(config).toMatchObject({ configId: "config-1", tenantId: "tenant-1", version: 7,
      requiredDocuments: [{ id: "doc-1", title: "License" }],
      skillAssessments: [{ id: "assessment-1", questions: [{ id: "question-1", assessment_id: "assessment-1", points: 2 }] }],
    });
    expect(db.filters).toContainEqual(["tenant_skill_assessments", "is_enabled", true]);
    for (const table of ["tenant_onboarding_configs", "tenant_required_documents", "tenant_skill_assessments", "tenant_skill_assessment_questions"]) {
      expect(db.filters).toContainEqual([table, "tenant_id", "tenant-1"]);
    }
  });

  it("skips question queries when there are no assessments", async () => {
    const db = database({ noAssessments: true });
    db.tenantGate.release(); db.documentGate.release();
    const config = await loadTenantOnboardingConfig(db.sb, "tenant-1");
    expect(config?.skillAssessments).toEqual([]);
    expect(db.reads).not.toContain("tenant_skill_assessment_questions");
  });

  it("propagates document failures rather than returning an incomplete configuration", async () => {
    const db = database({ documentError: true });
    db.tenantGate.release(); db.documentGate.release();
    await expect(loadTenantOnboardingConfig(db.sb, "tenant-1")).rejects.toThrow("Document lookup failed");
  });
});
