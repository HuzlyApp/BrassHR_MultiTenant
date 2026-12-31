"use client";

import type { CSSProperties } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingLayout from "@/app/components/OnboardingLayout";
import OnboardingStepper from "@/app/components/OnboardingStepper";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import PostHireStepScreen from "@/app/application/custom-step/[stepKey]/post-hire/PostHireStepScreen";
import {
  AUTHORIZATION_CANDIDATE_MESSAGE,
  isAuthorizationEsignStep,
} from "@/lib/onboarding/authorization-ssn-card";
import {
  APPLICANT_ACTION_ROW,
  APPLICANT_BTN_BACK,
  APPLICANT_CONTENT_CLASS,
  APPLICANT_HEADER_ROW,
  APPLICANT_SHELL_CLASS,
  APPLICANT_TITLE_CLASS,
} from "@/app/application/applicant-onboarding-responsive";
import { APPLICATION_ROUTES } from "@/lib/onboarding/application-routes";
import { isAgreementSignatureStep } from "@/lib/onboarding/agreement-signature-step";
import { isConditionalOfferStep } from "@/lib/onboarding/conditional-offer";
import { useOnboardingConfigOptional } from "@/app/components/onboarding/OnboardingConfigProvider";
import ConditionalOfferDetails from "./ConditionalOfferDetails";
import { POST_HIRE_SCREEN_SUBTITLE } from "@/lib/onboarding/post-hire-step-screens";
import { routeForApplicantStep } from "@/lib/onboarding/resolve-applicant-step-route";
import { useMarkStepInProgressIfPending } from "@/lib/onboarding/use-mark-step-in-progress-if-pending";
import { useOnboardingStepNav } from "@/lib/onboarding/use-onboarding-step-nav";
import { isOnboardingStepSkippable } from "@/lib/onboarding/is-step-skippable";
import { skipOnboardingStep } from "@/lib/onboarding/skip-onboarding-step";
import { brandingToCssVars } from "@/lib/tenant/tenant-branding";

export default function AgreementSignaturePage() {
  const branding = useTenantBranding();
  const contentStyle = brandingToCssVars(branding) as CSSProperties;
  const router = useRouter();
  const nav = useOnboardingStepNav();
  const searchParams = useSearchParams();
  const onboarding = useOnboardingConfigOptional();
  const completingRef = useRef(false);
  const [conditionalOfferSent, setConditionalOfferSent] = useState(false);
  const handleConditionalOfferSent = useCallback((sent: boolean) => {
    setConditionalOfferSent(sent);
  }, []);

  const requestedStepKey = searchParams.get("stepKey")?.trim() || "";
  const requestedStep =
    nav.enabledSteps?.find((item) => item.step_key === requestedStepKey) ?? null;
  const step =
    requestedStep && isAgreementSignatureStep(requestedStep)
      ? requestedStep
      : nav.currentStep && isAgreementSignatureStep(nav.currentStep)
        ? nav.currentStep
        : null;
  const conditionalOffer = Boolean(
    step &&
      isConditionalOfferStep({
        stepKey: step.step_key,
        stepType: step.step_type,
        title: step.title,
        metadata: step.metadata,
      })
  );
  const misroutedStep = !nav.configLoading && nav.currentStep && !step ? nav.currentStep : null;

  useEffect(() => {
    if (!misroutedStep) return;
    const target = routeForApplicantStep(misroutedStep, nav.slug);
    if (!target.split("?")[0].includes(APPLICATION_ROUTES.agreementSignature)) router.replace(target);
  }, [misroutedStep, nav.slug, router]);

  useMarkStepInProgressIfPending({
    step,
    disabled: nav.configLoading || !step || (conditionalOffer && !conditionalOfferSent),
    updateStepStatus: nav.updateStepStatus,
    completingRef,
  });

  if (!nav.configLoading && !nav.currentStep) {
    return (
      <OnboardingLayout>
        <div className={`${APPLICANT_SHELL_CLASS} justify-center`} style={contentStyle}>
          <div className="mx-auto max-w-lg text-center text-sm text-slate-600">
            <p className="font-semibold text-slate-900">Step not found</p>
            <p className="mt-2">This agreement is not part of your onboarding workflow.</p>
          </div>
        </div>
      </OnboardingLayout>
    );
  }

  const pageTitle = step?.title?.trim() || "Authorization e-sign";
  const pageDescription = isAuthorizationEsignStep(step)
    ? AUTHORIZATION_CANDIDATE_MESSAGE
    : conditionalOffer
      ? "Review the conditional offer details and sign to continue."
      : step?.description?.trim() || POST_HIRE_SCREEN_SUBTITLE.acknowledgment;

  return (
    <OnboardingLayout>
      <div className={APPLICANT_SHELL_CLASS} style={contentStyle}>
        <OnboardingStepper />

        <div className={APPLICANT_CONTENT_CLASS}>
          <div className={APPLICANT_HEADER_ROW}>
            <h2 className={APPLICANT_TITLE_CLASS}>{pageTitle}</h2>
          </div>

          {step ? (
            <>
              <p className="text-sm text-slate-600">{pageDescription}</p>
              {conditionalOffer ? (
                <div className="mt-4">
                  <ConditionalOfferDetails
                    applicantId={onboarding?.applicantId ?? null}
                    applicationId={onboarding?.applicationId ?? null}
                    tenantSlug={nav.slug || null}
                    stepId={step.id}
                    progressRows={onboarding?.progress?.steps}
                    onSentChange={handleConditionalOfferSent}
                  />
                </div>
              ) : null}
              {conditionalOffer && !conditionalOfferSent ? (
                isOnboardingStepSkippable(step) ? (
                  <div className={APPLICANT_ACTION_ROW}>
                    <button type="button" onClick={() => nav.goPrev()} className={APPLICANT_BTN_BACK}>
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void skipOnboardingStep({
                          step,
                          updateStepStatus: nav.updateStepStatus,
                          completingRef,
                          onNavigate: () => nav.goNext("skipped"),
                        })
                      }
                      className={APPLICANT_BTN_BACK}
                    >
                      Skip for now
                    </button>
                  </div>
                ) : null
              ) : (
                <PostHireStepScreen
                  key={step.id}
                  step={step}
                  kind="acknowledgment"
                  tenantSlug={nav.slug || null}
                  updateStepStatus={nav.updateStepStatus}
                  onBack={() => nav.goPrev()}
                  onContinue={(status) => nav.goNext(status)}
                />
              )}
            </>
          ) : (
            <p className="text-sm text-slate-500">Loading agreement…</p>
          )}
        </div>
      </div>
    </OnboardingLayout>
  );
}
