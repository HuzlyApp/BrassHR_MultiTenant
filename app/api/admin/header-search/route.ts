import { normalizeJobRoleLabel } from "@/lib/jobs/job-role-label";
import { NextRequest, NextResponse } from "next/server";
import { candidateProfileHref } from "@/app/admin_recruiter/candidates/candidate-links";
import type { AdminHeaderSearchItem } from "@/lib/admin/admin-header-search";
import { formatApiError } from "@/lib/api/format-api-error";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { isSmbTenant, isStaffingOnlyRecordForSmb } from "@/lib/tenant/smb-gating";

export const runtime = "nodejs";

type WorkerRow = {
  id: string;
  candidate_id?: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  job_role: string | null;
  status: string | null;
  worker_type?: string | null;
};

type JobRow = {
  id: string;
  public_title: string | null;
  source_job_title: string | null;
  internal_requisition_number?: string | null;
  status: string | null;
  location: string | null;
  employment_type?: string | null;
  placement_type?: string | null;
  source_type?: string | null;
  msp_name?: string | null;
  msp_client?: string | null;
  external_requisition_id?: string | null;
};

function personName(row: WorkerRow): string {
  const full = [row.first_name, row.last_name].map((part) => part?.trim()).filter(Boolean).join(" ");
  return full || row.email?.trim() || "Unnamed person";
}

