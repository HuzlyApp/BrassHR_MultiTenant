import type { SupabaseClient } from "@supabase/supabase-js";
import { formatShiftRange } from "@/lib/scheduling/employee-schedule";
import { loadTenantFeatures } from "@/lib/tenant/edition-features";

export type WorkerScheduleEventKind = "work" | "pto" | "holiday" | "travel" | "vacation";

export type WorkerShiftSwapDropInfo = {
  id: string;
  kind: "swap" | "drop";
  status: "pending" | "approved" | "rejected";
  reason: string;
  targetWorkerName?: string | null;
};

export type WorkerScheduleTimeOffItem = {
  id: string;
  offType: string;
  startDate: string;
  endDate: string;
  allDay: boolean;
  startTime: string | null;
  endTime: string | null;
  notes: string | null;
  status: "approved" | "pending" | "rejected";
};

export type WorkerScheduleEvent = {
  id: string;
  workDate: string;
  startTime: string;
  endTime: string;
  timeRange: string;
  title: string;
  label: string;
  facility: string | null;
  facilityId?: string | null;
  department?: string | null;
  clientName?: string | null;
  notes?: string | null;
  tasks?: string[];
  color?: string | null;
  ratePerHour?: number | null;
  kind: WorkerScheduleEventKind;
  /** Stable 0–3 index for work-shift color variants in the Figma legend. */
  colorIndex: number;
  status?: string | null;
  confirmationRequestedAt?: string | null;
  clientApprovalStatus?: string | null;
  calloutReason?: string | null;
  swapDropRequest?: WorkerShiftSwapDropInfo | null;
};

export type WorkerMonthSchedulePayload = {
  events: WorkerScheduleEvent[];
  nextShift: {
    workDate: string;
    timeRange: string;
    title: string;
    label: string;
  } | null;
  edition?: "smb" | "staffing";
  timeOff?: WorkerScheduleTimeOffItem[];
  meta: {
    start: string;
    end: string;
    employmentWorkerId: string | null;
  };
};

type ShiftRow = {
  id: string;
  worker_id: string | null;
  facility_id: string | null;
  department_id?: string | null;
  work_date: string;
  start_time: string;
  end_time: string;
  title: string;
  rate_per_hour?: number | string | null;
  notes: string | null;
  tasks?: string[] | null;
  color?: string | null;
  status?: string | null;
  confirmation_requested_at?: string | null;
  client_approval_status?: string | null;
  callout_by?: string | null;
  callout_reason?: string | null;
};

type NamedRow = {
  id: string;
  name: string | null;
  client_id?: string | null;
};

function normalizeTime(value: string): string {
  const trimmed = value.trim();
  if (/^\d{2}:\d{2}:\d{2}/.test(trimmed)) return trimmed.slice(0, 8);
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  return trimmed;
}

function classifyEvent(title: string, notes: string | null): {
  kind: WorkerScheduleEventKind;
  label: string;
} {
  const trimmed = title.trim();
  const haystack = `${trimmed} ${notes ?? ""}`.toLowerCase();
  if (/\btravel\b/.test(haystack)) {
    return { kind: "travel", label: trimmed || "Travel" };
  }
  if (/\bvacation\b/.test(haystack)) {
    return { kind: "vacation", label: trimmed || "Vacation" };
  }
  if (/\b(holiday|thanksgiving|christmas|new year|memorial day|labor day|independence day)\b/.test(haystack)) {
    return { kind: "holiday", label: trimmed || "Holiday" };
  }
  if (/\b(absent|absence|no.?show)\b/.test(haystack)) {
    return { kind: "pto", label: trimmed || "Absent" };
  }
  if (/\blate\b/.test(haystack)) {
    return { kind: "pto", label: trimmed || "Late" };
  }
  if (/\b(pto|paid time off|time off|sick|leave)\b/.test(haystack)) {
    return { kind: "pto", label: trimmed || "PTO" };
  }
  return { kind: "work", label: "Working hours" };
}

function colorIndexFor(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % 4;
}

function compareEvents(a: WorkerScheduleEvent, b: WorkerScheduleEvent): number {
  if (a.workDate !== b.workDate) return a.workDate.localeCompare(b.workDate);
  return a.startTime.localeCompare(b.startTime);
}

