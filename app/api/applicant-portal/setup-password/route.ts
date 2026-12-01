import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { findApplicantByEmail, resolveTenantIdForApplicantPortal } from "@/lib/applicant-portal";
import { sendApplicantPortalAccessEmail } from "@/lib/applicant-portal/send-access-email";
import { enforceRateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().trim().email(), tenantSlug: z.string().trim().min(2).max(63) });

/** Password setup requires consuming the email access token first. */
export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const limited = await enforceRateLimit(req, { namespace: "applicant-password-setup", limit: 5, windowMs: 15 * 60_000 });
  if (limited) return limited;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter your email and organization." }, { status: 400 });
  try {
    const sb = createServiceRoleClient();
    if (!sb) return NextResponse.json({ error: "Portal unavailable." }, { status: 503 });
    const tenantId = await resolveTenantIdForApplicantPortal(sb, parsed.data.tenantSlug);
    if (!tenantId) return NextResponse.json({ error: "Organization not found." }, { status: 404 });
    const applicant = await findApplicantByEmail(sb, parsed.data.email.toLowerCase(), tenantId);
    if (!applicant) return NextResponse.json({ error: "No application was found for that email address." }, { status: 404 });
    const result = await sendApplicantPortalAccessEmail(sb, {
      tenantId, workerId: applicant.id, origin: req.nextUrl.origin,
    });
    if (!result.sent) return NextResponse.json({ error: "Could not send your verification email. Please try again." }, { status: 502 });
    return NextResponse.json({ ok: true, verificationRequired: true,
      message: "Check your email to verify your address and set your password." });
  } catch (error) {
    console.error("[applicant-portal/setup-password]", error);
    return NextResponse.json({ error: "Could not start account setup." }, { status: 500 });
  }
}
