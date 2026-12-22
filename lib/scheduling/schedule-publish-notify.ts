import type { SupabaseClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { sendCandidateEmail } from "@/lib/communication/send-candidate-email";
import { sendCandidateSms } from "@/lib/communication/send-candidate-sms";
import { createNotification } from "@/lib/notifications/create-notification";

export type PublishNotifyChange = {
  title: string;
  subtitle: string;
  notifyWorkerIds: string[];
};

export type PublishNotifyChannels = {
  push: boolean;
  sms: boolean;
  email: boolean;
};

export type ChannelDeliveryCount = {
  sent: number;
  skipped: number;
  failed: number;
};

export type PublishNotifyResult = {
  peopleNotified: number;
  email: ChannelDeliveryCount;
  sms: ChannelDeliveryCount;
  push: ChannelDeliveryCount;
};

type WorkerContact = {
  workerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  userId: string | null;
};

const WORKER_SCHEDULE_LINK = "/application/applicant-dashboard/schedule";

function emptyCounts(): ChannelDeliveryCount {
  return { sent: 0, skipped: 0, failed: 0 };
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed || null;
}

async function loadWorkerContacts(
  supabase: SupabaseClient,
  tenantId: string,
  workerIds: string[]
): Promise<WorkerContact[]> {
  const { data: workers, error } = await supabase
    .from("workers")
    .select("id, first_name, last_name, email, phone, candidate_id")
    .eq("tenant_id", tenantId)
    .in("id", workerIds);
  if (error) throw error;

  const candidateIds = [
    ...new Set(
      ((workers ?? []) as Array<{ candidate_id?: string | null }>)
        .map((row) => row.candidate_id)
        .filter((id): id is string => Boolean(id))
    ),
  ];
  const applicants = candidateIds.length
    ? await supabase
        .from("worker")
        .select("id, user_id, email, phone")
        .eq("tenant_id", tenantId)
        .in("id", candidateIds)
    : { data: [], error: null };
  if (applicants.error) throw applicants.error;
  const applicantById = new Map(
    ((applicants.data ?? []) as Array<{ id: string; user_id?: string | null; email?: string | null; phone?: string | null }>).map(
      (row) => [row.id, row]
    )
  );

  return ((workers ?? []) as Array<{
    id: string;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
    candidate_id?: string | null;
  }>).map((row) => {
    const applicant = row.candidate_id ? applicantById.get(row.candidate_id) : undefined;
    const name = `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() || "there";
    return {
      workerId: row.id,
      name,
      email: clean(row.email) ?? clean(applicant?.email),
      phone: clean(row.phone) ?? clean(applicant?.phone),
      userId: clean(applicant?.user_id),
    };
  });
}

function messageForWorker(name: string, changes: PublishNotifyChange[]) {
  const lines = changes.map((change) => `${change.title}. ${change.subtitle}`);
  const intro = `Hi ${name}, your published schedule was updated.`;
  return {
    title: changes.length === 1 ? "Schedule updated" : `${changes.length} schedule updates`,
    body: lines.join("\n"),
    emailSubject: "Your BrassHR schedule was updated",
    emailBody: `${intro}\n\n${lines.join("\n")}\n\nOpen your schedule: ${WORKER_SCHEDULE_LINK}`,
    smsBody: `BrassHR: ${changes.length === 1 ? changes[0].title : `${changes.length} schedule updates`}. Open your schedule in the worker app.`,
  };
}

async function sendWorkerPush(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  title: string,
  body: string
): Promise<"sent" | "skipped" | "failed"> {
  const notice = await createNotification(supabase, {
    tenantId,
    userId,
    type: "schedule_published",
    title,
    body,
    link: WORKER_SCHEDULE_LINK,
  });
  if (!notice) return "failed";

  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return "sent";

  const subscriptions = await supabase
    .from("notification_push_subscriptions")
    .select("id, endpoint, keys")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId);
  if (subscriptions.error) {
    console.error("[schedule-publish:push]", subscriptions.error.message);
    return "sent";
  }

  for (const subscription of (subscriptions.data ?? []) as Array<{
    id: string;
    endpoint: string;
    keys: { auth: string; p256dh: string };
  }>) {
    try {
      await webpush.sendNotification(subscription, JSON.stringify({
        title,
        body,
        tag: notice.id,
        link: WORKER_SCHEDULE_LINK,
        desktop: true,
      }), {
        TTL: 3600,
        timeout: 10_000,
        vapidDetails: {
          subject: process.env.VAPID_SUBJECT || "mailto:support@brasshr.com",
          publicKey,
          privateKey,
        },
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await supabase
          .from("notification_push_subscriptions")
          .delete()
          .eq("id", subscription.id)
          .eq("tenant_id", tenantId)
          .eq("user_id", userId);
      } else {
        console.error("[schedule-publish:push]", error instanceof Error ? error.message : "Push failed");
      }
    }
  }
  return "sent";
}

export async function notifyPublishedScheduleWorkers(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    workerIds: string[];
    changes: PublishNotifyChange[];
    channels: PublishNotifyChannels;
  }
): Promise<PublishNotifyResult> {
  const result: PublishNotifyResult = {
    peopleNotified: 0,
    email: emptyCounts(),
    sms: emptyCounts(),
    push: emptyCounts(),
  };
  const contacts = await loadWorkerContacts(supabase, input.tenantId, input.workerIds);

  for (const contact of contacts) {
    const changes = input.changes.filter((change) => change.notifyWorkerIds.includes(contact.workerId));
    if (!changes.length) continue;
    const message = messageForWorker(contact.name, changes);
    let delivered = false;

    if (input.channels.email) {
      if (!contact.email) result.email.skipped += 1;
      else {
        const sent = await sendCandidateEmail({
          to: contact.email,
          subject: message.emailSubject,
          body: message.emailBody,
        });
        if (sent.ok) {
          result.email.sent += 1;
          delivered = true;
        } else {
          result.email.failed += 1;
          console.error("[schedule-publish:email]", sent.error);
        }
      }
    }

    if (input.channels.sms) {
      if (!contact.phone) result.sms.skipped += 1;
      else {
        const sent = await sendCandidateSms({ to: contact.phone, body: message.smsBody });
        if (sent.ok) {
          result.sms.sent += 1;
          delivered = true;
        } else {
          result.sms.failed += 1;
          console.error("[schedule-publish:sms]", sent.error);
        }
      }
    }

    if (input.channels.push) {
      if (!contact.userId) result.push.skipped += 1;
      else {
        const status = await sendWorkerPush(supabase, input.tenantId, contact.userId, message.title, message.body);
        result.push[status] += 1;
        if (status === "sent") delivered = true;
      }
    }

    if (delivered) result.peopleNotified += 1;
  }

  return result;
}
