import type { SupabaseClient } from "@supabase/supabase-js";
import { queryInChunks } from "@/lib/supabase/chunked-in-query";
import {
  addDaysToIsoDate,
  EmployeeScheduleConflictError,
  type ScheduleAvailabilityDay,
  type ScheduleUnavailableDate,
  type ScheduleWorkerAvailability,
} from "./employee-schedule";
import { createEmployeeScheduleShift, loadWeekAvailability } from "./employee-schedule-service";
import { availabilityFitForShift, defaultAvailabilityDays } from "./schedule-availability";

export type AvailabilityDateInput = string | { date?: string; unavailable_date?: string; note?: string | null };

function normalizeUnavailableDates(input: AvailabilityDateInput[] | undefined): ScheduleUnavailableDate[] | undefined {
  if (!input) return undefined;
  const seen = new Set<string>();
  const rows: ScheduleUnavailableDate[] = [];
  for (const item of input) {
    const date = (typeof item === "string" ? item : item.date || item.unavailable_date || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || seen.has(date)) continue;
    seen.add(date);
    const note = typeof item === "string" ? null : item.note?.trim() ? item.note.trim().slice(0, 200) : null;
    rows.push({ date, note });
  }
  return rows;
}

export { listUnpublishedChanges, publishScheduleChanges } from "./schedule-publish";

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function saveWorkerAvailability(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    workerId: string;
    maxHoursPerWeek: number;
    days: ScheduleAvailabilityDay[];
    unavailableDates?: AvailabilityDateInput[];
  }
) {
  const maxHours = Math.min(60, Math.max(8, Number(input.maxHoursPerWeek) || 40));
  const { data: worker, error: workerError } = await supabase
    .from("workers")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("id", input.workerId)
    .maybeSingle();
  if (workerError) throw workerError;
  if (!worker) throw new Error("Employee not found.");

  const { error: hoursError } = await supabase
    .from("workers")
    .update({ max_hours_per_week: maxHours })
    .eq("tenant_id", tenantId)
    .eq("id", input.workerId);
  if (hoursError) throw hoursError;

  const days = (input.days.length ? input.days : defaultAvailabilityDays()).map((day) => ({
    tenant_id: tenantId,
    worker_id: input.workerId,
    weekday: day.weekday,
    morning: Boolean(day.morning),
    afternoon: Boolean(day.afternoon),
    evening: Boolean(day.evening),
    overnight: Boolean(day.overnight),
  }));
  const { error: availError } = await supabase
    .from("worker_weekly_availability")
    .upsert(days, { onConflict: "tenant_id,worker_id,weekday" });
  if (availError) throw availError;

  const unavailable = normalizeUnavailableDates(input.unavailableDates);
  if (unavailable) {
    const { error: deleteError } = await supabase
      .from("worker_unavailable_dates")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("worker_id", input.workerId);
    if (deleteError) throw deleteError;
    const rows = unavailable.map((item) => ({
      tenant_id: tenantId,
      worker_id: input.workerId,
      unavailable_date: item.date,
      note: item.note,
    }));
    if (rows.length) {
      const { error: insertError } = await supabase.from("worker_unavailable_dates").insert(rows);
      if (insertError) {
        const withoutNote = rows.map(({ note: _note, ...row }) => {
          void _note;
          return row;
        });
        const retry = await supabase.from("worker_unavailable_dates").insert(withoutNote);
        if (retry.error) throw insertError;
      }
    }
  }

  return loadWorkerAvailability(supabase, tenantId, input.workerId);
}

export async function loadWorkerAvailability(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string,
): Promise<
  ScheduleWorkerAvailability & {
    approvedTimeOff: Array<{
      id: string;
      offType: string;
      startDate: string;
      endDate: string;
      allDay: boolean;
      startTime: string | null;
      endTime: string | null;
    }>;
  }
