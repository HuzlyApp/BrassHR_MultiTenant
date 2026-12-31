import { authorizeOnboardingRequest } from "@/lib/onboarding/request-access";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-env";
import {
  FirmaOnboardingSigningError,
  ensureFirmaDraftPreviewSigningSession,
  ensureFirmaSigningSession,
} from "@/lib/onboarding/firma-onboarding-signing";
import { resolveFirmaOnboardingContext } from "@/lib/onboarding/resolve-firma-onboarding-context";
import { resolveApplicantSigningProfile } from "@/lib/onboarding/resolve-applicant-signing-profile";
import { isConditionalOfferStep } from "@/lib/onboarding/conditional-offer";
import { candidateHasConditionalOfferSent } from "@/lib/onboarding/conditional-offer-send";
import {
  E_SIGNATURE_USER_ERRORS,
  sanitizeESignatureUserMessage,
} from "@/lib/e-signature/user-facing";

export const runtime = "nodejs";

function toUserFacingESignatureError(message: string | null | undefined, fallback: string): string {
  return sanitizeESignatureUserMessage(message, fallback);
}

export async function GET(req: NextRequest) {
  const accessDenied = await authorizeOnboardingRequest(req as NextRequest);
  if (accessDenied) return accessDenied;

  try {
    const applicantId = req.nextUrl.searchParams.get("applicantId")?.trim() || "";
    const stepKey = req.nextUrl.searchParams.get("stepKey")?.trim() || "";
    const stepId = req.nextUrl.searchParams.get("stepId")?.trim() || "";
    const tenantSlug = req.nextUrl.searchParams.get("tenantSlug")?.trim() || "";
    const applicationId = req.nextUrl.searchParams.get("applicationId")?.trim() || "";
    const preferDraftConfig = req.nextUrl.searchParams.get("preview") === "draft";
    if (!applicantId || !stepKey) {
      return NextResponse.json({ error: "Missing applicantId or stepKey" }, { status: 400 });
    }

    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const supabase = createClient(url, key);
    const resolved = await resolveFirmaOnboardingContext({
      supabase,
      applicantId,
      stepKey,
      stepId: stepId || null,
      tenantSlug: tenantSlug || null,
      preferDraftConfig,
      applicationId: applicationId || null,
    });

    if (!resolved.ok) {
      return NextResponse.json(
        {
          error: toUserFacingESignatureError(resolved.error, E_SIGNATURE_USER_ERRORS.sessionOpenFailed),
          code: resolved.code,
        },
        { status: resolved.status }
      );
    }

    if (
      !resolved.draftPreview &&
      resolved.workerId &&
      isConditionalOfferStep({
        stepKey: resolved.step.step_key,
        stepType: resolved.step.step_type,
        title: resolved.step.title,
        metadata: resolved.step.metadata,
      }) &&
      !(await candidateHasConditionalOfferSent(supabase, {
        tenantId: resolved.tenantId,
        workerId: resolved.workerId,
        applicationId: applicationId || null,
        stepId: resolved.step.id,
      }))
    ) {
      return NextResponse.json(
        {
          error: "Your conditional offer has not been sent yet. Please contact your recruiter.",
          code: "CONDITIONAL_OFFER_NOT_SENT",
        },
        { status: 409 }
      );
    }

    if (resolved.draftPreview) {
      const session = await ensureFirmaDraftPreviewSigningSession({
        supabase,
        tenantId: resolved.tenantId,
        step: resolved.step,
      });
      return NextResponse.json({ session });
    }

    const profile = await resolveApplicantSigningProfile(
      supabase,
      resolved.workerId!,
      applicantId
    );
    if (!profile) {
      return NextResponse.json(
        {
          error:
            "A valid applicant email is required before signing. Complete the first onboarding step with your email address.",
          code: "INVALID_APPLICANT_EMAIL",
        },
        { status: 400 }
      );
    }
    const session = await ensureFirmaSigningSession({
      supabase,
      tenantId: resolved.tenantId,
      workerId: resolved.workerId!,
      applicantEmail: profile.email,
      applicantFirstName: profile.firstName,
      applicantLastName: profile.lastName,
      applicantAddress: {
        streetAddress: profile.streetAddress,
        addressLine2: profile.addressLine2,
        city: profile.city,
        stateProvince: profile.stateProvince,
        postalCode: profile.postalCode,
        fullAddress: profile.fullAddress,
      },
      step: resolved.step,
      applicationId: applicationId || null,
    });

    return NextResponse.json({ session });
  } catch (err: unknown) {
    if (err instanceof FirmaOnboardingSigningError) {
      return NextResponse.json(
        {
          error: toUserFacingESignatureError(err.message, E_SIGNATURE_USER_ERRORS.sessionOpenFailed),
          code: err.code,
        },
        { status: err.status }
      );
    }
    console.error("[onboarding/firma-sign/session GET]", err);
    return NextResponse.json(
      { error: E_SIGNATURE_USER_ERRORS.serviceUnavailable },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const accessDenied = await authorizeOnboardingRequest(req as NextRequest);
  if (accessDenied) return accessDenied;

  return GET(
    new NextRequest(req.url, {
      method: "GET",
      headers: req.headers,
    })
  );
}
