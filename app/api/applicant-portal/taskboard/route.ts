import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant, readApplicantPortalTenantSlugFromRequest } from "@/lib/applicant-portal/request";
import { loadCandidateWorkflowPhaseView } from "@/lib/onboarding/candidate-workflow-phase-view";
import { candidateHiringJourney } from "@/lib/applicant-portal/hiring-journey";
import { inferApplicantJobToken } from "@/lib/onboarding/infer-applicant-job-token";
import { isApplicationFrozen } from "@/lib/onboarding/application-freeze";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;
    const scope = { workerId: auth.applicant.id, tenantId: auth.applicant.tenant_id };
    const view = await loadCandidateWorkflowPhaseView(auth.supabase, scope);
    const applicationId = view.primaryApplication?.id;
    if (!applicationId) return NextResponse.json({ journey: null });
    const [job, frozen] = await Promise.all([
      inferApplicantJobToken(auth.supabase, { ...scope, applicationId }),
      isApplicationFrozen(auth.supabase, scope.tenantId, applicationId),
    ]);
    return NextResponse.json({ journey: candidateHiringJourney(view, {
      applicationId, applicantId: auth.user.id, jobToken: job?.jobToken ?? null,
      tenant: readApplicantPortalTenantSlugFromRequest(req), frozen,
    }) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[applicant-portal/taskboard]", error);
    return NextResponse.json({ error: "Could not load assigned tasks." }, { status: 500 });
  }
}