> {
  const [availability] = await loadWeekAvailability(supabase, tenantId, [workerId], "1900-01-01", "2999-12-31");
  const { data: workerRow } = await supabase
    .from("workers")
    .select("candidate_id")
    .eq("tenant_id", tenantId)
    .eq("id", workerId)
    .maybeSingle();
  const offWorkerIds = [...new Set([workerId, workerRow?.candidate_id].filter((v): v is string => Boolean(v)))];

  type WorkerTimeOffRow = {
    id: string;
    off_type?: string | null;
    start_date: string;
    end_date: string;
    all_day?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
  };
  const primaryRes = await supabase
    .from("worker_time_off")
    .select("id, off_type, start_date, end_date, all_day, start_time, end_time")
    .eq("tenant_id", tenantId)
    .in("worker_id", offWorkerIds)
    .order("start_date", { ascending: true })
    .limit(50);
  let timeOff = primaryRes.data as WorkerTimeOffRow[] | null;
  let timeOffError = primaryRes.error;
  if (timeOffError && /all_day|start_time|end_time|does not exist|schema cache/i.test(timeOffError.message)) {
    const fallbackRes = await supabase
      .from("worker_time_off")
      .select("id, off_type, start_date, end_date")
      .eq("tenant_id", tenantId)
      .in("worker_id", offWorkerIds)
      .order("start_date", { ascending: true })
      .limit(50);
    timeOff = fallbackRes.data as WorkerTimeOffRow[] | null;
    timeOffError = fallbackRes.error;
  }
  if (timeOffError && !/does not exist|schema cache|could not find/i.test(timeOffError.message)) {
    throw timeOffError;
  }
  return {
    workerId,
    maxHoursPerWeek: availability?.maxHoursPerWeek ?? 40,
    days: availability?.days ?? defaultAvailabilityDays(),
    unavailableDates: availability?.unavailableDates ?? [],
    unavailableDateNotes: availability?.unavailableDateNotes ?? [],
    approvedTimeOff: ((timeOff ?? []) as Array<{
      id: string;
      off_type?: string | null;
      start_date: string;
      end_date: string;
      all_day?: boolean | null;
      start_time?: string | null;
      end_time?: string | null;
    }>).map((row) => ({
      id: row.id,
      offType: row.off_type?.trim() || "Time off",
      startDate: String(row.start_date).slice(0, 10),
      endDate: String(row.end_date).slice(0, 10),
      allDay: row.all_day !== false,
      startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
      endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
    })),
  };
}

export async function assertAvailabilityAssignment(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    workerId: string | null | undefined;
    workDate: string;
    startTime: string;
    endTime: string;
    availabilityOverride?: boolean;
    actorUserId?: string | null;
    shiftId?: string | null;
  },
) {
  const workerId = input.workerId?.trim();
  if (!workerId) return;
  const [availability] = await loadWeekAvailability(
    supabase,
    tenantId,
    [workerId],
    input.workDate.slice(0, 10),
    input.workDate.slice(0, 10),
  );
  const fit = availabilityFitForShift(availability, input);
  if (fit.fit === "available") return;
  const { data: worker } = await supabase
    .from("workers")
    .select("first_name")
    .eq("tenant_id", tenantId)
    .eq("id", workerId)
    .maybeSingle();
  const firstName = String((worker as { first_name?: string | null } | null)?.first_name ?? "").trim() || "This worker";
  if (!input.availabilityOverride) {
    throw new EmployeeScheduleConflictError(
      `${firstName} is unavailable at this time (set by worker)`,
      "AVAILABILITY_WARNING",
    );
  }
  try {
    await supabase.from("analytics_audit_logs").insert({
      tenant_id: tenantId,
      actor_user_id: input.actorUserId ?? null,
      action: "availability.override",
      resource_type: "employee_schedule_shift",
      resource_id: input.shiftId ?? workerId,
      metadata: {
        workerId,
        workDate: input.workDate.slice(0, 10),
        startTime: input.startTime,
        endTime: input.endTime,
        reason: fit.reason,
      },
    });
  } catch {
    // Audit must not block a confirmed assignment override.
  }
}

