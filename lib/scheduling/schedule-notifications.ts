import type { SupabaseClient } from "@supabase/supabase-js";
import { createNotification } from "@/lib/notifications/create-notification";

export const WORKER_SCHEDULE_PORTAL_LINK = "/application/applicant-dashboard/schedule";
export const WORKER_DOCUMENTS_PORTAL_LINK = "/application/applicant-dashboard";

export type WorkerNotificationTarget = {
  employmentWorkerId: string | null;
  candidateId: string | null;
  userId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
};

export type MultiChannelNotificationResult = {
  inApp: number;
  email: number;
  sms: number;
};

function clean(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Resolves worker contact details (`user_id`, `email`, `phone`, `name`) from
 * employment (`workers`) and candidate (`worker`) tables within the tenant.
 */
export async function loadWorkerNotificationTargets(
  supabase: SupabaseClient,
  tenantId: string,
  ids: {
    employmentWorkerIds?: ReadonlyArray<string | null | undefined>;
    candidateIds?: ReadonlyArray<string | null | undefined>;
  },
): Promise<WorkerNotificationTarget[]> {
  if (typeof (supabase as { from?: unknown } | null)?.from !== "function") {
    return [];
  }

  const empIds = Array.from(
    new Set((ids.employmentWorkerIds ?? []).map((v) => v?.trim() ?? "").filter(Boolean)),
  );
  const candIdsInput = Array.from(
    new Set((ids.candidateIds ?? []).map((v) => v?.trim() ?? "").filter(Boolean)),
  );

  if (empIds.length === 0 && candIdsInput.length === 0) return [];

  type EmpRow = {
    id: string;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
    candidate_id?: string | null;
  };
  type CandRow = {
    id: string;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
    user_id?: string | null;
  };

  let empRows: EmpRow[] = [];
  if (empIds.length > 0) {
    const res = await supabase
      .from("workers")
      .select("id, first_name, last_name, email, phone, candidate_id")
      .eq("tenant_id", tenantId)
      .in("id", empIds);
    if (!res.error && Array.isArray(res.data)) {
      empRows = res.data as EmpRow[];
    }
  } else if (candIdsInput.length > 0) {
    const res = await supabase
      .from("workers")
      .select("id, first_name, last_name, email, phone, candidate_id")
      .eq("tenant_id", tenantId)
      .in("candidate_id", candIdsInput);
    if (!res.error && Array.isArray(res.data)) {
      empRows = res.data as EmpRow[];
    }
  }

  const allCandidateIds = Array.from(
    new Set([
      ...candIdsInput,
      ...empRows.map((r) => clean(r.candidate_id)).filter((v): v is string => Boolean(v)),
    ]),
  );

  let candRows: CandRow[] = [];
  if (allCandidateIds.length > 0) {
    const res = await supabase
      .from("worker")
      .select("id, first_name, last_name, email, phone, user_id")
      .eq("tenant_id", tenantId)
      .in("id", allCandidateIds);
    if (!res.error && Array.isArray(res.data)) {
      candRows = res.data as CandRow[];
    }
  }

  const candById = new Map(candRows.map((r) => [r.id, r]));
  const empByCandId = new Map(
    empRows
      .filter((r) => Boolean(clean(r.candidate_id)))
      .map((r) => [String(r.candidate_id), r]),
  );

  const targets: WorkerNotificationTarget[] = [];
  const seenKeys = new Set<string>();

  for (const emp of empRows) {
    const cand = emp.candidate_id ? candById.get(emp.candidate_id) : undefined;
    const name =
      `${emp.first_name ?? cand?.first_name ?? ""} ${emp.last_name ?? cand?.last_name ?? ""}`.trim() ||
      "there";
    const key = `emp:${emp.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    targets.push({
      employmentWorkerId: emp.id,
      candidateId: clean(emp.candidate_id),
      userId: clean(cand?.user_id),
      name,
      email: clean(emp.email) ?? clean(cand?.email),
      phone: clean(emp.phone) ?? clean(cand?.phone),
    });
  }

  for (const candId of candIdsInput) {
    const emp = empByCandId.get(candId);
    if (emp && seenKeys.has(`emp:${emp.id}`)) continue;
    const cand = candById.get(candId);
    if (!cand) continue;
    const key = `cand:${cand.id}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const name = `${cand.first_name ?? ""} ${cand.last_name ?? ""}`.trim() || "there";
    targets.push({
      employmentWorkerId: emp?.id ?? null,
      candidateId: cand.id,
      userId: clean(cand.user_id),
      name,
      email: clean(cand.email),
      phone: clean(cand.phone),
    });
  }

  return targets;
}

/**
 * Best-effort delivery across in-app, email, and SMS for scheduling decisions (API-30).
 * Failures are logged and never abort the caller's scheduling transaction.
 */
export async function notifyWorkersMultiChannel(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    employmentWorkerIds?: ReadonlyArray<string | null | undefined>;
    candidateIds?: ReadonlyArray<string | null | undefined>;
    type: string;
    title: string;
    body: string;
    emailSubject?: string;
    emailBody?: string;
    smsBody?: string;
    link?: string;
  },
): Promise<MultiChannelNotificationResult> {
  const counts: MultiChannelNotificationResult = { inApp: 0, email: 0, sms: 0 };
  try {
    const targets = await loadWorkerNotificationTargets(supabase, input.tenantId, {
      employmentWorkerIds: input.employmentWorkerIds,
      candidateIds: input.candidateIds,
    });
    if (targets.length === 0) return counts;

    const link = input.link ?? WORKER_SCHEDULE_PORTAL_LINK;
    const subject = input.emailSubject ?? input.title;
    const emailBody = input.emailBody ?? `${input.title}\n\n${input.body}\n\nOpen: ${link}`;
    const smsBody = input.smsBody ?? `BrassHR: ${input.title}. ${input.body}`;

    for (const target of targets) {
      if (target.userId) {
        const notice = await createNotification(supabase, {
          tenantId: input.tenantId,
          userId: target.userId,
          type: input.type,
          title: input.title,
          body: input.body,
          link,
        }).catch(() => null);
        if (notice) counts.inApp += 1;
      }

      if (target.email) {
        const { sendCandidateEmail } = await import("@/lib/communication/send-candidate-email");
        const sent = await sendCandidateEmail({
          to: target.email,
          subject,
          body: emailBody,
        }).catch(() => ({ ok: false as const }));
        if (sent.ok) counts.email += 1;
      }

      if (target.phone) {
        const { sendCandidateSms } = await import("@/lib/communication/send-candidate-sms");
        const sent = await sendCandidateSms({
          to: target.phone,
          body: smsBody,
        }).catch(() => ({ ok: false as const }));
        if (sent.ok) counts.sms += 1;
      }
    }
  } catch (error) {
    console.error(`[scheduling:notify:${input.type}]`, error);
  }
  return counts;
}
