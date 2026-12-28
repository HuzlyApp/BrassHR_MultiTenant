import { OFF_TYPES } from "@/lib/scheduling/v1-contract";
import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantScope } from "@/lib/auth/staff-tenant-scope";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { tenantTimeOffQuery, loadScheduledTimeOff } from "@/lib/scheduling/time-off-service";
import { isFacilityAllowedByScope, resolveScheduleManagerScope } from "@/lib/scheduling/schedule-manager-scope";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;


export type OffType = (typeof OFF_TYPES)[number];

export type OffRecord = {
  id: string;
  workerId: string;
  jobId?: string | null;
  clientName?: string | null;
  departmentName?: string | null;
  name: string;
  jobRole: string;
  facility: string;
  facilityId: string | null;
  offType: OffType;
  startDate: string;
  endDate: string;
  allDay?: boolean;
  startTime?: string | null;
  endTime?: string | null;
  notes?: string | null;
  days: number;
};

type WorkerEmbed = {
  first_name: string | null;
  last_name: string | null;
  job_role: string | null;
  department_id?: string | null;
};

type FacilityEmbed = {
  name: string | null;
};

type TimeOffRow = {
  id: string;
  worker_id: string;
  facility_id: string | null;
  off_type: string;
  start_date: string;
  end_date: string;
  all_day?: boolean | null;
  start_time?: string | null;
  end_time?: string | null;
  notes?: string | null;
  days: number | null;
  worker: WorkerEmbed | WorkerEmbed[] | null;
  facility: FacilityEmbed | FacilityEmbed[] | null;
};

