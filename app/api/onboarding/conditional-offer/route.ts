import { authorizeOnboardingRequest } from "@/lib/onboarding/request-access";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-env";
import { normalizeJobToken } from "@/lib/jobs/public-application-routing";
import {
  readOnboardingTenantSlugFromRequest,
  resolveOnboardingWorker,
} from "@/lib/onboarding/resolve-onboarding-worker";
import { resolveApplicationWorkflowPhase } from "@/lib/onboarding/resolve-application-workflow-phase";
import { formatApiError } from "@/lib/api/format-api-error";
import { isConditionalOfferStep, readConditionalOfferSentAt, readConditionalOfferSnapshot } from "@/lib/onboarding/conditional-offer";
import { loadScopedStepProgress } from "@/lib/onboarding/scoped-step-progress";
import { loadTenantOnboardingConfig } from "@/lib/onboarding/load-tenant-config";

export const runtime = "nodejs";

/** Conditional offer the recruiter sent. Hidden until the recruiter sends it. */
export async function GET(req: NextRequest) {
  const accessDenied = await authorizeOnboardingRequest(req as NextRequest);
  if (accessDenied) return accessDenied;

  try {
    const params = req.nextUrl.searchParams;
    const applicantId = params.get("applicantId")?.trim() || "";
    if (!applicantId) {
      return NextResponse.json({ error: "applicantId is required" }, { status: 400 });
    }

    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }
    const supabase = createClient(url, key);
    const tenantSlug =
      params.get("tenant")?.trim().toLowerCase() || readOnboardingTenantSlugFromRequest(req);
    const ctx = await resolveOnboardingWorker(supabase, applicantId, tenantSlug);
    if (!ctx) return NextResponse.json({ error: "Worker not found" }, { status: 404 });

    let applicationId = params.get("applicationId")?.trim() || "";
    if (!applicationId) {
      const phase = await resolveApplicationWorkflowPhase(supabase, {
        tenantId: ctx.tenantId,
        workerId: ctx.workerId,
        applicationId: null,
        jobToken: normalizeJobToken(params.get("job_token")),
      });
      applicationId = phase?.applicationId ?? "";
    }

    const config = await loadTenantOnboardingConfig(supabase, ctx.tenantId, { workerFacing: true });
    const step = config?.steps.find((item) =>
      isConditionalOfferStep({
        stepKey: item.step_key,
        stepType: item.step_type,
        title: item.title,
        metadata: item.metadata,
      })
    );
    if (!step) return NextResponse.json({ sent: false, offer: null });

    const progress = await loadScopedStepProgress(supabase, {
      tenantId: ctx.tenantId,
      workerId: ctx.workerId,
      applicationId: applicationId || null,
    });
    let data = progress.get(step.id)?.data ?? null;
    if (!readConditionalOfferSentAt(data)) {
      for (const row of progress.values()) {
        if (readConditionalOfferSentAt(row.data ?? null)) {
          data = row.data ?? null;
          break;
        }
      }
    }
    const sentAt = readConditionalOfferSentAt(data);
    if (!sentAt) return NextResponse.json({ sent: false, offer: null });
    return NextResponse.json({
      sent: true,
      sentAt,
      offer: readConditionalOfferSnapshot(data),
    });
  } catch (err: unknown) {
    console.error("[onboarding/conditional-offer]", err);
    return NextResponse.json({ error: formatApiError(err) }, { status: 500 });
  }
}
