import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { isUuid } from "@/lib/validation/uuid";
import { timeSpan } from "@/lib/perf/server-timing";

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

export async function GET(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });

    const jobId = req.nextUrl.searchParams.get("jobId")?.trim();

    const { data, error } = await timeSpan("applicants-metrics", () =>
      supabase.rpc("staff_application_metrics", {
        p_tenant_id: tenantId,
        p_job_id: jobId && isUuid(jobId) ? jobId : null,
      })
    );
    if (error) throw error;
    const metrics = typeof data === "string" ? JSON.parse(data) : data;
    if (!metrics?.timeframes) throw new Error("Applicant metrics are unavailable");
    return NextResponse.json(metrics);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load metrics";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
