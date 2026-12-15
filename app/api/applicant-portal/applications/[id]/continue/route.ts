import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant, readApplicantPortalTenantSlugFromRequest } from "@/lib/applicant-portal/request";
import { createApplicantContinuationLink } from "@/lib/onboarding/applicant-continuation-link";
import { jobApplicationUnavailableReason } from "@/lib/jobs/public-application-routing";
import { parseRequiredUuid } from "@/lib/validation/uuid";

export async function POST(req: NextRequest, context: {params: Promise<{id: string}>}) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;
    const parsed = parseRequiredUuid((await context.params).id, "application");
    if (!parsed.ok) return NextResponse.json({error: parsed.error}, {status: 400});
    const {data, error} = await auth.supabase.from("job_applications").select("id, status, job_requisitions(status, public_job_token, application_deadline)")
      .eq("id", parsed.value).eq("worker_id", auth.applicant.id).eq("tenant_id", auth.applicant.tenant_id).maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({error: "Application not found."}, {status: 404});
    if (["archived", "rejected", "withdrawn", "closed"].includes(String(data.status).toLowerCase())) {
      return NextResponse.json({error: "This application is no longer active."}, {status: 409});
    }
    const job = Array.isArray(data.job_requisitions) ? data.job_requisitions[0] : data.job_requisitions;
    const unavailable = jobApplicationUnavailableReason(job);
    if (unavailable) return NextResponse.json({error: unavailable}, {status: 409});
    const link = await createApplicantContinuationLink(auth.supabase, {
      workerId: auth.applicant.id, tenantId: auth.applicant.tenant_id, applicationId: parsed.value,
      origin: req.nextUrl.origin, tenantSlug: readApplicantPortalTenantSlugFromRequest(req), markSent: false,
    });
    if (!link) return NextResponse.json({error: "Required tasks are unavailable."}, {status: 404});
    const directUrl = link.target?.path
      ? new URL(link.target.path, req.nextUrl.origin).toString()
      : link.url;
    return NextResponse.json({url: directUrl}, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    console.error("[applicant-portal/continue]", error);
    return NextResponse.json({error: "Could not open required tasks. Please try again."}, {status: 500});
  }
}
