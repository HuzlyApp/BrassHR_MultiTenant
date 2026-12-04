import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { prepareResumeCandidate } from "@/lib/jobs/admin-add-candidate-from-resume";
import { JobValidationError } from "@/lib/jobs/types";
import { NAME_NEEDS_REVIEW_MESSAGE, reviewParsedCandidateName } from "@/lib/person-name";
import { enforceRateLimit, envRateLimit } from "@/lib/security/rate-limit";
import { readAdminCandidateUpload } from "@/lib/resume/admin-candidate-upload";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";

export const runtime = "nodejs";

/** Recruiters bulk-load resumes; 80/hour blocked real sessions. Override with env. */
const PARSE_LIMIT = envRateLimit("RATE_LIMIT_ADMIN_RESUME_PARSE_PER_HOUR", 400);

function parseRateLimitedResponse(limited: NextResponse): NextResponse {
  const retryAfterSec = Number(limited.headers.get("Retry-After") ?? 3600);
  const seconds = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec : 3600;
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return NextResponse.json(
    {
      error: `Too many resume parses right now. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    },
    { status: 429, headers: limited.headers }
  );
}

import type { NormalizedParsedResume } from "@/lib/resumeParseQuality";

export type AdminResumeParsePreview = Pick<NormalizedParsedResume, "summary" | "skills" | "experience" | "education" | "address1" | "address2" | "zip"> & {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  jobRole: string;
  city: string;
  state: string;
  location: string;
};

export type AdminResumeNameReview = {
  needsReview: boolean;
  message: string | null;
  rawExtract: string;
  firstNameError: string | null;
  lastNameError: string | null;
};

/** Parse a resume before the candidate is created, so the recruiter can review the names. */
export async function POST(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;

  const limited = await enforceRateLimit(req, {
    namespace: "admin-parse-candidate-resume.v2",
    key: auth.userId,
    limit: PARSE_LIMIT,
    windowMs: 60 * 60 * 1000,
  });
  if (limited) return parseRateLimitedResponse(limited);

  try {
    const form = await req.formData();
    const resumeFile = form.get("resume");
    let file = resumeFile instanceof File ? resumeFile : null;
    const objectPath = String(form.get("resumeObjectPath") ?? "").trim();
    if (objectPath) {
      const supabase = createServiceRoleClient();
      if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
      const tenantId = await resolveStaffTenantId(supabase, auth);
      if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
      file = await readAdminCandidateUpload(supabase, tenantId, auth.userId, objectPath);
    }
    const resumeText = String(form.get("resumeText") ?? "").trim();
    const resumeTitle = String(form.get("resumeTitle") ?? "").trim();

    if (!file && !resumeText) {
      return NextResponse.json(
        { error: "Please upload a resume file or paste resume text." },
        { status: 400 }
      );
    }

    const { parsed, qualityOk, qualityMessage, extractedText } = await prepareResumeCandidate({
      resumeFile: file,
      resumeText: resumeText || null,
      resumeTitle: resumeTitle || null,
    });

    const city = parsed.city.trim();
    const state = parsed.state.trim();
    const review = reviewParsedCandidateName(parsed.first_name, parsed.last_name);
    const nameReview: AdminResumeNameReview = {
      needsReview: review.needsReview,
      message: review.needsReview ? NAME_NEEDS_REVIEW_MESSAGE : null,
      rawExtract: review.rawExtract,
      firstNameError: review.firstNameError,
      lastNameError: review.lastNameError,
    };
    const preview: AdminResumeParsePreview = {
      address1: parsed.address1,
      address2: parsed.address2,
      zip: parsed.zip,
      summary: parsed.summary,
      skills: parsed.skills,
      experience: parsed.experience,
      education: parsed.education,
      firstName: review.firstName,
      lastName: review.lastName,
      email: parsed.email,
      phone: parsed.phone,
      jobRole: parsed.job_role,
      city,
      state,
      location: [city, state].filter(Boolean).join(", "),
    };

    return NextResponse.json({
      ok: true,
      parsed: preview,
      nameReview,
      extractedText: extractedText.trim() || null,
      qualityOk,
      warning: qualityOk ? null : qualityMessage,
    });
  } catch (error) {
    if (error instanceof JobValidationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    console.error("[admin/add-candidate-from-resume/parse]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to parse resume" },
      { status: 500 }
    );
  }
}
