import { EMAIL_TEMPLATE_TYPE } from "@/lib/email-templates/template-keys";

export type PortalAccessKind = "applicant" | "worker";

export type PortalAccessEmailContent = {
  templateKey:
    | typeof EMAIL_TEMPLATE_TYPE.APPLICANT_PORTAL_SETUP
    | typeof EMAIL_TEMPLATE_TYPE.WORKER_PORTAL_SETUP
    | null;
  subject: string;
  bodyText: string;
  bodyHtml: string;
  buttonLabel: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function portalAccessTemplateKey(
  kind: PortalAccessKind,
  signup: boolean
): PortalAccessEmailContent["templateKey"] {
  if (!signup) return null;
  return kind === "worker"
    ? EMAIL_TEMPLATE_TYPE.WORKER_PORTAL_SETUP
    : EMAIL_TEMPLATE_TYPE.APPLICANT_PORTAL_SETUP;
}

export function buildPortalAccessEmailContent(input: {
  kind: PortalAccessKind;
  signup: boolean;
  recipientName: string;
  tenantName: string;
  portalLink: string;
  supportEmail: string;
}): PortalAccessEmailContent {
  const recipientName = input.recipientName.trim() || (input.kind === "worker" ? "there" : "Applicant");
  const tenantName = input.tenantName.trim() || "your organization";
  const portalLabel = input.kind === "worker" ? "worker portal" : "applicant portal";
  const buttonLabel = input.signup
    ? input.kind === "worker"
      ? "Set up worker portal"
      : "Set up applicant portal"
    : input.kind === "worker"
      ? "Sign in to worker portal"
      : "Sign in to applicant portal";
  const intro =
    input.kind === "worker"
      ? input.signup
        ? `Your worker portal with ${tenantName} is ready.`
        : `Your worker portal with ${tenantName} is available.`
      : input.signup
        ? `Your application with ${tenantName} is ready in your applicant portal.`
        : `Your application with ${tenantName} is available in your applicant portal.`;
  const action = input.signup
    ? input.kind === "worker"
      ? "Set up your account to view schedules, documents, and onboarding tasks."
      : "Set up your account to view your applications and track their progress."
    : input.kind === "worker"
      ? "Sign in to view schedules, documents, and onboarding tasks."
      : "Sign in to view your applications and track their progress.";
  const newest = input.signup
    ? "Use the newest email link. Older setup links will no longer work."
    : "Use the newest email link. Older sign-in links will no longer work.";
  const team = input.kind === "worker" ? "Team" : "Recruiting Team";
  const safeName = escapeHtml(recipientName);
  const safeTenant = escapeHtml(tenantName);
  const safeLink = escapeHtml(input.portalLink);
  const safeSupport = escapeHtml(input.supportEmail);
  const safeIntro = escapeHtml(intro);
  const safeAction = escapeHtml(action);

  return {
    templateKey: portalAccessTemplateKey(input.kind, input.signup),
    subject: `${tenantName}: ${input.signup ? "Set up" : "Sign in to"} your ${portalLabel}`,
    buttonLabel,
    bodyText: `Hi ${recipientName},\n\n${intro}\n\n${action}\n${input.portalLink}\n\n${newest}\n\nBest regards,\n${tenantName} ${team}\n\nQuestions? ${input.supportEmail}`,
    bodyHtml: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;line-height:1.6;max-width:600px;margin:0 auto;padding:20px;">
<p style="margin:0 0 16px 0;">Hi ${safeName},</p>
<p style="margin:0 0 16px 0;">${safeIntro}</p>
<p style="margin:0 0 24px 0;">${safeAction}</p>
<p style="margin:24px 0;"><a href="${safeLink}" style="display:inline-block;padding:12px 22px;background-color:#0F2744;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">${escapeHtml(buttonLabel)}</a></p>
<p style="color:#64748b;font-size:13px;margin:24px 0 16px 0;">If the button does not work, copy and paste this link into your browser:<br><a href="${safeLink}" style="color:#2563eb;">${safeLink}</a></p>
<p style="margin:0 0 16px 0;">${escapeHtml(newest)}</p>
<p style="margin:24px 0 0 0;border-top:1px solid #e2e8f0;padding-top:16px;color:#64748b;font-size:13px;">Best regards,<br><strong style="color:#0F2744;">${safeTenant}</strong> ${team}</p>
<p style="color:#64748b;font-size:13px;">Questions? Contact us at ${safeSupport}.</p>
</div>`,
  };
}

export function resolvePortalSupportEmail(tenantSlug: string): string {
  const configured = process.env.DEFAULT_SUPPORT_EMAIL?.trim();
  if (configured) return configured;
  const fromDomain = process.env.RESEND_FROM_EMAIL?.trim().split("@")[1];
  if (fromDomain) return `support@${fromDomain}`;
  return `support@${tenantSlug || "brasshr"}.com`;
}
