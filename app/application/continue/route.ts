import { candidateSignInHref } from "@/lib/auth/worker-sign-in";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  hashContinuationToken,
  resolveApplicantContinuationTarget,
} from "@/lib/onboarding/applicant-continuation-link";
import { APPLICANT_CONTINUATION_SESSION_COOKIE } from "@/lib/tenant/constants";
import { getSupabaseUrl } from "@/lib/supabase-env";

export const runtime = "nodejs";

type LinkRow = {
  id: string;
  tenant_id: string;
  worker_id: string;
  applicant_user_id: string | null;
  application_id: string | null;
  target_path: string;
  target_step_key: string | null;
  expires_at: string;
  revoked_at: string | null;
  completed_at: string | null;
  metadata: Record<string, unknown> | null;
};

function invalidRedirect(req: NextRequest, code: string): NextResponse {
  const url = new URL("/application/add-resume", req.url);
  url.searchParams.set("resume_link_error", code);
  return NextResponse.redirect(url);
}

function clientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    null
  );
}

function jobTokenFromLink(link: LinkRow): string | null {
  const fromMeta =
    typeof link.metadata?.jobToken === "string"
      ? link.metadata.jobToken.trim()
      : typeof link.metadata?.job_token === "string"
        ? link.metadata.job_token.trim()
        : "";
  if (fromMeta) return fromMeta;
  try {
    const pathUrl = new URL(link.target_path, "https://example.invalid");
    return (
      pathUrl.searchParams.get("job_token")?.trim() ||
      pathUrl.searchParams.get("jobToken")?.trim() ||
      null
    );
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token")?.trim() || "";
  if (!token) return invalidRedirect(req, "missing");

  const url = getSupabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return invalidRedirect(req, "not_configured");

  const supabase = createClient(url, key);
  const tokenHash = hashContinuationToken(token);
  const { data: link, error } = await supabase
    .from("applicant_continuation_links")
    .select(
      "id, tenant_id, worker_id, applicant_user_id, application_id, target_path, target_step_key, expires_at, revoked_at, completed_at, metadata"
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  const linkRow = link as LinkRow | null;
  if (error || !linkRow) return invalidRedirect(req, "invalid");
  if (linkRow.revoked_at || linkRow.completed_at) return invalidRedirect(req, "used");
  if (new Date(linkRow.expires_at).getTime() <= Date.now()) return invalidRedirect(req, "expired");

  // Trust worker_id on the link. Portal claim remaps worker.user_id after the email is sent,
  // so requiring the frozen applicant_user_id to still resolve that worker was incorrectly
  // sending candidates back to Step 1 (resume_link_error=invalid).
  const { data: worker, error: workerError } = await supabase
    .from("worker")
    .select("id, tenant_id, user_id")
    .eq("id", linkRow.worker_id)
    .eq("tenant_id", linkRow.tenant_id)
    .maybeSingle();

  if (workerError || !worker?.id) return invalidRedirect(req, "invalid");

  const currentUserId =
    typeof worker.user_id === "string" && worker.user_id.trim() ? worker.user_id.trim() : null;
  if (currentUserId && linkRow.applicant_user_id !== currentUserId) {
    await supabase
      .from("applicant_continuation_links")
      .update({ applicant_user_id: currentUserId })
      .eq("id", linkRow.id)
      .eq("tenant_id", linkRow.tenant_id)
      .is("revoked_at", null);
  }

  const { data: tenant } = await supabase
    .from("tenants")
    .select("slug,subdomain")
    .eq("id", linkRow.tenant_id)
    .eq("is_active", true)
    .maybeSingle();
  const tenantSlug = tenant?.slug || tenant?.subdomain;
  if (!tenantSlug) return invalidRedirect(req, "invalid");

  // Re-resolve from live progress so completed steps are skipped after refresh / portal claim.
  let destinationPath = linkRow.target_path;
  try {
    const liveTarget = await resolveApplicantContinuationTarget(supabase, {
      workerId: linkRow.worker_id,
      tenantId: linkRow.tenant_id,
      tenantSlug,
      applicationId: linkRow.application_id,
      jobToken: jobTokenFromLink(linkRow),
      targetStepKey: linkRow.target_step_key,
    });
    if (liveTarget.path) destinationPath = liveTarget.path;
  } catch (resolveError) {
    console.error("[application/continue] live target resolve failed", resolveError);
  }

  await supabase
    .from("applicant_continuation_links")
    .update({
      opened_at: new Date().toISOString(),
      last_opened_ip: clientIp(req),
      last_opened_user_agent: req.headers.get("user-agent")?.slice(0, 500) ?? null,
      target_path: destinationPath,
    })
    .eq("id", linkRow.id)
    .is("revoked_at", null);

  const destination = new URL(destinationPath, req.url);
  if (destination.origin !== req.nextUrl.origin) return invalidRedirect(req, "invalid");
  destination.searchParams.set("tenant", tenantSlug);
  destination.searchParams.delete("token");
  destination.searchParams.set("resume", "1");

  const res = NextResponse.redirect(
    new URL(
      candidateSignInHref({
        tenant: tenantSlug,
        next: `${destination.pathname}${destination.search}`,
      }),
      req.url
    )
  );
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.cookies.delete(APPLICANT_CONTINUATION_SESSION_COOKIE);
  return res;
}
