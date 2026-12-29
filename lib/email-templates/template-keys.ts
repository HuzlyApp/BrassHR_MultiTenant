/** DB `template_key` values for applicant onboarding notifications. */
export const ONBOARDING_EMAIL_TEMPLATE_KEYS = [
  "application_status",
  "resume_continuation",
  "approved",
  "welcome",
  "declined",
  "placement_accepted",
  "next_step_ready",
  "post_hire_step_ready",
  "recruiter_agreement_signed",
  "recruiter_offer_accepted",
  "applicant_portal_setup",
  "worker_portal_setup",
] as const;

export type OnboardingEmailTemplateKey = (typeof ONBOARDING_EMAIL_TEMPLATE_KEYS)[number];

/** Logical template types (map 1:1 to `template_key` in this app). */
export const EMAIL_TEMPLATE_TYPE = {
  APPLICATION_STATUS: "application_status",
  RESUME_CONTINUATION: "resume_continuation",
  APPROVED: "approved",
  WELCOME: "welcome",
  DECLINED: "declined",
  PLACEMENT_ACCEPTED: "placement_accepted",
  NEXT_STEP_READY: "next_step_ready",
  POST_HIRE_STEP_READY: "post_hire_step_ready",
  RECRUITER_AGREEMENT_SIGNED: "recruiter_agreement_signed",
  RECRUITER_OFFER_ACCEPTED: "recruiter_offer_accepted",
  APPLICANT_PORTAL_SETUP: "applicant_portal_setup",
  WORKER_PORTAL_SETUP: "worker_portal_setup",
} as const;

export type EmailTemplateType =
  (typeof EMAIL_TEMPLATE_TYPE)[keyof typeof EMAIL_TEMPLATE_TYPE];

export const EMAIL_TEMPLATE_TYPE_LABELS: Record<OnboardingEmailTemplateKey, string> = {
  application_status: "Application status link",
  resume_continuation: "Resume upload continuation",
  approved: "Applicant approved email",
  welcome: "Welcome email",
  declined: "Declined email",
  placement_accepted: "Placement accepted — start onboarding",
  next_step_ready: "Next application step ready",
  post_hire_step_ready: "Post-Hire onboarding step ready",
  recruiter_agreement_signed: "Candidate agreement / signature completed (Recruiter notification)",
  recruiter_offer_accepted: "Candidate accepted offer (Recruiter notification)",
  applicant_portal_setup: "Set up applicant portal",
  worker_portal_setup: "Set up worker portal",
};

/**
 * SMB Edition label overrides (BUG-536 / NEW-SMB-3). SMB hires employees directly, so
 * Staffing "placement" wording is replaced. Labels only: template keys never change.
 */
const SMB_EMAIL_TEMPLATE_TYPE_LABELS: Partial<Record<OnboardingEmailTemplateKey, string>> = {
  placement_accepted: "Offer accepted — start onboarding",
};

/** Display label for a template key in the tenant's edition; falls back to the stored name, then the key. */
export function emailTemplateDisplayLabel(
  key: string,
  edition: "smb" | "staffing" | null | undefined,
  fallbackName?: string | null
): string {
  if (isOnboardingEmailTemplateKey(key)) {
    if (edition === "smb" && SMB_EMAIL_TEMPLATE_TYPE_LABELS[key]) {
      return SMB_EMAIL_TEMPLATE_TYPE_LABELS[key] as string;
    }
    return EMAIL_TEMPLATE_TYPE_LABELS[key];
  }
  return fallbackName?.trim() || key;
}

export function isOnboardingEmailTemplateKey(key: string): key is OnboardingEmailTemplateKey {
  return (ONBOARDING_EMAIL_TEMPLATE_KEYS as readonly string[]).includes(key);
}

/** Platform-level templates (global only; not tenant-customizable in admin UI). */
export const PLATFORM_EMAIL_TEMPLATE_KEYS = ["tenant_onboarding_continuation"] as const;

export type PlatformEmailTemplateKey = (typeof PLATFORM_EMAIL_TEMPLATE_KEYS)[number];

export const EMAIL_TEMPLATE_TYPE_PLATFORM = {
  TENANT_ONBOARDING_CONTINUATION: "tenant_onboarding_continuation",
} as const;

export type ManagedEmailTemplateKey = OnboardingEmailTemplateKey | PlatformEmailTemplateKey;

export function isManagedEmailTemplateKey(key: string): key is ManagedEmailTemplateKey {
  return (
    isOnboardingEmailTemplateKey(key) ||
    (PLATFORM_EMAIL_TEMPLATE_KEYS as readonly string[]).includes(key)
  );
}
