-- Applicant and worker portal setup emails, plus button-styled portal CTAs
-- on the existing approved and placement templates.

INSERT INTO public.email_templates (
  tenant_id, template_key, name, subject, body_html, body_text, variables,
  locale, status, version, is_active_version
)
SELECT
  NULL,
  'applicant_portal_setup',
  'Set up applicant portal',
  '{{tenantName}}: Set up your applicant portal',
  $$<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;line-height:1.6;max-width:600px;margin:0 auto;padding:20px;">
<p style="margin:0 0 16px 0;">Hi {{recipientName}},</p>
<p style="margin:0 0 16px 0;">Your application with <strong>{{tenantName}}</strong> is ready in your applicant portal.</p>
<p style="margin:0 0 24px 0;">Set up your account to view your applications and track their progress.</p>
<p style="margin:24px 0;"><a href="{{portalLink}}" style="display:inline-block;padding:12px 22px;background-color:#0F2744;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Set up applicant portal</a></p>
<p style="color:#64748b;font-size:13px;margin:24px 0 16px 0;">If the button does not work, copy and paste this link into your browser:<br><a href="{{portalLink}}" style="color:#2563eb;">{{portalLink}}</a></p>
<p style="margin:0 0 16px 0;">Use the newest email link. Older setup links will no longer work.</p>
<p style="margin:24px 0 0 0;border-top:1px solid #e2e8f0;padding-top:16px;color:#64748b;font-size:13px;">Best regards,<br><strong style="color:#0F2744;">{{tenantName}}</strong> Recruiting Team</p>
<p style="color:#64748b;font-size:13px;">Questions? Contact us at {{supportEmail}}.</p>
</div>$$,
  $$Hi {{recipientName}},

Your application with {{tenantName}} is ready in your applicant portal.

Set up your account to view your applications and track their progress:
{{portalLink}}

Use the newest email link. Older setup links will no longer work.

Best regards,
{{tenantName}} Recruiting Team

Questions? {{supportEmail}}$$,
  '[{"key":"recipientName","required":true},{"key":"tenantName","required":true},{"key":"portalLink","required":true},{"key":"supportEmail","required":false}]'::jsonb,
  'en',
  'active',
  1,
  true
WHERE NOT EXISTS (
  SELECT 1 FROM public.email_templates t
  WHERE t.tenant_id IS NULL AND t.template_key = 'applicant_portal_setup' AND t.locale = 'en' AND t.version = 1
);

INSERT INTO public.email_templates (
  tenant_id, template_key, name, subject, body_html, body_text, variables,
  locale, status, version, is_active_version
)
SELECT
  NULL,
  'worker_portal_setup',
  'Set up worker portal',
  '{{tenantName}}: Set up your worker portal',
  $$<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;line-height:1.6;max-width:600px;margin:0 auto;padding:20px;">
<p style="margin:0 0 16px 0;">Hi {{recipientName}},</p>
<p style="margin:0 0 16px 0;">Your worker portal with <strong>{{tenantName}}</strong> is ready.</p>
<p style="margin:0 0 24px 0;">Set up your account to view schedules, documents, and onboarding tasks.</p>
<p style="margin:24px 0;"><a href="{{portalLink}}" style="display:inline-block;padding:12px 22px;background-color:#0F2744;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Set up worker portal</a></p>
<p style="color:#64748b;font-size:13px;margin:24px 0 16px 0;">If the button does not work, copy and paste this link into your browser:<br><a href="{{portalLink}}" style="color:#2563eb;">{{portalLink}}</a></p>
<p style="margin:0 0 16px 0;">Use the newest email link. Older setup links will no longer work.</p>
<p style="margin:24px 0 0 0;border-top:1px solid #e2e8f0;padding-top:16px;color:#64748b;font-size:13px;">Best regards,<br><strong style="color:#0F2744;">{{tenantName}}</strong> Team</p>
<p style="color:#64748b;font-size:13px;">Questions? Contact us at {{supportEmail}}.</p>
</div>$$,
  $$Hi {{recipientName}},

