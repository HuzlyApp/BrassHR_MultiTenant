import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import {
  listCandidateSavedJobTokens,
  saveCandidateJob,
  unsaveCandidateJob,
} from "@/lib/applicant-portal/candidate-saved-jobs";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const jobTokens = await listCandidateSavedJobTokens(
      auth.supabase,
      auth.applicant.tenant_id,
      auth.applicant.id
    );

    return NextResponse.json({ jobTokens });
  } catch (err) {
    console.error("[applicant-portal/saved-jobs:get]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const body = (await req.json().catch(() => ({}))) as { jobToken?: string };
    const jobToken = typeof body.jobToken === "string" ? body.jobToken.trim() : "";
    if (!jobToken) {
      return NextResponse.json({ error: "jobToken is required." }, { status: 400 });
    }

    const result = await saveCandidateJob(
      auth.supabase,
      auth.applicant.tenant_id,
      auth.applicant.id,
      jobToken
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[applicant-portal/saved-jobs:post]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    const status = message === "Job not found" ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const body = (await req.json().catch(() => ({}))) as { jobToken?: string };
    const fromQuery = req.nextUrl.searchParams.get("jobToken")?.trim() ?? "";
    const jobToken =
      (typeof body.jobToken === "string" ? body.jobToken.trim() : "") || fromQuery;
    if (!jobToken) {
      return NextResponse.json({ error: "jobToken is required." }, { status: 400 });
    }

    const result = await unsaveCandidateJob(
      auth.supabase,
      auth.applicant.tenant_id,
      auth.applicant.id,
      jobToken
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[applicant-portal/saved-jobs:delete]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
