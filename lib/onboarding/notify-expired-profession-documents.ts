import { Resend } from "resend";
import type { SupabaseClient } from "@supabase/supabase-js";
import { easternDateString } from "@/lib/datetime/eastern";
import { isExternalAccessExpired } from "@/lib/auth/external-users";
import { buildFromEmailAddress } from "@/lib/email/from-address";
import {
  createNotificationsForUsers,
  listTenantStaffUserIds,
} from "@/lib/notifications/create-notification";
import { isProfessionDocumentExpired } from "@/lib/onboarding/profession-step-uploads";
import { writeActivityLog } from "@/lib/audit/activity-log";

export const PROFESSION_DOCUMENT_EXPIRED_TYPE = "profession_document_expired";

export type ExpiredProfessionNotice = {
  uploadId: string;
  tenantId: string;
  workerId: string;
  title: string;
  expiryDate: string;
  candidateName: string;
  professionId?: string | null;
  workerEmail?: string | null;
};

type UploadRow = {
  id: string;
  tenantId: string;
  workerId: string;
  professionDocumentId: string;
  expiryDate: string | null;
  uploadedAt: string | null;
  title: string;
  candidateName: string;
  professionId?: string | null;
  workerEmail?: string | null;
};

export function professionDocumentExpiredLink(workerId: string, uploadId: string): string {
  return `/admin_recruiter/candidates/${encodeURIComponent(workerId)}/hire-journey?upload=${encodeURIComponent(uploadId)}`;
}

/** Keep the newest file for each profession document, and only when that file is expired. */
export function pickLatestExpiredUploads(rows: UploadRow[], today: string): ExpiredProfessionNotice[] {
  const ordered = [...rows].sort((a, b) => {
    const aTime = Date.parse(a.uploadedAt ?? "") || 0;
    const bTime = Date.parse(b.uploadedAt ?? "") || 0;
    return bTime - aTime;
  });
  const latest = new Map<string, UploadRow>();
  for (const row of ordered) {
    const key = `${row.tenantId}:${row.workerId}:${row.professionDocumentId}`;
    if (!latest.has(key)) latest.set(key, row);
  }
  return [...latest.values()]
    .filter((row) => isProfessionDocumentExpired(row.expiryDate, today))
    .map((row) => ({
      uploadId: row.id,
      tenantId: row.tenantId,
      workerId: row.workerId,
      title: row.title.trim() || "Document",
      expiryDate: String(row.expiryDate).slice(0, 10),
      candidateName: row.candidateName.trim() || "A candidate",
      ...(row.professionId ? { professionId: row.professionId } : {}),
      ...(row.workerEmail ? { workerEmail: row.workerEmail } : {}),
    }));
}

function asText(value: unknown): string {
  return String(value ?? "").trim();
}

export async function loadLatestExpiredProfessionUploads(
  supabase: SupabaseClient,
  today = easternDateString(new Date())
): Promise<ExpiredProfessionNotice[]> {
  const { data, error } = await supabase
    .from("worker_profession_document_uploads")
    .select("id, tenant_id, worker_id, profession_document_id, expiry_date, uploaded_at")
    .not("expiry_date", "is", null)
    .order("uploaded_at", { ascending: false })
    .limit(500);
  if (error) throw error;

  const uploads = (data ?? []) as Array<Record<string, unknown>>;
  if (!uploads.length) return [];

  const documentIds = [...new Set(uploads.map((row) => asText(row.profession_document_id)).filter(Boolean))];
  const workerIds = [...new Set(uploads.map((row) => asText(row.worker_id)).filter(Boolean))];
  const [documentsResult, workersResult] = await Promise.all([
    supabase.from("tenant_profession_documents").select("id, name, profession_id").in("id", documentIds),
    supabase.from("worker").select("id, first_name, last_name, email").in("id", workerIds),
  ]);
  if (documentsResult.error) throw documentsResult.error;
  if (workersResult.error) throw workersResult.error;

  const titles = new Map(
    ((documentsResult.data ?? []) as Array<Record<string, unknown>>).map((row) => [
      asText(row.id),
      asText(row.name),
    ])
  );
  const professionIds = new Map(
    ((documentsResult.data ?? []) as Array<Record<string, unknown>>).map((row) => [
      asText(row.id),
      asText(row.profession_id) || null,
    ])
  );
  const names = new Map(
    ((workersResult.data ?? []) as Array<Record<string, unknown>>).map((row) => [
      asText(row.id),
      [asText(row.first_name), asText(row.last_name)].filter(Boolean).join(" "),
    ])
  );
  const emails = new Map(
    ((workersResult.data ?? []) as Array<Record<string, unknown>>).map((row) => [
      asText(row.id),
      asText(row.email) || null,
    ])
  );

  return pickLatestExpiredUploads(
    uploads.map((row) => {
      const workerId = asText(row.worker_id);
      const professionDocumentId = asText(row.profession_document_id);
      return {
        id: asText(row.id),
        tenantId: asText(row.tenant_id),
        workerId,
        professionDocumentId,
        expiryDate: asText(row.expiry_date) || null,
        uploadedAt: asText(row.uploaded_at) || null,
        title: titles.get(professionDocumentId) || "Document",
        candidateName: names.get(workerId) || "A candidate",
        professionId: professionIds.get(professionDocumentId) ?? null,
        workerEmail: emails.get(workerId) ?? null,
      };
    }),
    today
  );
}