Your worker portal with {{tenantName}} is ready.

Set up your account to view schedules, documents, and onboarding tasks:
{{portalLink}}

Use the newest email link. Older setup links will no longer work.

Best regards,
{{tenantName}} Team

Questions? {{supportEmail}}$$,
  '[{"key":"recipientName","required":true},{"key":"tenantName","required":true},{"key":"portalLink","required":true},{"key":"supportEmail","required":false}]'::jsonb,
  'en',
  'active',
  1,
  true
WHERE NOT EXISTS (
  SELECT 1 FROM public.email_templates t
  WHERE t.tenant_id IS NULL AND t.template_key = 'worker_portal_setup' AND t.locale = 'en' AND t.version = 1
);

UPDATE public.email_templates
SET
  body_html = $$<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;line-height:1.6;max-width:600px;margin:0 auto;padding:20px;"><p>Hi {{applicantName}},</p><p>Congratulations! Your application with {{tenantName}} has been approved.</p><p>You can now sign in as an applicant to access your dashboard, view your approval status, message the recruiter, schedule appointments, and complete next steps.</p><p style="margin:24px 0;"><a href="{{applicantPortalUrl}}" style="display:inline-block;padding:12px 22px;background-color:#0F2744;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Sign in as an Applicant</a></p><p style="color:#64748b;font-size:13px;">If the button does not work, copy and paste this link into your browser:<br><a href="{{applicantPortalUrl}}" style="color:#2563eb;">{{applicantPortalUrl}}</a></p><p>Questions? Contact us at {{supportEmail}}.</p></div>$$,
  body_text = E'Hi {{applicantName}},\n\nCongratulations! Your application with {{tenantName}} has been approved.\n\nSign in as an Applicant to access your dashboard, view your approval status, message the recruiter, schedule appointments, and complete next steps:\n{{applicantPortalUrl}}\n\nQuestions? {{supportEmail}}',
  updated_at = now()
WHERE tenant_id IS NULL
  AND template_key = 'approved'
  AND locale = 'en'
  AND is_active_version = true
  AND status = 'active';

UPDATE public.email_templates
SET
  body_html = $$<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;line-height:1.6;max-width:600px;margin:0 auto;padding:20px;"><p>Congratulations, {{applicantName}}!</p><p>Your placement for <strong>{{jobTitle}}</strong> with {{tenantName}} has been accepted.</p><p>The next step is to complete your onboarding requirements in the worker portal.</p><p style="margin:24px 0;"><a href="{{onboardingLink}}" style="display:inline-block;padding:12px 22px;background-color:#0F2744;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Continue Onboarding</a></p><p style="color:#64748b;font-size:13px;">If the button does not work, copy and paste this link into your browser:<br><a href="{{onboardingLink}}" style="color:#2563eb;">{{onboardingLink}}</a></p><p>Your onboarding may include:</p><ul><li>Tax forms</li><li>Direct deposit</li><li>Required agreements</li><li>Compliance documents</li><li>Training</li><li>Scheduling information</li></ul><p>Please complete the required items before your start date.</p><p>Questions? Contact us at {{supportEmail}}.</p></div>$$,
  body_text = E'Congratulations, {{applicantName}}!\n\nYour placement for {{jobTitle}} with {{tenantName}} has been accepted.\n\nThe next step is to complete your onboarding requirements in the worker portal:\n{{onboardingLink}}\n\nYour onboarding may include tax forms, direct deposit, required agreements, compliance documents, training, and scheduling information.\n\nPlease complete the required items before your start date.\n\nQuestions? {{supportEmail}}',
  updated_at = now()
WHERE tenant_id IS NULL
  AND template_key = 'placement_accepted'
  AND locale = 'en'
  AND is_active_version = true
  AND status = 'active';