export async function keepAvailabilityAssignment(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string,
  actorUserId?: string | null,
) {
  const { data: shift, error } = await supabase
    .from("employee_schedule_shifts")
    .select("id, worker_id, work_date, start_time, end_time")
    .eq("tenant_id", tenantId)
    .eq("id", shiftId)
    .maybeSingle();
  if (error) throw error;
  if (!shift?.worker_id) throw new Error("Shift not found.");
  const { error: auditError } = await supabase.from("analytics_audit_logs").insert({
    tenant_id: tenantId,
    actor_user_id: actorUserId ?? null,
    action: "availability.keep_assigned",
    resource_type: "employee_schedule_shift",
    resource_id: shift.id,
    metadata: {
      workerId: shift.worker_id,
      workDate: String(shift.work_date).slice(0, 10),
      startTime: String(shift.start_time).slice(0, 5),
      endTime: String(shift.end_time).slice(0, 5),
    },
  });
  if (auditError) throw auditError;
  return { ok: true, shiftId: shift.id };
}

export async function loadAvailabilityKeeps(
  supabase: SupabaseClient,
  tenantId: string,
  shiftIds: string[],
): Promise<Array<{ shiftId: string; workerId: string; workDate: string; startTime: string; endTime: string }>> {
  if (!shiftIds.length) return [];
  type AuditRow = { resource_id?: string | null; metadata?: Record<string, unknown> | null };
  const { data, error } = await queryInChunks<AuditRow>(shiftIds, (chunk) =>
    supabase
      .from("analytics_audit_logs")
      .select("resource_id, metadata")
      .eq("tenant_id", tenantId)
      .eq("action", "availability.keep_assigned")
      .in("resource_id", chunk)
      .limit(500)
  );
  if (error) return [];
  return (data ?? [])
    .map((row) => ({
      shiftId: String(row.resource_id ?? ""),
      workerId: String(row.metadata?.workerId ?? ""),
      workDate: String(row.metadata?.workDate ?? "").slice(0, 10),
      startTime: String(row.metadata?.startTime ?? "").slice(0, 5),
      endTime: String(row.metadata?.endTime ?? "").slice(0, 5),
    }))
    .filter((row) => row.shiftId);
}

export async function saveFacilityWeeklyBudget(
  supabase: SupabaseClient,
  tenantId: string,
  input: { facilityId: string; weekStart: string; amount: number; timezone?: string | null }
) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Budget amount must be zero or greater.");
  const { data: facility, error: facilityError } = await supabase
    .from("facility")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("id", input.facilityId)
    .maybeSingle();
  if (facilityError) throw facilityError;
  if (!facility) throw new Error("Location not found.");

  const facilityPatch: Record<string, unknown> = { weekly_budget_amount: amount };
  if (input.timezone?.trim()) facilityPatch.timezone = input.timezone.trim().slice(0, 64);
  const { error: cacheError } = await supabase
    .from("facility")
    .update(facilityPatch)
    .eq("tenant_id", tenantId)
    .eq("id", input.facilityId);
  if (cacheError) throw cacheError;

  const { error } = await supabase.from("facility_weekly_budgets").upsert(
    {
      tenant_id: tenantId,
      facility_id: input.facilityId,
      week_start: input.weekStart,
      amount,
      source: "manual",
    },
    { onConflict: "tenant_id,facility_id,week_start" }
  );
  if (error) throw error;
  return { facilityId: input.facilityId, weekStart: input.weekStart, amount };
}