export async function loadWorkerMonthSchedule(
  supabase: SupabaseClient,
  tenantId: string,
  applicantWorkerId: string,
  startDate: string,
  endDate: string
): Promise<WorkerMonthSchedulePayload> {
  const { data: employmentWorker, error: employmentError } = await supabase
    .from("workers")
    .select("id, tenant_id")
    .eq("tenant_id", tenantId)
    .eq("candidate_id", applicantWorkerId)
    .maybeSingle();

  if (employmentError) throw employmentError;

  const employmentRow = employmentWorker as { id?: unknown; tenant_id?: unknown } | null;
  const employmentWorkerId =
    employmentRow &&
    typeof employmentRow.id === "string" &&
    (employmentRow.tenant_id == null || employmentRow.tenant_id === tenantId)
      ? employmentRow.id
      : null;

  if (!employmentWorkerId) {
    return {
      events: [],
      nextShift: null,
      meta: { start: startDate, end: endDate, employmentWorkerId: null },
    };
  }

  let edition: "smb" | "staffing" = "smb";
  try {
    const feat = await loadTenantFeatures(supabase, tenantId);
    edition = feat.edition;
  } catch {
    edition = "smb";
  }

  const richShiftQuery = (columns: string) =>
    supabase
      .from("employee_schedule_shifts")
      .select(columns)
      .eq("tenant_id", tenantId)
      .or(`and(worker_id.eq.${employmentWorkerId},is_published.eq.true),callout_by.eq.${employmentWorkerId}`)
      .is("cancelled_at", null)
      .gte("work_date", startDate)
      .lte("work_date", endDate)
      .order("work_date", { ascending: true })
      .order("start_time", { ascending: true });

  const baseShiftQuery = (columns: string) =>
    supabase
      .from("employee_schedule_shifts")
      .select(columns)
      .eq("tenant_id", tenantId)
      .eq("worker_id", employmentWorkerId)
      .eq("is_published", true)
      .is("cancelled_at", null)
      .gte("work_date", startDate)
      .lte("work_date", endDate)
      .order("work_date", { ascending: true })
      .order("start_time", { ascending: true });

  let shiftResult = await richShiftQuery(
    "id, worker_id, facility_id, department_id, work_date, start_time, end_time, title, rate_per_hour, notes, tasks, color, status, confirmation_requested_at, client_approval_status, callout_by, callout_reason",
  );
  if (shiftResult.error && /column|callout_by|tasks|color|department_id|client_approval_status|rate_per_hour|status|confirmation_requested_at/i.test(shiftResult.error.message)) {
    shiftResult = await baseShiftQuery(
      "id, worker_id, facility_id, work_date, start_time, end_time, title, notes, status, confirmation_requested_at",
    );
  }
  if (shiftResult.error && /status|confirmation_requested_at/i.test(shiftResult.error.message)) {
    shiftResult = await baseShiftQuery("id, worker_id, facility_id, work_date, start_time, end_time, title, notes");
  }
  if (shiftResult.error) throw shiftResult.error;

  const shifts = (shiftResult.data ?? []) as unknown as ShiftRow[];
  const facilityIds = [...new Set(shifts.map((row) => row.facility_id).filter(Boolean))] as string[];
  const departmentIds = [...new Set(shifts.map((row) => row.department_id).filter(Boolean))] as string[];
  const shiftIds = shifts.map((row) => row.id);

  const { data: facilityData, error: facilityError } = facilityIds.length
    ? await supabase.from("facility").select("id, name, client_id").eq("tenant_id", tenantId).in("id", facilityIds)
    : { data: [] as NamedRow[], error: null };

  if (facilityError) throw facilityError;

  const facilityById = new Map<string, string>();
  const facilityClientById = new Map<string, string | null>();
  const clientIds = new Set<string>();
  for (const facility of (facilityData ?? []) as NamedRow[]) {
    facilityById.set(facility.id, facility.name?.trim() || "Facility");
    const cid = facility.client_id ?? null;
    facilityClientById.set(facility.id, cid);
    if (cid) clientIds.add(cid);
  }

  const departmentById = new Map<string, string>();
  const clientById = new Map<string, string>();
  try {
    const [deptRes, clientRes] = await Promise.all([
      departmentIds.length
        ? supabase.from("departments").select("id, name").eq("tenant_id", tenantId).in("id", departmentIds)
        : Promise.resolve({ data: [] as NamedRow[], error: null }),
      clientIds.size
        ? supabase.from("clients").select("id, name").eq("tenant_id", tenantId).in("id", [...clientIds])
        : Promise.resolve({ data: [] as NamedRow[], error: null }),
    ]);
    for (const dept of (deptRes.data ?? []) as NamedRow[]) {
      if (dept.name?.trim()) departmentById.set(dept.id, dept.name.trim());
    }
    for (const client of (clientRes.data ?? []) as NamedRow[]) {
      if (client.name?.trim()) clientById.set(client.id, client.name.trim());
    }
  } catch {
    // Optional metadata lookups fail soft.
  }

  const swapDropByShiftId = new Map<string, WorkerShiftSwapDropInfo>();
  if (shiftIds.length > 0) {
    try {
      const [swapRes, dropRes] = await Promise.all([
        supabase
          .from("schedule_swap_requests")
          .select("id, requester_shift_id, target_shift_id, target_worker_id, requester_worker_id, status, reason")
          .eq("tenant_id", tenantId)
          .or(`requester_worker_id.eq.${employmentWorkerId},target_worker_id.eq.${employmentWorkerId}`)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("schedule_drop_requests")
          .select("id, shift_id, status, reason")
          .eq("tenant_id", tenantId)
          .eq("worker_id", employmentWorkerId)
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      const coworkerIds = new Set<string>();
      for (const s of (swapRes.data ?? []) as Array<{ requester_worker_id: string; target_worker_id: string }>) {
        if (s.requester_worker_id !== employmentWorkerId) coworkerIds.add(s.requester_worker_id);
        if (s.target_worker_id !== employmentWorkerId) coworkerIds.add(s.target_worker_id);
      }
      const coworkerNameById = new Map<string, string>();
      if (coworkerIds.size > 0) {
        const wRes = await supabase
          .from("workers")
          .select("id, first_name, last_name")
          .eq("tenant_id", tenantId)
          .in("id", [...coworkerIds]);
        for (const w of (wRes.data ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null }>) {
          const full = `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim();
          if (full) coworkerNameById.set(w.id, full);
        }
      }
      for (const row of (swapRes.data ?? []) as Array<{
        id: string;
        requester_shift_id: string;
        target_shift_id: string;
        requester_worker_id: string;
        target_worker_id: string;
        status: "pending" | "approved" | "rejected";
        reason: string;
      }>) {
        const ownShiftId =
          row.requester_worker_id === employmentWorkerId ? row.requester_shift_id : row.target_shift_id;
        const otherWorkerId =
          row.requester_worker_id === employmentWorkerId ? row.target_worker_id : row.requester_worker_id;
        if (!swapDropByShiftId.has(ownShiftId)) {
          swapDropByShiftId.set(ownShiftId, {
            id: row.id,
            kind: "swap",
            status: row.status,
            reason: row.reason,
            targetWorkerName: coworkerNameById.get(otherWorkerId) ?? null,
          });
        }
      }
      for (const row of (dropRes.data ?? []) as Array<{
        id: string;
        shift_id: string;
        status: "pending" | "approved" | "rejected";
        reason: string;
      }>) {
        if (!swapDropByShiftId.has(row.shift_id) || row.status === "pending") {
          swapDropByShiftId.set(row.shift_id, {
            id: row.id,
            kind: "drop",
            status: row.status,
            reason: row.reason,
            targetWorkerName: null,
          });
        }
      }
    } catch {
      // Optional swap/drop metadata fails soft.
    }
  }

  const timeOff: WorkerScheduleTimeOffItem[] = [];
  try {
    const [approvedToRes, reqToRes] = await Promise.all([
      supabase
        .from("worker_time_off")
        .select("id, off_type, start_date, end_date, all_day, start_time, end_time, notes")
        .eq("tenant_id", tenantId)
        .eq("worker_id", applicantWorkerId)
        .lte("start_date", endDate)
        .gte("end_date", startDate)
        .order("start_date", { ascending: true }),
      supabase
        .from("worker_requests")
        .select("id, off_type, start_date, end_date, reason, notes, status")
        .eq("tenant_id", tenantId)
        .eq("worker_id", applicantWorkerId)
        .eq("request_type", "time_off")
        .eq("status", "pending")
        .lte("start_date", endDate)
        .gte("end_date", startDate)
        .order("start_date", { ascending: true }),
    ]);
    for (const row of (approvedToRes.data ?? []) as Array<{
      id: string;
      off_type: string;
      start_date: string;
      end_date: string;
      all_day?: boolean | null;
      start_time?: string | null;
      end_time?: string | null;
      notes?: string | null;
    }>) {
      timeOff.push({
        id: row.id,
        offType: row.off_type,
        startDate: String(row.start_date).slice(0, 10),
        endDate: String(row.end_date).slice(0, 10),
        allDay: row.all_day ?? true,
        startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
        endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
        notes: row.notes ?? null,
        status: "approved",
      });
    }
    for (const row of (reqToRes.data ?? []) as Array<{
      id: string;
      off_type?: string | null;
      start_date: string;
      end_date: string;
      reason?: string | null;
      notes?: string | null;
    }>) {
      timeOff.push({
        id: row.id,
        offType: row.off_type ?? "Time off",
        startDate: String(row.start_date).slice(0, 10),
        endDate: String(row.end_date).slice(0, 10),
        allDay: true,
        startTime: null,
        endTime: null,
        notes: row.notes || row.reason || null,
        status: "pending",
      });
    }
  } catch {
    // Optional time-off lookups fail soft.
  }

  const events: WorkerScheduleEvent[] = shifts.map((row) => {
    const startTime = normalizeTime(row.start_time);
    const endTime = normalizeTime(row.end_time);
    const title = row.title?.trim() || "Work Shift";
    const { kind, label } = classifyEvent(title, row.notes);
    const facility = row.facility_id ? facilityById.get(row.facility_id) ?? null : null;
    const clientId = row.facility_id ? facilityClientById.get(row.facility_id) ?? null : null;
    return {
      id: row.id,
      workDate: row.work_date,
      startTime,
      endTime,
      timeRange: formatShiftRange(startTime, endTime),
      title,
      label,
      facility,
      facilityId: row.facility_id ?? null,
      department: row.department_id ? departmentById.get(row.department_id) ?? null : null,
      clientName: clientId ? clientById.get(clientId) ?? null : null,
      notes: row.notes ?? null,
      tasks: Array.isArray(row.tasks) ? row.tasks : [],
      color: row.color ?? null,
      ratePerHour: row.rate_per_hour == null ? null : Number(row.rate_per_hour),
      kind,
      colorIndex: colorIndexFor(`${facility ?? ""}:${title}`),
      status: row.status ?? null,
      confirmationRequestedAt: row.confirmation_requested_at ?? null,
      clientApprovalStatus: row.client_approval_status ?? null,
      calloutReason: row.callout_reason ?? null,
      swapDropRequest: swapDropByShiftId.get(row.id) ?? null,
    };
  });

  events.sort(compareEvents);

  const today = new Date();
  const todayParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(today);
  const y = todayParts.find((p) => p.type === "year")?.value ?? "0000";
  const m = todayParts.find((p) => p.type === "month")?.value ?? "01";
  const d = todayParts.find((p) => p.type === "day")?.value ?? "01";
  const hh = todayParts.find((p) => p.type === "hour")?.value ?? "00";
  const mm = todayParts.find((p) => p.type === "minute")?.value ?? "00";
  const todayDate = `${y}-${m}-${d}`;
  const nowTime = `${hh}:${mm}:00`;

  const upcoming =
    events.find((event) => {
      if (event.status === "callout") return false;
      if (event.workDate > todayDate) return true;
      if (event.workDate < todayDate) return false;
      return event.endTime >= nowTime;
    }) ?? null;

  return {
    events,
    nextShift: upcoming
      ? {
          workDate: upcoming.workDate,
          timeRange: upcoming.timeRange,
          title: upcoming.title,
          label: upcoming.label,
        }
      : null,
    edition,
    timeOff,
    meta: {
      start: startDate,
      end: endDate,
      employmentWorkerId,
    },
  };
}
