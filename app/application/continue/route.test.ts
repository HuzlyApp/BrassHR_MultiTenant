import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  hashContinuationToken: vi.fn(() => "token-hash"),
  resolveApplicantContinuationTarget: vi.fn(async () => ({
    path: "/application/skills-intro?stepKey=skill_assessment_2&applicationId=app-1&job_token=job-1",
    stepKey: "skill_assessment_2",
    stepType: "skill_assessment",
  })),
  from: vi.fn(),
}));

vi.mock("@/lib/onboarding/applicant-continuation-link", () => ({
  hashContinuationToken: mocks.hashContinuationToken,
  resolveApplicantContinuationTarget: (...args: unknown[]) =>
    mocks.resolveApplicantContinuationTarget(...args),
}));

vi.mock("@/lib/supabase-env", () => ({
  getSupabaseUrl: () => "https://example.supabase.co",
}));

vi.mock("@/lib/auth/worker-sign-in", () => ({
  candidateSignInHref: ({ tenant, next }: { tenant: string; next: string }) =>
    `/candidate-signin?tenant=${encodeURIComponent(tenant)}&next=${encodeURIComponent(next)}`,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: mocks.from }),
}));

import { GET } from "./route";

describe("GET /application/continue", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.hashContinuationToken.mockReturnValue("token-hash");
    mocks.resolveApplicantContinuationTarget.mockResolvedValue({
      path: "/application/skills-intro?stepKey=skill_assessment_2&applicationId=app-1&job_token=job-1",
      stepKey: "skill_assessment_2",
      stepType: "skill_assessment",
    });
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
  });

  it("keeps working after portal claim remaps worker.user_id and lands on the live step", async () => {
    const link = {
      data: {
        id: "link-1",
        tenant_id: "tenant-1",
        worker_id: "worker-1",
        // Stale anonymous id from when the email was sent
        applicant_user_id: "anon-user",
        application_id: "app-1",
        target_path: "/application/add-resume?stepKey=resume_upload",
        target_step_key: "skill_assessment_2",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        revoked_at: null,
        completed_at: null,
        metadata: { job_token: "job-1" },
      },
      error: null,
    };
    const worker = {
      data: { id: "worker-1", tenant_id: "tenant-1", user_id: "portal-user" },
      error: null,
    };
    const tenant = {
      data: { slug: "testcompany", subdomain: "testcompany" },
      error: null,
    };

    mocks.from.mockImplementation((table: string) => {
      if (table === "applicant_continuation_links") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => link }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({ is: async () => ({ error: null }) }),
              is: async () => ({ error: null }),
            }),
          }),
        };
      }
      if (table === "worker") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: async () => worker }),
            }),
          }),
        };
      }
      if (table === "tenants") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: async () => tenant }),
            }),
          }),
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        update: () => ({ eq: async () => ({ error: null }) }),
      };
    });

    const response = await GET(
      new NextRequest(
        "https://brasshr-devmode.vercel.app/application/continue?token=EazuCtgK5iC3-sjqkjGsum3aVfRkRrsfBaDXAAOFLBU"
      )
    );

    expect(response.status).toBe(307);
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("/candidate-signin");
    expect(location).toContain("tenant=testcompany");
    expect(decodeURIComponent(location)).toContain("/application/skills-intro");
    expect(decodeURIComponent(location)).toContain("stepKey=skill_assessment_2");
    expect(location).not.toContain("resume_link_error");
    expect(mocks.resolveApplicantContinuationTarget).toHaveBeenCalled();
  });
});