export async function listScheduleTemplates(supabase: SupabaseClient, tenantId: string) {
  const { data, error } = await supabase
    .from("schedule_templates")
    .select("id, name, description, scope_weeks, keep_workers, facility_ids, department_id, last_used_at, created_at")
    .eq("tenant_id", tenantId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const templates = data ?? [];
  if (!templates.length) return [];
  const ids = templates.map((row) => row.id);
  const { data: shifts, error: shiftError } = await supabase
    .from("schedule_template_shifts")
    .select("template_id")
    .eq("tenant_id", tenantId)
    .in("template_id", ids);
  if (shiftError) throw shiftError;
  const counts = new Map<string, number>();
  for (const row of shifts ?? []) {
    counts.set(row.template_id, (counts.get(row.template_id) ?? 0) + 1);
  }
  return templates.map((row) => ({ ...row, shiftCount: counts.get(row.id) ?? 0 }));
}

export async function saveScheduleTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  input: {
    name: string;
    description?: string | null;
    start: string;
    end: string;
    keepWorkers?: boolean;
    facilityIds?: string[];
    departmentId?: string | null;
  }
) {
  const name = cleanText(input.name, 120);
  if (!name) throw new Error("Template name is required.");
  const start = input.start.slice(0, 10);
  const end = input.end.slice(0, 10);
  let query = supabase
    .from("employee_schedule_shifts")
    .select("facility_id, department_id, worker_id, work_date, start_time, end_time, title, unpaid_break_minutes, tags")
    .eq("tenant_id", tenantId)
    .gte("work_date", start)
    .lte("work_date", end);
  if (input.facilityIds?.length) query = query.in("facility_id", input.facilityIds);
  if (input.departmentId) query = query.eq("department_id", input.departmentId);
  const { data: shifts, error: shiftError } = await query;
  if (shiftError) throw shiftError;
  if (!shifts?.length) throw new Error("No shifts in this range to save.");

  const scopeWeeks = Math.min(2, Math.max(1, Math.ceil((Date.parse(end) - Date.parse(start)) / 86400000 / 7) || 1));
  const { data: template, error } = await supabase
    .from("schedule_templates")
    .insert({
      tenant_id: tenantId,
      name,
      description: cleanText(input.description, 400) || null,
      scope_weeks: scopeWeeks,
      keep_workers: Boolean(input.keepWorkers),
      facility_ids: input.facilityIds ?? [],
      department_id: input.departmentId ?? null,
      created_by: actorId,
    })
    .select("id, name")
    .single();
  if (error) throw error;

  const startMs = Date.parse(`${start}T00:00:00Z`);
  const rows = shifts.map((shift) => ({
    tenant_id: tenantId,
    template_id: template.id,
    day_offset: Math.max(0, Math.min(13, Math.round((Date.parse(`${String(shift.work_date).slice(0, 10)}T00:00:00Z`) - startMs) / 86400000))),
    facility_id: shift.facility_id,
    department_id: shift.department_id,
    title: shift.title,
    start_time: shift.start_time,
    end_time: shift.end_time,
    unpaid_break_minutes: shift.unpaid_break_minutes ?? 0,
    tags: shift.tags ?? [],
    worker_id: input.keepWorkers ? shift.worker_id : null,
  }));
  const { error: insertError } = await supabase.from("schedule_template_shifts").insert(rows);
  if (insertError) throw insertError;
  return { id: template.id, name: template.name, shiftCount: rows.length };
}