function parseDateParam(value: string | null, label: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return { ok: false, error: `Missing ${label}` };
  if (!DATE_RE.test(trimmed)) return { ok: false, error: `Invalid ${label}` };
  return { ok: true, value: trimmed };
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function workerName(worker: WorkerEmbed | null): string {
  const name = `${worker?.first_name ?? ""} ${worker?.last_name ?? ""}`.trim();
  return name || "Worker";
}

function inclusiveDays(startDate: string, endDate: string, stored: number | null): number {
  if (typeof stored === "number" && Number.isFinite(stored) && stored > 0) return stored;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.round((end - start) / 86_400_000) + 1;
}

function isOffType(value: string): value is OffType {
  return (OFF_TYPES as readonly string[]).includes(value);
}

function emptyPayload(page: number, limit: number) {
  return {
    records: [] as OffRecord[],
    total: 0,
    page,
    limit,
    totalPages: 1,
    facilities: [] as Array<{ id: string; name: string }>,
    offTypes: OFF_TYPES,
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffApiSession();
    if (auth instanceof NextResponse) return auth;

    const searchParams = req.nextUrl.searchParams;
    const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
    const facilityFilter = searchParams.get("facility")?.trim() ?? "";
    const offTypeFilter = searchParams.get("offType")?.trim() ?? "";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get("limit") || "5", 10) || 5));

    const startCheck = parseDateParam(searchParams.get("start"), "start");
    if (!startCheck.ok) {
      return NextResponse.json({ error: startCheck.error }, { status: 400 });
    }
    const endCheck = parseDateParam(searchParams.get("end"), "end");
    if (!endCheck.ok) {
      return NextResponse.json({ error: endCheck.error }, { status: 400 });
    }
    if (startCheck.value > endCheck.value) {
      return NextResponse.json({ error: "Start date must be on or before end date." }, { status: 400 });
    }

    const scope = await resolveStaffTenantScope(auth.authUser);
    if (scope.mode !== "scoped") {
      return NextResponse.json(emptyPayload(page, limit));
    }

    const supabase = createServiceRoleClient();
    if (!supabase) {
      return NextResponse.json({ error: "Service unavailable. Please try again later." }, { status: 503 });
    }

    const managerScope = await resolveScheduleManagerScope(supabase, auth, scope.tenantId);
    if (facilityFilter && facilityFilter !== "all" && UUID_RE.test(facilityFilter) && !isFacilityAllowedByScope(managerScope, facilityFilter)) {
      return NextResponse.json({ error: "This location is outside your assigned scope." }, { status: 403 });
    }

    const runTimeOffQuery = (includePartial: boolean) => {
      let query = tenantTimeOffQuery(supabase, scope.tenantId, includePartial)
        .lte("start_date", endCheck.value)
        .gte("end_date", startCheck.value)
        .order("start_date", { ascending: true })
        .limit(1000);
      if (facilityFilter && facilityFilter !== "all" && UUID_RE.test(facilityFilter)) {
        query = query.eq("facility_id", facilityFilter);
      }
      if (offTypeFilter && offTypeFilter !== "all" && isOffType(offTypeFilter)) {
        query = query.eq("off_type", offTypeFilter);
      }
      return query;
    };

    const [timeOffInitial, { data: facilityData, error: facilityError }, scheduledTimeOff] =
      await Promise.all([
        runTimeOffQuery(true),
        supabase.from("facility").select("id, name, client_id, clients(company_name, tenant_id, archived_at)").eq("tenant_id", scope.tenantId).eq("clients.tenant_id", scope.tenantId).is("archived_at", null).order("name", { ascending: true }),
        loadScheduledTimeOff(supabase, scope.tenantId, startCheck.value, endCheck.value,
          UUID_RE.test(facilityFilter) ? facilityFilter : undefined,
          isOffType(offTypeFilter) ? offTypeFilter : undefined),
      ]);

    let timeOffData = timeOffInitial.data;
    let timeOffError = timeOffInitial.error;
    if (
      timeOffError &&
      /all_day|start_time|end_time|notes|does not exist|schema cache/i.test(String(timeOffError.message ?? ""))
    ) {
      const fallback = await runTimeOffQuery(false);
      timeOffData = fallback.data;
      timeOffError = fallback.error;
    }

    if (timeOffError) throw timeOffError;
    if (facilityError) throw facilityError;

    const facilityNameById = new Map<string, string>();
    const facilityClientNameById = new Map<string, string>();
    const facilities = (facilityData ?? []).filter(facility => {
      if (!isFacilityAllowedByScope(managerScope, String(facility.id))) return false;
      if (!facility.client_id) return true;
      const client = (Array.isArray(facility.clients) ? facility.clients[0] : facility.clients) as { company_name?: string | null; tenant_id?: string; archived_at?: string | null } | null;
      return client?.tenant_id === scope.tenantId && !client.archived_at;
    }).map((facility) => {
      const id = String(facility.id);
      const name = facility.name?.trim() || "Facility";
      const client = (Array.isArray(facility.clients) ? facility.clients[0] : facility.clients) as { company_name?: string | null } | null;
      facilityNameById.set(id, name);
      if (client?.company_name?.trim()) {
        facilityClientNameById.set(id, client.company_name.trim());
      }
      return { id, name };
    });

    const approvedRows = (timeOffData ?? []) as TimeOffRow[];
    const scheduledRows = scheduledTimeOff.filter((shift) => !approvedRows.some((leave) =>
      leave.worker_id === shift.worker_id && leave.off_type === shift.off_type &&
      leave.start_date <= shift.start_date && leave.end_date >= shift.end_date));
    const deptIdSet = new Set<string>();
    const workerDepartmentIdByWorkerId = new Map<string, string>();
    const records: OffRecord[] = ([...approvedRows, ...scheduledRows] as TimeOffRow[])
      .map((row): OffRecord => {
        const worker = one(row.worker);
        const facility = one(row.facility);
        const offType = isOffType(row.off_type) ? row.off_type : "Regular Off";
        const startDate = String(row.start_date).slice(0, 10);
        const endDate = String(row.end_date).slice(0, 10);
        const facilityIdStr = row.facility_id ? String(row.facility_id) : null;
        if (worker?.department_id) {
          deptIdSet.add(String(worker.department_id));
          workerDepartmentIdByWorkerId.set(String(row.worker_id), String(worker.department_id));
        }
        return {
          id: String(row.id),
          workerId: String(row.worker_id),
          jobId: null,
          clientName: facilityIdStr ? (facilityClientNameById.get(facilityIdStr) ?? null) : null,
          departmentName: null,
          name: workerName(worker),
          jobRole: worker?.job_role?.trim() || "—",
          facility: facility?.name?.trim() || "—",
          facilityId: facilityIdStr,
          offType,
          startDate,
          endDate,
          allDay: row.all_day !== false,
          startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
          endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
          notes: row.notes ?? null,
          days: inclusiveDays(startDate, endDate, row.days),
        };
      })
      .filter((record) => {
        if (managerScope.isScoped && record.facilityId && !isFacilityAllowedByScope(managerScope, record.facilityId)) {
          return false;
        }
        if (!q) return true;
        return record.name.toLowerCase().includes(q) || record.jobRole.toLowerCase().includes(q);
      });

    const total = records.length;
    const startIndex = (page - 1) * limit;
    const pageRecords = records.slice(startIndex, startIndex + limit);

    if (pageRecords.length > 0) {
      const workerIds = [...new Set(pageRecords.map((record) => record.workerId).filter(Boolean))];
      const [appsRes, empWorkersRes, facilityPeopleRes] = await Promise.all([
        supabase
          .from("job_applications")
          .select("worker_id, job_requisition_id, created_at, job_requisitions(msp_client)")
          .eq("tenant_id", scope.tenantId)
          .in("worker_id", workerIds)
          .order("created_at", { ascending: false }),
        supabase
          .from("workers")
          .select("candidate_id, department, location")
          .eq("tenant_id", scope.tenantId)
          .in("candidate_id", workerIds),
        supabase
          .from("facility_people")
          .select("applicant_id, facility_id")
          .eq("tenant_id", scope.tenantId)
          .in("applicant_id", workerIds),
      ]);

      const jobIdByWorker = new Map<string, string>();
      const mspClientByWorker = new Map<string, string>();
      for (const app of (appsRes.data ?? []) as Array<{
        worker_id?: string | null;
        job_requisition_id?: string | null;
        job_requisitions?: { msp_client?: string | null } | Array<{ msp_client?: string | null }> | null;
      }>) {
        if (app.worker_id && app.job_requisition_id && !jobIdByWorker.has(app.worker_id)) {
          jobIdByWorker.set(String(app.worker_id), String(app.job_requisition_id));
        }
        const jobReq = Array.isArray(app.job_requisitions) ? app.job_requisitions[0] : app.job_requisitions;
        if (app.worker_id && jobReq?.msp_client?.trim() && !mspClientByWorker.has(app.worker_id)) {
          mspClientByWorker.set(String(app.worker_id), jobReq.msp_client.trim());
        }
      }

      const empByCandidate = new Map<string, { department?: string | null; location?: string | null }>();
      for (const w of (empWorkersRes.data ?? []) as Array<{
        candidate_id?: string | null;
        department?: string | null;
        location?: string | null;
      }>) {
        if (w.candidate_id && !empByCandidate.has(w.candidate_id)) {
          empByCandidate.set(String(w.candidate_id), w);
        }
      }

      const departmentNameById = new Map<string, string>();
      if (deptIdSet.size > 0) {
        const { data: deptRows } = await supabase
          .from("departments")
          .select("id, name")
          .eq("tenant_id", scope.tenantId)
          .in("id", [...deptIdSet]);
        for (const d of (deptRows ?? []) as Array<{ id: string; name?: string | null }>) {
          if (d.name?.trim()) departmentNameById.set(String(d.id), d.name.trim());
        }
      }

      const facilityByCandidate = new Map<string, string>();
      for (const fp of (facilityPeopleRes.data ?? []) as Array<{ applicant_id?: string | null; facility_id?: string | null }>) {
        if (fp.applicant_id && fp.facility_id && !facilityByCandidate.has(fp.applicant_id)) {
          facilityByCandidate.set(String(fp.applicant_id), String(fp.facility_id));
        }
      }

      for (const record of pageRecords) {
        record.jobId = jobIdByWorker.get(record.workerId) ?? null;
        const emp = empByCandidate.get(record.workerId);
        const wDeptId = workerDepartmentIdByWorkerId.get(record.workerId);
        const empDept =
          emp?.department?.trim() ||
          (wDeptId ? departmentNameById.get(wDeptId) : undefined) ||
          null;
        record.departmentName = empDept;

        if (!record.facilityId) {
          const fallbackFacId = facilityByCandidate.get(record.workerId);
          if (fallbackFacId && facilityNameById.has(fallbackFacId)) {
            record.facilityId = fallbackFacId;
            record.facility = facilityNameById.get(fallbackFacId) ?? record.facility;
            record.clientName = record.clientName ?? facilityClientNameById.get(fallbackFacId) ?? null;
          } else if (record.facility === "—" && emp?.location?.trim()) {
            record.facility = emp.location.trim();
          }
        }
        if (!record.clientName) {
          record.clientName = mspClientByWorker.get(record.workerId) ?? null;
        }
      }
    }

    return NextResponse.json({
      records: pageRecords,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      facilities,
      offTypes: OFF_TYPES,
    });
  } catch (err) {
    console.error("[who-is-off GET]", err);
    return NextResponse.json({ error: "Failed to load time-off records." }, { status: 500 });
  }
}
