import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { writeActivityLog } from "@/lib/audit/activity-log";
import { sendCandidateEmail } from "@/lib/communication/send-candidate-email";
import { sendTemplatedEmail } from "@/lib/email/send-templated-email";
import { resolveEmailTemplate } from "@/lib/email-templates/resolver";
import { EMAIL_TEMPLATE_TYPE } from "@/lib/email-templates/template-keys";
import {
  createNotificationsForUsers,
  listTenantStaffUserIds,
} from "@/lib/notifications/create-notification";
import { resolveHrNotifyEmails } from "@/lib/onboarding/resolve-hr-notify-emails";

export type NotifyRecruiterOfferAcceptedParams = {
  tenantId: string;
  workerId: string;
  applicationId: string | null;
  stepId?: string | null;
  origin?: string | null;
  request?: Request;
};

export type NotifyRecruiterOfferAcceptedResult = {
  notified: boolean;
  reason?: string;
  inAppRecipientsCount: number;
  emailsSentCount: number;
  candidateName: string;
  jobTitle: string;
};

type JobRequisitionJoin = {
  public_title?: string | null;
  source_job_title?: string | null;
  title?: string | null;
  assigned_recruiter_user_id?: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstRelated<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function offerAcceptedNoticeCopy(
  candidateName: string,
  jobTitle: string
): { title: string; body: string } {
  const name = candidateName.trim() || "Candidate";
  const job = jobTitle.trim() || "this job";
  return {
    title: "Offer accepted",
    body: `${name} accepted offer for ${job}`,
  };
}

export async function notifyRecruiterOnOfferAccepted(
  supabase: SupabaseClient,
  params: NotifyRecruiterOfferAcceptedParams
): Promise<NotifyRecruiterOfferAcceptedResult> {
  const empty: NotifyRecruiterOfferAcceptedResult = {
    notified: false,
    inAppRecipientsCount: 0,
    emailsSentCount: 0,
    candidateName: "Candidate",
    jobTitle: "this job",
  };

  const stepId = params.stepId?.trim() || null;
  if (stepId) {
    try {
      const { data: existingProgress } = await supabase
        .from("worker_onboarding_step_progress")
        .select("data")
        .eq("worker_id", params.workerId)
        .eq("onboarding_step_id", stepId)
        .maybeSingle();
      if (asRecord(existingProgress?.data)?.offer_accepted_notified_at) {
        return { ...empty, reason: "ALREADY_NOTIFIED" };
      }
    } catch {
      /* continue to notifications check */
    }
  }

  const [workerRes, appRes, tenantRes] = await Promise.all([
    supabase
      .from("worker")
      .select("id, first_name, last_name, email, job_role, assigned_recruiter_user_id")
      .eq("id", params.workerId)
      .eq("tenant_id", params.tenantId)
      .maybeSingle(),
    params.applicationId
      ? supabase
          .from("job_applications")
          .select(
            `
            id,
            assigned_recruiter_user_id,
            job_requisitions(public_title, source_job_title, title, assigned_recruiter_user_id),
            onboarding_flows(title)
          `
          )
          .eq("id", params.applicationId)
          .eq("tenant_id", params.tenantId)
          .maybeSingle()
      : supabase
          .from("job_applications")
          .select(
            `
            id,
            assigned_recruiter_user_id,
            job_requisitions(public_title, source_job_title, title, assigned_recruiter_user_id),
            onboarding_flows(title)
          `
          )
          .eq("worker_id", params.workerId)
          .eq("tenant_id", params.tenantId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
    supabase.from("tenants").select("name").eq("id", params.tenantId).maybeSingle(),
  ]);

  const worker = workerRes.data;
  let app = appRes.data;
  if (!app) {
    const fallbackApp = await supabase
      .from("job_applications")
      .select(
        `
        id,
        assigned_recruiter_user_id,
        job_requisitions(public_title, source_job_title, title, assigned_recruiter_user_id),
        onboarding_flows(title)
      `
      )
      .eq("worker_id", params.workerId)
      .eq("tenant_id", params.tenantId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    app = fallbackApp.data;
  }

  const candidateName =
    `${worker?.first_name ?? ""} ${worker?.last_name ?? ""}`.trim() ||
    worker?.email ||
    "Candidate";
  const job = firstRelated(app?.job_requisitions as JobRequisitionJoin | JobRequisitionJoin[] | null);
  const flow = firstRelated(
    app?.onboarding_flows as { title?: string | null } | Array<{ title?: string | null }> | null
  );
  const jobTitle =
    job?.public_title?.trim() ||
    job?.source_job_title?.trim() ||
    job?.title?.trim() ||
    flow?.title?.trim() ||
    worker?.job_role?.trim() ||
    "this job";
  const copy = offerAcceptedNoticeCopy(candidateName, jobTitle);

  try {
    const { data: existingNotifs } = await supabase
      .from("notifications")
      .select("id")
      .eq("tenant_id", params.tenantId)
      .eq("type", "offer_accepted")
      .eq("body", copy.body)
      .ilike("link", `%${params.workerId}%`)
      .limit(1);
    if (existingNotifs && existingNotifs.length > 0) {
      return { ...empty, reason: "ALREADY_NOTIFIED", candidateName, jobTitle };
    }
  } catch {
    /* continue if the duplicate check fails */
  }

  const assignedRecruiterId =
    app?.assigned_recruiter_user_id ||
    job?.assigned_recruiter_user_id ||
    worker?.assigned_recruiter_user_id ||
    null;
  const staffUserIds = await listTenantStaffUserIds(supabase, params.tenantId);
  const targetUserIds = Array.from(
    new Set([...staffUserIds, ...(assignedRecruiterId ? [assignedRecruiterId] : [])].filter(Boolean))
  );

  const hireJourneyPath = `/admin_recruiter/candidates/${encodeURIComponent(params.workerId)}/hire-journey?tab=pre_hire`;
  let inAppRecipientsCount = 0;
  if (targetUserIds.length > 0) {
    try {
      inAppRecipientsCount = await createNotificationsForUsers(supabase, {
        tenantId: params.tenantId,
        userIds: targetUserIds,
        type: "offer_accepted",
        title: copy.title,
        body: copy.body,
        link: hireJourneyPath,
      });
    } catch (notifErr) {
      console.warn("[notifyRecruiterOnOfferAccepted] in-app/push notification error", notifErr);
    }
  }

  const hrEmails = await resolveHrNotifyEmails(supabase, params.tenantId);
  let assignedEmail: string | null = null;
  if (assignedRecruiterId) {
    const { data: recUser } = await supabase
      .from("users")
      .select("email")
      .eq("id", assignedRecruiterId)
      .maybeSingle();
    if (recUser?.email && recUser.email.includes("@")) {
      assignedEmail = recUser.email.trim().toLowerCase();
    }
  }
  const recipientEmails = Array.from(
    new Set(
      [assignedEmail, ...hrEmails].filter((email): email is string => Boolean(email && email.includes("@")))
    )
  );

  const appOrigin =
    params.origin?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  const candidateLink = `${appOrigin}${hireJourneyPath}`;
  const tenantName = tenantRes.data?.name?.trim() || "Organization";
  const variables: Record<string, string> = {
    candidateName,
    jobTitle,
    candidateLink,
    tenantName,
  };

  let useTemplate = false;
  try {
    const resolved = await resolveEmailTemplate(supabase, {
      tenantId: params.tenantId,
      templateKey: EMAIL_TEMPLATE_TYPE.RECRUITER_OFFER_ACCEPTED,
      locale: "en",
    });
    useTemplate = Boolean(resolved.template && resolved.template.status === "active");
  } catch {
    useTemplate = false;
  }

  const fallbackSubject = copy.body;
  const fallbackBodyText = `Hi,\n\n${candidateName} accepted the offer for ${jobTitle}.\n\nReview their hire journey:\n${candidateLink}\n\nBest regards,\n${tenantName} Recruiting Team`;
  const fallbackBodyHtml = `<p>Hi,</p><p><strong>${candidateName}</strong> accepted the offer for <strong>${jobTitle}</strong>.</p><p><a href="${candidateLink}">View Candidate in Hire Journey</a></p><p>Best regards,<br>${tenantName} Recruiting Team</p>`;

  let emailsSentCount = 0;
  for (const to of recipientEmails) {
    try {
      if (useTemplate) {
        const templated = await sendTemplatedEmail(supabase, {
          to,
          tenantId: params.tenantId,
          templateKey: EMAIL_TEMPLATE_TYPE.RECRUITER_OFFER_ACCEPTED,
          variables,
        });
        if (templated.sent) {
          emailsSentCount += 1;
          continue;
        }
      }
      const direct = await sendCandidateEmail({
        to,
        subject: fallbackSubject,
        body: fallbackBodyText,
        bodyHtml: fallbackBodyHtml,
      });
      if (direct.ok) emailsSentCount += 1;
    } catch (emailErr) {
      console.warn(`[notifyRecruiterOnOfferAccepted] email to ${to} failed`, emailErr);
    }
  }

  const notified = inAppRecipientsCount > 0 || emailsSentCount > 0;
  const notifiedAt = new Date().toISOString();
  if (stepId && notified) {
    try {
      const { data: currProgress } = await supabase
        .from("worker_onboarding_step_progress")
        .select("data")
        .eq("worker_id", params.workerId)
        .eq("onboarding_step_id", stepId)
        .maybeSingle();
      const currData = asRecord(currProgress?.data) ?? {};
      await supabase
        .from("worker_onboarding_step_progress")
        .update({
          data: {
            ...currData,
            offer_accepted_notified_at: notifiedAt,
            offer_accepted_notified_emails_count: emailsSentCount,
            offer_accepted_notified_in_app_count: inAppRecipientsCount,
          },
          updated_at: notifiedAt,
        })
        .eq("worker_id", params.workerId)
        .eq("onboarding_step_id", stepId);
    } catch (saveErr) {
      console.warn("[notifyRecruiterOnOfferAccepted] failed to persist notified flag", saveErr);
    }
  }

  await writeActivityLog({
    actorUserId: null,
    action: "offer_accepted_recruiter_notified",
    entityType: "job_application",
    entityId: params.applicationId || params.workerId,
    tenantId: params.tenantId,
    metadata: {
      worker_id: params.workerId,
      application_id: params.applicationId,
      candidate_name: candidateName,
      job_title: jobTitle,
      in_app_recipients_count: inAppRecipientsCount,
      emails_sent_count: emailsSentCount,
      recipients: recipientEmails,
    },
    request: params.request,
  }).catch(() => undefined);

  return {
    notified,
    inAppRecipientsCount,
    emailsSentCount,
    candidateName,
    jobTitle,
  };
}