export async function applyScheduleTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  input: { templateId: string; start: string; keepWorkers?: boolean }
) {
  const { data: template, error } = await supabase
    .from("schedule_templates")
    .select("id, name, keep_workers")
    .eq("tenant_id", tenantId)
    .eq("id", input.templateId)
    .maybeSingle();
  if (error) throw error;
  if (!template) throw new Error("Template not found.");

  const { data: rows, error: rowError } = await supabase
    .from("schedule_template_shifts")
    .select("day_offset, facility_id, department_id, title, start_time, end_time, unpaid_break_minutes, tags, worker_id")
    .eq("tenant_id", tenantId)
    .eq("template_id", input.templateId)
    .order("day_offset", { ascending: true });
  if (rowError) throw rowError;

  const keepWorkers = input.keepWorkers ?? template.keep_workers;
  const keptWorkerIds = keepWorkers
    ? [...new Set((rows ?? []).map((row) => row.worker_id).filter((id): id is string => Boolean(id)))]
    : [];
  const availability = keptWorkerIds.length
    ? await loadWeekAvailability(supabase, tenantId, keptWorkerIds, input.start, addDaysToIsoDate(input.start, 13))
    : [];
  const availabilityByWorker = new Map(availability.map((item) => [item.workerId, item]));
  let created = 0;
  for (const row of rows ?? []) {
    const workDate = addDaysToIsoDate(input.start, row.day_offset);
    const startTime = String(row.start_time).slice(0, 5);
    const endTime = String(row.end_time).slice(0, 5);
    const keptWorker =
      keepWorkers &&
      row.worker_id &&
      availabilityFitForShift(availabilityByWorker.get(row.worker_id), { workDate, startTime, endTime }).fit === "available"
        ? row.worker_id
        : null;
    await createEmployeeScheduleShift(supabase, tenantId, {
      title: row.title,
      facilityId: row.facility_id,
      departmentId: row.department_id,
      workerId: keptWorker,
      workDate,
      startTime,
      endTime,
      unpaidBreakMinutes: row.unpaid_break_minutes ?? 0,
      tags: row.tags ?? [],
      availabilityOverride: true,
    });
    created += 1;
  }

  await supabase
    .from("schedule_templates")
    .update({ last_used_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("id", input.templateId);

  return { created, templateName: template.name };
}

export async function deleteScheduleTemplate(supabase: SupabaseClient, tenantId: string, templateId: string) {
  const { data, error } = await supabase
    .from("schedule_templates")
    .delete()
    .eq("tenant_id", tenantId)
    .eq("id", templateId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  return Boolean(data?.id);
}

export async function listSwapDropRequests(supabase: SupabaseClient, tenantId: string) {
  const [{ data: swaps, error: swapError }, { data: drops, error: dropError }] = await Promise.all([
    supabase
      .from("schedule_swap_requests")
      .select("id, requester_worker_id, target_worker_id, requester_shift_id, target_shift_id, reason, status, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("schedule_drop_requests")
      .select("id, worker_id, shift_id, reason, status, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (swapError) throw swapError;
  if (dropError) throw dropError;
  return { swaps: swaps ?? [], drops: drops ?? [] };
}

export async function reviewSwapRequest(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  requestId: string,
  decision: "approved" | "rejected",
  notes?: string | null
) {
  const { data: request, error } = await supabase
    .from("schedule_swap_requests")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  if (!request) throw new Error("Swap request not found.");
  if (request.status !== "pending") throw new Error("Request already reviewed.");

  if (decision === "approved") {
    const { data: shifts, error: shiftError } = await supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id")
      .eq("tenant_id", tenantId)
      .in("id", [request.requester_shift_id, request.target_shift_id]);
    if (shiftError) throw shiftError;
    const requesterShift = (shifts ?? []).find((row) => row.id === request.requester_shift_id);
    const targetShift = (shifts ?? []).find((row) => row.id === request.target_shift_id);
    if (!requesterShift || !targetShift) throw new Error("One of the swap shifts is missing.");
    const { error: firstError } = await supabase
      .from("employee_schedule_shifts")
      .update({ worker_id: request.target_worker_id, status: "unconfirmed", is_dirty: true, is_published: false })
      .eq("tenant_id", tenantId)
      .eq("id", request.requester_shift_id);
    if (firstError) throw firstError;
    const { error: secondError } = await supabase
      .from("employee_schedule_shifts")
      .update({ worker_id: request.requester_worker_id, status: "unconfirmed", is_dirty: true, is_published: false })
      .eq("tenant_id", tenantId)
      .eq("id", request.target_shift_id);
    if (secondError) throw secondError;
  }

  const { error: reviewError } = await supabase
    .from("schedule_swap_requests")
    .update({
      status: decision,
      reviewed_by: actorId,
      reviewed_at: new Date().toISOString(),
      review_notes: notes ?? null,
    })
    .eq("tenant_id", tenantId)
    .eq("id", requestId);
  if (reviewError) throw reviewError;
  return { id: requestId, status: decision };
}

export async function reviewDropRequest(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  requestId: string,
  decision: "approved" | "rejected",
  notes?: string | null
) {
  const { data: request, error } = await supabase
    .from("schedule_drop_requests")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  if (!request) throw new Error("Drop request not found.");
  if (request.status !== "pending") throw new Error("Request already reviewed.");

  if (decision === "approved") {
    const { error: unassignError } = await supabase
      .from("employee_schedule_shifts")
      .update({ worker_id: null, status: "open", confirmed_at: null, is_dirty: true, is_published: false })
      .eq("tenant_id", tenantId)
      .eq("id", request.shift_id);
    if (unassignError) throw unassignError;
  }

  const { error: reviewError } = await supabase
    .from("schedule_drop_requests")
    .update({
      status: decision,
      reviewed_by: actorId,
      reviewed_at: new Date().toISOString(),
      review_notes: notes ?? null,
    })
    .eq("tenant_id", tenantId)
    .eq("id", requestId);
  if (reviewError) throw reviewError;
  return { id: requestId, status: decision };
}