type TenantProfessionPolicy = {
  id: string;
  responsible_party_type?: string | null;
  responsible_user_id?: string | null;
  responsible_worker_id?: string | null;
  responsible_email_alias?: string | null;
};

type TenantRoleMember = {
  user_id: string;
  role?: string | null;
  is_active?: boolean | null;
  user_category?: string | null;
  external_role_type?: string | null;
  access_expires_at?: string | null;
};

async function sendExpiredDocumentEmailAlert(params: {
  to: string;
  title: string;
  candidateName: string;
  expiryDate: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  try {
    const resend = new Resend(apiKey);
    const displayName = process.env.RESEND_FROM_DISPLAY_NAME?.trim() || "Brass HR";
    const from = `${displayName} <${buildFromEmailAddress("notifications")}>`;
    const { error } = await resend.emails.send({
      from,
      to: params.to,
      subject: `Document expired: ${params.title}`,
      text: `${params.candidateName}'s ${params.title} expired on ${params.expiryDate}. Please upload a renewed document or follow up with the candidate.`,
    });
    return !error;
  } catch {
    return false;
  }
}

export async function resolveProfessionExpiredAlertTargets(
  supabase: SupabaseClient,
  tenantId: string,
  profession: TenantProfessionPolicy | null | undefined,
  fallbackStaffIds: string[],
  activeMembers: TenantRoleMember[],
  activeUserIds: Set<string>,
  notice: ExpiredProfessionNotice
): Promise<{ mode: "email_only"; email: string } | { mode: "users"; userIds: string[] }> {
  const memberByUserId = new Map(activeMembers.map((m) => [m.user_id, m]));
  const complianceAdminIds = activeMembers
    .filter((m) => {
      if (!activeUserIds.has(m.user_id) || m.is_active === false) return false;
      if (m.user_category === "external") {
        return m.external_role_type === "compliance_contact" && !isExternalAccessExpired(m.access_expires_at);
      }
      const roleKey = asText(m.role).toLowerCase();
      return roleKey === "admin" || roleKey === "owner";
    })
    .map((m) => m.user_id);

  const fallbackIds = complianceAdminIds.length > 0 ? complianceAdminIds : fallbackStaffIds;

  const partyType = asText(profession?.responsible_party_type);
  if (partyType === "email_alias") {
    const alias = asText(profession?.responsible_email_alias).toLowerCase();
    if (alias && alias.includes("@")) {
      return { mode: "email_only", email: alias };
    }
    return { mode: "users", userIds: fallbackIds };
  }

  if (partyType === "internal_user" || partyType === "external_user") {
    const uid = asText(profession?.responsible_user_id);
    const member = uid ? memberByUserId.get(uid) : undefined;
    const isValid =
      Boolean(uid) &&
      Boolean(member) &&
      member?.is_active !== false &&
      activeUserIds.has(uid) &&
      !(member?.user_category === "external" && isExternalAccessExpired(member?.access_expires_at));
    if (isValid) {
      return { mode: "users", userIds: [uid] };
    }
    return { mode: "users", userIds: fallbackIds };
  }

  if (partyType === "worker") {
    const targetWorkerId = asText(profession?.responsible_worker_id) || notice.workerId;
    if (targetWorkerId) {
      const { data: workerRow } = await supabase
        .from("workers")
        .select("id, user_id, email")
        .eq("tenant_id", tenantId)
        .eq("id", targetWorkerId)
        .is("archived_at", null)
        .maybeSingle();
      const rec = workerRow as { user_id?: string | null; email?: string | null } | null;
      if (rec?.user_id && activeUserIds.has(rec.user_id)) {
        return { mode: "users", userIds: [rec.user_id] };
      }
      const workerEmail = asText(rec?.email) || asText(notice.workerEmail);
      if (workerEmail && workerEmail.includes("@")) {
        return { mode: "email_only", email: workerEmail };
      }
    }
    if (notice.workerEmail && notice.workerEmail.includes("@")) {
      return { mode: "email_only", email: notice.workerEmail };
    }
    return { mode: "users", userIds: fallbackIds };
  }

  return { mode: "users", userIds: fallbackIds };
}

/** One alert per expired file routed by profession responsible party (fallback: compliance admin). */
export async function notifyExpiredProfessionDocuments(
  supabase: SupabaseClient,
  notices: ExpiredProfessionNotice[]
): Promise<number> {
  const pending = notices.filter((notice) => notice.uploadId && notice.tenantId && notice.workerId);
  if (!pending.length) return 0;

  const byTenant = new Map<string, ExpiredProfessionNotice[]>();
  for (const notice of pending) {
    const group = byTenant.get(notice.tenantId) ?? [];
    group.push(notice);
    byTenant.set(notice.tenantId, group);
  }

  let created = 0;
  for (const [tenantId, group] of byTenant) {
    const links = group.map((notice) => professionDocumentExpiredLink(notice.workerId, notice.uploadId));
    const { data, error } = await supabase
      .from("notifications")
      .select("link")
      .eq("tenant_id", tenantId)
      .eq("type", PROFESSION_DOCUMENT_EXPIRED_TYPE)
      .in("link", links);
    if (error) {
      console.warn("[profession-document-expired] lookup", error.message);
      continue;
    }
    const existing = new Set(
      ((data ?? []) as Array<{ link?: string | null }>).map((row) => String(row.link ?? ""))
    );

    const professionIds = [...new Set(group.map((n) => n.professionId).filter((id): id is string => Boolean(id)))];
    const professionMap = new Map<string, TenantProfessionPolicy>();
    if (professionIds.length > 0) {
      const profRes = await supabase
        .from("tenant_professions")
        .select("id, responsible_party_type, responsible_user_id, responsible_worker_id, responsible_email_alias")
        .eq("tenant_id", tenantId)
        .in("id", professionIds);
      if (!profRes.error && Array.isArray(profRes.data)) {
        for (const p of profRes.data as TenantProfessionPolicy[]) {
          professionMap.set(p.id, p);
        }
      }
    }

    const fallbackStaffIds = await listTenantStaffUserIds(supabase, tenantId);
    let roleRows: TenantRoleMember[] = [];
    const roleRes = await supabase
      .from("user_roles")
      .select("user_id, role, is_active, user_category, external_role_type, access_expires_at")
      .eq("tenant_id", tenantId);
    if (!roleRes.error && Array.isArray(roleRes.data)) {
      roleRows = roleRes.data as TenantRoleMember[];
    }
    const allUserIds = [...new Set([...roleRows.map((r) => r.user_id), ...fallbackStaffIds])].filter(Boolean);
    const activeUserIds = new Set<string>(fallbackStaffIds);
    if (allUserIds.length > 0) {
      const usersRes = await supabase.from("users").select("id, is_active").in("id", allUserIds);
      if (!usersRes.error && Array.isArray(usersRes.data)) {
        for (const u of usersRes.data as Array<{ id: string; is_active?: boolean | null }>) {
          if (u.is_active === false) {
            activeUserIds.delete(u.id);
          } else {
            activeUserIds.add(u.id);
          }
        }
      }
    }

    // Check previously sent email-only alerts so email aliases do not duplicate across cron runs.
    const uploadIds = group.map((n) => n.uploadId);
    const sentEmailUploads = new Set<string>();
    if (uploadIds.length > 0) {
      const auditRes = await supabase
        .from("activity_log")
        .select("entity_id")
        .eq("tenant_id", tenantId)
        .eq("entity_type", "profession_document_expired_email")
        .in("entity_id", uploadIds);
      if (!auditRes.error && Array.isArray(auditRes.data)) {
        for (const row of auditRes.data as Array<{ entity_id?: string | null }>) {
          if (row.entity_id) sentEmailUploads.add(row.entity_id);
        }
      }
    }

    for (const notice of group) {
      const link = professionDocumentExpiredLink(notice.workerId, notice.uploadId);
      if (existing.has(link) || sentEmailUploads.has(notice.uploadId)) continue;

      const profession = notice.professionId ? professionMap.get(notice.professionId) : null;
      const target = await resolveProfessionExpiredAlertTargets(
        supabase,
        tenantId,
        profession,
        fallbackStaffIds,
        roleRows,
        activeUserIds,
        notice
      );

      if (target.mode === "email_only") {
        const sent = await sendExpiredDocumentEmailAlert({
          to: target.email,
          title: notice.title,
          candidateName: notice.candidateName,
          expiryDate: notice.expiryDate,
        });
        if (sent) {
          created += 1;
          sentEmailUploads.add(notice.uploadId);
          await writeActivityLog({
            actorUserId: null,
            action: "profession_document.expired_email_sent",
            entityType: "profession_document_expired_email",
            entityId: notice.uploadId,
            tenantId,
            metadata: { to: target.email, worker_id: notice.workerId, title: notice.title },
          });
        }
        continue;
      }

      if (!target.userIds.length) continue;
      const count = await createNotificationsForUsers(supabase, {
        tenantId,
        userIds: target.userIds,
        type: PROFESSION_DOCUMENT_EXPIRED_TYPE,
        title: `Document expired: ${notice.title}`,
        body: `${notice.candidateName}'s ${notice.title} expired on ${notice.expiryDate}.`,
        link,
      });
      if (count > 0) {
        created += count;
        existing.add(link);
      }
    }
  }
  return created;
}
