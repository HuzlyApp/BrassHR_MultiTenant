import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { JOB_APPLICATION_APPLICANT_EMBED } from "@/lib/jobs/application-applicant-display";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { isUuid } from "@/lib/validation/uuid";
import { loadTenantConvertedWorkerIdentities } from "@/lib/admin/converted-worker-identities";

export const runtime = "nodejs";

export type MetricsTimeframeKey =
  | "15_days"
  | "30_days"
  | "3_months"
  | "6_months"
  | "1_year"
  | "all_time";

export type ApplicationMetricsCounts = {
  total: number;
  shortlisted: number;
  review: number;
  hired: number;
};

type MetricsRow = {
  id?: string | null;
  status?: string | null;
  workflow_phase?: string | null;
  created_at?: string | null;
  submitted_at?: string | null;
  worker_id?: string | null;
  application_statuses?:
    | { system_key?: string | null; name?: string | null }
    | Array<{ system_key?: string | null; name?: string | null }>
    | null;
  worker?:
    | { email?: string | null }
    | Array<{ email?: string | null }>
    | null;
  applicant_profiles?:
    | { email?: string | null }
    | Array<{ email?: string | null }>
    | null;
};

function oneEmbedded<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function applicantKey(row: MetricsRow): string {
  const worker = oneEmbedded(row.worker);
  const profile = oneEmbedded(row.applicant_profiles);
  const email = String(worker?.email ?? profile?.email ?? "")
    .trim()
    .toLowerCase();
  if (email) return `email:${email}`;
  const workerId = String(row.worker_id ?? "").trim();
  if (workerId) return `worker:${workerId}`;
  return `id:${String(row.id ?? "")}`;
}

function appliedAtMs(row: MetricsRow, fallback: number): number {
  const raw = row.submitted_at || row.created_at;
  if (!raw) return fallback;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : fallback;
}

function classifyStatus(row: MetricsRow): {
  archivedOrWithdrawn: boolean;
  isShortlisted: boolean;
  isHired: boolean;
  isReview: boolean;
} {
  const statusStr = String(row.status ?? "").toLowerCase().trim();
  const appStatusJoin = oneEmbedded(row.application_statuses);
  const sysKey = String(appStatusJoin?.system_key ?? statusStr).toLowerCase().trim();
  const phase = String(row.workflow_phase ?? "").toLowerCase().trim();

  const archivedOrWithdrawn =
    statusStr === "archived" ||
    statusStr === "withdrawn" ||
    sysKey === "archived";

  const isShortlisted = sysKey === "shortlisted" || statusStr === "shortlisted";
  const isHired =
    sysKey === "hired" ||
    statusStr === "hired" ||
    phase === "post_hire" ||
    phase === "completed";
  const isReview =
    !isShortlisted &&
    !isHired &&
    (sysKey === "reviewing" ||
      sysKey === "new" ||
      sysKey === "interviewing" ||
      statusStr === "reviewing" ||
      statusStr === "new" ||
      statusStr === "submitted" ||
      statusStr === "in_progress" ||
      statusStr === "interviewing");

  return { archivedOrWithdrawn, isShortlisted, isHired, isReview };
}

export async function GET(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });

    const jobId = req.nextUrl.searchParams.get("jobId")?.trim();
    const scopedJobId = jobId && isUuid(jobId) ? jobId : null;

    const PAGE = 1000;
    const rows: MetricsRow[] = [];
    for (let from = 0; from < 50_000; from += PAGE) {
      let query = supabase
        .from("job_applications")
        .select(
          `id, status, status_id, workflow_phase, created_at, submitted_at, worker_id, application_statuses(system_key, name), ${JOB_APPLICATION_APPLICANT_EMBED}`
        )
        .eq("tenant_id", tenantId)
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (scopedJobId) query = query.eq("job_requisition_id", scopedJobId);

      const { data, error } = await query;
      if (error) throw error;
      const chunk = (data ?? []) as MetricsRow[];
      rows.push(...chunk);
      if (chunk.length < PAGE) break;
    }

    const listResult = await supabase.rpc("staff_application_list_page", {
      p_tenant_id: tenantId,
      p_job_id: scopedJobId,
      p_limit: 1,
      p_offset: 0,
    });
    if (listResult.error) throw listResult.error;

    // Newest application wins per unique applicant (matches list grouping).
    const newestByApplicant = new Map<string, MetricsRow>();
    const converted = await loadTenantConvertedWorkerIdentities(supabase, tenantId);
    const now = Date.now();
    for (const row of rows) {
      if (converted.candidateIds.has(String(row.worker_id ?? "")) || converted.sourceApplicationIds.has(String(row.id ?? ""))) continue;
      const key = applicantKey(row);
      const existing = newestByApplicant.get(key);
      if (!existing || appliedAtMs(row, now) >= appliedAtMs(existing, now)) {
        newestByApplicant.set(key, row);
      }
    }

    const cutoffs: Record<MetricsTimeframeKey, number | null> = {
      "15_days": now - 15 * 86400000,
      "30_days": now - 30 * 86400000,
      "3_months": now - 90 * 86400000,
      "6_months": now - 180 * 86400000,
      "1_year": now - 365 * 86400000,
      all_time: null,
    };

    const timeframes: Record<MetricsTimeframeKey, ApplicationMetricsCounts> = {
      "15_days": { total: 0, shortlisted: 0, review: 0, hired: 0 },
      "30_days": { total: 0, shortlisted: 0, review: 0, hired: 0 },
      "3_months": { total: 0, shortlisted: 0, review: 0, hired: 0 },
      "6_months": { total: 0, shortlisted: 0, review: 0, hired: 0 },
      "1_year": { total: 0, shortlisted: 0, review: 0, hired: 0 },
      all_time: { total: 0, shortlisted: 0, review: 0, hired: 0 },
    };

    for (const row of newestByApplicant.values()) {
      const { archivedOrWithdrawn, isShortlisted, isHired, isReview } = classifyStatus(row);
      if (archivedOrWithdrawn) continue;

      const createdAtMs = appliedAtMs(row, now);
      for (const [key, cutoff] of Object.entries(cutoffs) as Array<
        [MetricsTimeframeKey, number | null]
      >) {
        if (cutoff === null || createdAtMs >= cutoff) {
          timeframes[key].total += 1;
          if (isShortlisted) timeframes[key].shortlisted += 1;
          if (isReview) timeframes[key].review += 1;
          if (isHired) timeframes[key].hired += 1;
        }
      }
    }

    // Exact All-tab unique total from the same RPC the table uses.
    const list =
      typeof listResult.data === "string" ? JSON.parse(listResult.data) : listResult.data;
    const total = Number(list?.total);
    if (!Number.isFinite(total) || total < 0) throw new Error("Applicant totals are unavailable");
    timeframes.all_time.total = total;

    return NextResponse.json({ timeframes });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load metrics";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
