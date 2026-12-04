import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-env";
import { hashContinuationToken } from "@/lib/onboarding/applicant-continuation-link";
import { APPLICANT_CONTINUATION_SESSION_COOKIE } from "@/lib/tenant/constants";

export const runtime = "nodejs";

export async function GET() {
  const res = NextResponse.json({ active: false, signInRequired: true });
  res.cookies.delete(APPLICANT_CONTINUATION_SESSION_COOKIE);
  return res;
}

export async function POST() {
  const res = NextResponse.json({ ok: true, completed: false });
  res.cookies.delete(APPLICANT_CONTINUATION_SESSION_COOKIE);
  return res;
}

export async function DELETE(req: NextRequest) {
  const linkId = req.cookies.get(APPLICANT_CONTINUATION_SESSION_COOKIE)?.value?.trim();
  const res = NextResponse.json({ ok: true, cleared: true });
  res.cookies.delete(APPLICANT_CONTINUATION_SESSION_COOKIE);
  if (!linkId) return res;

  const url = getSupabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    const supabase = createClient(url, key);
    await supabase
      .from("applicant_continuation_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("token_hash", hashContinuationToken(linkId))
      .is("revoked_at", null);
  }
  return res;
}
