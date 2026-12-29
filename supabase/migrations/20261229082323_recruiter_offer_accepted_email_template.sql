-- Global email template: sent to recruiter / admin staff when a candidate accepts an offer.

INSERT INTO public.email_templates (
  tenant_id, template_key, name, subject, body_html, body_text, variables,
  locale, status, version, is_active_version
)
SELECT
  NULL,
  'recruiter_offer_accepted',
  'Candidate accepted offer (Recruiter notification)',
  '{{candidateName}} accepted offer for {{jobTitle}}',
  $$<p>Hi,</p><p><strong>{{candidateName}}</strong> accepted the offer for <strong>{{jobTitle}}</strong>.</p><p>You can review their hire journey here:</p><p><a href="{{candidateLink}}" style="display:inline-block;padding:10px 18px;background-color:#0F2744;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">View Candidate in Hire Journey</a></p><p style="font-size:13px;color:#64748B;">If the button does not work, copy and paste this URL into your browser:<br>{{candidateLink}}</p><p>Best regards,<br>{{tenantName}} Recruiting Team</p>$$,
  $$Hi,

{{candidateName}} accepted the offer for {{jobTitle}}.

Review their hire journey:
{{candidateLink}}

Best regards,
{{tenantName}} Recruiting Team$$,
  '[{"key":"candidateName","required":true},{"key":"jobTitle","required":true},{"key":"candidateLink","required":true},{"key":"tenantName","required":false}]'::jsonb,
  'en',
  'active',
  1,
  true
WHERE NOT EXISTS (
  SELECT 1
  FROM public.email_templates t
  WHERE t.tenant_id IS NULL
    AND t.template_key = 'recruiter_offer_accepted'
    AND t.locale = 'en'
    AND t.version = 1
);