function jobTitle(row: JobRow, smb: boolean): string {
  if (smb) {
    return row.public_title?.trim() || "Untitled job";
  }
  return (
    row.public_title?.trim() ||
    row.source_job_title?.trim() ||
    "Untitled job"
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json({ error: "Tenant required." }, { status: 400 });
    }

    const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
    if (q.length < 2) {
      return NextResponse.json({
        people: [],
        jobs: [] satisfies AdminHeaderSearchItem[],
        locations: [] satisfies AdminHeaderSearchItem[],
      });
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }

    const safe = q.slice(0, 200).replace(/[%_,]/g, " ").replace(/["\\]/g, "").trim();
    if (!safe) return NextResponse.json({ people: [], jobs: [], locations: [] });
    const quoted = `"%${safe}%"`;
    const tenantId = scope.tenantId;
    const smb = await isSmbTenant(supabase, tenantId).catch(() => false);

    const personFilter = [
      `first_name.ilike.${quoted}`,
      `last_name.ilike.${quoted}`,
      `email.ilike.${quoted}`,
      `job_role.ilike.${quoted}`,
    ].join(",");

    const jobOrFilter = smb
      ? [
          `public_title.ilike.${quoted}`,
          `internal_requisition_number.ilike.${quoted}`,
          `location.ilike.${quoted}`,
        ].join(",")
      : [
          `public_title.ilike.${quoted}`,
          `source_job_title.ilike.${quoted}`,
          `location.ilike.${quoted}`,
        ].join(",");

    const [candidatesRes, workersRes, jobsRes, locationsRes] = await Promise.all([
      supabase
        .from("worker")
        .select("id, first_name, last_name, email, job_role, status")
        .eq("tenant_id", tenantId)
        .or(personFilter)
        .order("created_at", { ascending: false })
        .limit(6),
      supabase
        .from("workers")
        .select(smb ? "id, candidate_id, first_name, last_name, email, job_role, status, worker_type" : "id, candidate_id, first_name, last_name, email, job_role, status")
        .eq("tenant_id", tenantId)
        .not("candidate_id", "is", null)
        .or(personFilter)
        .order("created_at", { ascending: false })
        .limit(6),
      supabase
        .from("job_requisitions")
        .select(
          smb
            ? "id, public_title, internal_requisition_number, status, location, employment_type, placement_type, source_type, msp_name, msp_client, external_requisition_id"
            : "id, public_title, source_job_title, status, location"
        )
        .eq("tenant_id", tenantId)
        .or(jobOrFilter)
        .order("created_at", { ascending: false })
        .limit(smb ? 10 : 5),
      supabase
        .from("facility")
        .select("id, name, address")
        .eq("tenant_id", tenantId)
        .is("archived_at", null)
        .or(`name.ilike.${quoted},address.ilike.${quoted}`)
        .order("name", { ascending: true })
        .limit(5),
    ]);

    if (candidatesRes.error) throw candidatesRes.error;
    if (workersRes.error) throw workersRes.error;
    if (jobsRes.error) throw jobsRes.error;
    if (locationsRes.error) {
      console.error("[admin/header-search GET] locations", locationsRes.error);
    }

    const candidateRows = (candidatesRes.data ?? []) as unknown as WorkerRow[];
    const employmentRows = ((workersRes.data ?? []) as unknown as WorkerRow[]).filter(
      (row) => !smb || !isStaffingOnlyRecordForSmb(row)
    );
    const candidateIdSet = new Set(candidateRows.map((row) => row.id));
    const missingCandidateIds = Array.from(
      new Set(
        employmentRows
          .map((row) => row.candidate_id?.trim() ?? "")
          .filter((id) => Boolean(id) && !candidateIdSet.has(id))
      )
    );
    if (missingCandidateIds.length > 0) {
      const { data: verifiedCandidates, error: verifyErr } = await supabase
        .from("worker")
        .select("id")
        .eq("tenant_id", tenantId)
        .in("id", missingCandidateIds);
      if (verifyErr) throw verifyErr;
      for (const row of (verifiedCandidates ?? []) as Array<{ id: string }>) {
        candidateIdSet.add(row.id);
      }
    }

    // FSD N4: in SMB, exclude candidates whose only applications are Staffing-only EOR/RnR/MSP jobs.
    const hiddenCandidateIds = new Set<string>();
    if (smb && candidateIdSet.size > 0) {
      const { data: appLinks } = await supabase
        .from("job_applications")
        .select("worker_id, job_requisitions(employment_type, placement_type, source_type, msp_name, msp_client, external_requisition_id)")
        .eq("tenant_id", tenantId)
        .in("worker_id", Array.from(candidateIdSet));
      const appsByWorker = new Map<string, Array<{
        employment_type?: unknown;
        placement_type?: unknown;
        source_type?: unknown;
        msp_name?: unknown;
        msp_client?: unknown;
        external_requisition_id?: unknown;
      }>>();
      for (const link of (appLinks ?? []) as Array<{
        worker_id?: string | null;
        job_requisitions?:
          | { employment_type?: unknown; placement_type?: unknown; source_type?: unknown; msp_name?: unknown; msp_client?: unknown; external_requisition_id?: unknown }
          | Array<{ employment_type?: unknown; placement_type?: unknown; source_type?: unknown; msp_name?: unknown; msp_client?: unknown; external_requisition_id?: unknown }>
          | null;
      }>) {
        const wid = link.worker_id?.trim() ?? "";
        if (!wid) continue;
        const job = Array.isArray(link.job_requisitions) ? link.job_requisitions[0] : link.job_requisitions;
        if (!job) continue;
        const list = appsByWorker.get(wid) ?? [];
        list.push(job);
        appsByWorker.set(wid, list);
      }
      for (const [wid, jobs] of appsByWorker) {
        if (jobs.length > 0 && jobs.every((job) => isStaffingOnlyRecordForSmb(job))) {
          hiddenCandidateIds.add(wid);
        }
      }
    }

    const peopleById = new Map<string, AdminHeaderSearchItem>();
    for (const row of employmentRows) {
      const profileId = row.candidate_id?.trim() ?? "";
      if (!profileId || !candidateIdSet.has(profileId) || hiddenCandidateIds.has(profileId) || peopleById.has(profileId)) continue;
      const role = normalizeJobRoleLabel(row.job_role);
      const status = row.status?.trim();
      peopleById.set(profileId, {
        id: `person:${profileId}`,
        label: personName(row),
        description: [role, status].filter(Boolean).join(" · ") || "Candidate / worker",
        href: candidateProfileHref(profileId),
        kind: "person",
      });
    }
    for (const row of candidateRows) {
      if (hiddenCandidateIds.has(row.id) || peopleById.has(row.id)) continue;
      const role = normalizeJobRoleLabel(row.job_role);
      const status = row.status?.trim();
      peopleById.set(row.id, {
        id: `person:${row.id}`,
        label: personName(row),
        description: [role, status].filter(Boolean).join(" · ") || "Candidate / worker",
        href: candidateProfileHref(row.id),
        kind: "person",
      });
    }
    const people = Array.from(peopleById.values()).slice(0, 6);

    const visibleJobs = ((jobsRes.data ?? []) as unknown as JobRow[])
      .filter((row) => !smb || !isStaffingOnlyRecordForSmb(row))
      .slice(0, 5);

    const jobs: AdminHeaderSearchItem[] = visibleJobs.map((row) => {
      const title = jobTitle(row, smb);
      const status = row.status?.trim();
      const location = row.location?.trim();
      return {
        id: `job:${row.id}`,
        label: title,
        description: [status, location].filter(Boolean).join(" · ") || "Job requisition",
        href: `/admin_recruiter/jobs/${row.id}`,
        kind: "job" as const,
      };
    });

    const locations: AdminHeaderSearchItem[] = locationsRes.error
      ? []
      : ((locationsRes.data ?? []) as Array<{
          id: string;
          name: string | null;
          address: string | null;
        }>).map((row) => ({
          id: `location:${row.id}`,
          label: row.name?.trim() || (smb ? "Work site" : "Facility"),
          description: row.address?.trim() || (smb ? "Work site" : "Facility"),
          href: `/admin_recruiter/facilities`,
          kind: "location" as const,
        }));

    return NextResponse.json({ people, jobs, locations });
  } catch (err) {
    console.error("[admin/header-search GET]", err);
    return NextResponse.json(
      { error: formatApiError(err, "Failed to search.") },
      { status: 500 }
    );
  }
}
