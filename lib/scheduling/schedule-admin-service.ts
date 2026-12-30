import type { SupabaseClient } from "@supabase/supabase-js";
import { queryInChunks } from "@/lib/supabase/chunked-in-query";
import {
  addDaysToIsoDate,
  EmployeeScheduleConflictError,
  shiftIntervalMinutes,
  shiftsOverlap,
  timeOffOverlapsShift,
  type ScheduleAvailabilityDay,
  type ScheduleUnavailableDate,
  type ScheduleWorkerAvailability,
} from "./employee-schedule";
import { createEmployeeScheduleShift, loadWeekAvailability, recordScheduleChange } from "./employee-schedule-service";
import { availabilityFitForShift, defaultAvailabilityDays } from "./schedule-availability";
import { evaluateWorkerEligibilityForShift, loadTenantSchedulingEligibilityData } from "./eligibility-service";
import {
  assertFacilityInScope,
  assertShiftIdsInScope,
  isFacilityAllowedByScope,
  loadShiftFacilityMap,
  type ScheduleLocationScope,
} from "./schedule-manager-scope";
import { SchedulingError } from "./v1-contract";
import type { UndoShiftSnapshot } from "./schedule-undo";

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
  const maxHours = Math.min(80, Math.max(8, Number(input.maxHoursPerWeek) || 40));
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

export async function listScheduleTemplates(
  supabase: SupabaseClient,
  tenantId: string,
  managerScope?: ScheduleLocationScope,
) {
  if (managerScope?.isScoped && managerScope.facilityIds.length === 0) return [];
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
    .select("template_id, facility_id")
    .eq("tenant_id", tenantId)
    .in("template_id", ids);
  if (shiftError) throw shiftError;
  const counts = new Map<string, number>();
  const facilitiesByTemplate = new Map<string, Set<string>>();
  for (const row of (shifts ?? []) as Array<{ template_id: string; facility_id?: string | null }>) {
    const fid = row.facility_id ? String(row.facility_id) : null;
    if (fid) {
      const set = facilitiesByTemplate.get(row.template_id) ?? new Set<string>();
      set.add(fid);
      facilitiesByTemplate.set(row.template_id, set);
    }
    if (!managerScope?.isScoped || isFacilityAllowedByScope(managerScope, fid)) {
      counts.set(row.template_id, (counts.get(row.template_id) ?? 0) + 1);
    }
  }
  const visibleTemplates = managerScope?.isScoped
    ? templates.filter((row) => {
        const shiftFacilities = facilitiesByTemplate.get(row.id);
        if (shiftFacilities && shiftFacilities.size > 0) {
          return Array.from(shiftFacilities).some((fid) => isFacilityAllowedByScope(managerScope, fid));
        }
        const savedIds = Array.isArray(row.facility_ids) ? (row.facility_ids as string[]) : [];
        return savedIds.some((fid) => isFacilityAllowedByScope(managerScope, fid));
      })
    : templates;
  return visibleTemplates.map((row) => ({ ...row, shiftCount: counts.get(row.id) ?? 0 }));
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
  },
  managerScope?: ScheduleLocationScope,
) {
  const name = cleanText(input.name, 120);
  if (!name) throw new Error("Template name is required.");
  if (managerScope?.isScoped) {
    if (managerScope.facilityIds.length === 0) {
      throw new SchedulingError("This location is outside your assigned scope.", "FORBIDDEN", 403);
    }
    for (const fid of input.facilityIds ?? []) {
      assertFacilityInScope(managerScope, fid);
    }
  }
  const effectiveFacilityIds =
    input.facilityIds?.length
      ? input.facilityIds
      : managerScope?.isScoped
        ? managerScope.facilityIds
        : [];
  const start = input.start.slice(0, 10);
  const end = input.end.slice(0, 10);
  let query = supabase
    .from("employee_schedule_shifts")
    .select("facility_id, department_id, worker_id, work_date, start_time, end_time, title, unpaid_break_minutes, tags")
    .eq("tenant_id", tenantId)
    .gte("work_date", start)
    .lte("work_date", end);
  if (effectiveFacilityIds.length) query = query.in("facility_id", effectiveFacilityIds);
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
      facility_ids: effectiveFacilityIds,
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
  input: { templateId: string; start: string; keepWorkers?: boolean },
  managerScope?: ScheduleLocationScope,
) {
  const { data: template, error } = await supabase
    .from("schedule_templates")
    .select("id, name, keep_workers, facility_ids")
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

  const rawRows = rows ?? [];
  const scopedRows = managerScope?.isScoped
    ? rawRows.filter((row) => isFacilityAllowedByScope(managerScope, row.facility_id))
    : rawRows;
  if (managerScope?.isScoped) {
    const savedFacilityIds = Array.isArray((template as { facility_ids?: string[] }).facility_ids)
      ? ((template as { facility_ids?: string[] }).facility_ids ?? [])
      : [];
    const hasSavedFacilityInScope = savedFacilityIds.some((fid) => isFacilityAllowedByScope(managerScope, fid));
    if (rawRows.length > 0 ? scopedRows.length === 0 : !hasSavedFacilityInScope) {
      throw new SchedulingError("This template is outside your assigned location scope.", "FORBIDDEN", 403);
    }
  }

  const keepWorkers = input.keepWorkers ?? template.keep_workers;
  const keptWorkerIds = keepWorkers
    ? [...new Set(scopedRows.map((row) => row.worker_id).filter((id): id is string => Boolean(id)))]
    : [];
  const availability = keptWorkerIds.length
    ? await loadWeekAvailability(supabase, tenantId, keptWorkerIds, input.start, addDaysToIsoDate(input.start, 13))
    : [];
  const availabilityByWorker = new Map(availability.map((item) => [item.workerId, item]));
  const { loadTenantSchedulingRules } = await import("./scheduling-rules");
  const schedulingRules = await loadTenantSchedulingRules(supabase, tenantId).catch(() => null);
  let created = 0;
  for (const row of scopedRows) {
    const workDate = addDaysToIsoDate(input.start, row.day_offset);
    const startTime = String(row.start_time).slice(0, 5);
    const endTime = String(row.end_time).slice(0, 5);
    const availabilityOk =
      schedulingRules?.availabilityFeedsAutoFill === false ||
      availabilityFitForShift(availabilityByWorker.get(row.worker_id ?? ""), { workDate, startTime, endTime }).fit ===
        "available";
    const keptWorker = keepWorkers && row.worker_id && availabilityOk ? row.worker_id : null;
    const shiftInput = {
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
    };
    try {
      await createEmployeeScheduleShift(supabase, tenantId, shiftInput);
    } catch (error) {
      if (!keptWorker) throw error;
      const retryOpen =
        error instanceof EmployeeScheduleConflictError ||
        (error instanceof Error && /credential|clearance|hours|availability|time off/i.test(error.message));
      if (!retryOpen) throw error;
      await createEmployeeScheduleShift(supabase, tenantId, { ...shiftInput, workerId: null });
    }
    created += 1;
  }

  await supabase
    .from("schedule_templates")
    .update({ last_used_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("id", input.templateId);

  return { created, templateName: template.name };
}

export async function deleteScheduleTemplate(
  supabase: SupabaseClient,
  tenantId: string,
  templateId: string,
  managerScope?: ScheduleLocationScope,
) {
  if (managerScope?.isScoped) {
    const [{ data: existing }, { data: shiftRows }] = await Promise.all([
      supabase
        .from("schedule_templates")
        .select("id, facility_ids")
        .eq("tenant_id", tenantId)
        .eq("id", templateId)
        .maybeSingle(),
      supabase
        .from("schedule_template_shifts")
        .select("facility_id")
        .eq("tenant_id", tenantId)
        .eq("template_id", templateId),
    ]);
    if (!existing) return false;
    const shiftFacilityIds = ((shiftRows ?? []) as Array<{ facility_id?: string | null }>)
      .map((r) => (r.facility_id ? String(r.facility_id) : null))
      .filter((v): v is string => Boolean(v));
    const templateFacilityIds = Array.isArray((existing as { facility_ids?: string[] }).facility_ids)
      ? ((existing as { facility_ids?: string[] }).facility_ids ?? []).map(String)
      : [];
    const referenced = shiftFacilityIds.length > 0 ? shiftFacilityIds : templateFacilityIds;
    if (referenced.length === 0 || referenced.some((fid) => !isFacilityAllowedByScope(managerScope, fid))) {
      throw new SchedulingError(
        "Cannot delete a template that includes locations outside your assigned scope.",
        "FORBIDDEN",
        403,
      );
    }
  }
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

export async function listSwapDropRequests(
  supabase: SupabaseClient,
  tenantId: string,
  managerScope?: ScheduleLocationScope,
) {
  if (managerScope?.isScoped && managerScope.facilityIds.length === 0) {
    return { swaps: [], drops: [] };
  }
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
  const swapRows = swaps ?? [];
  const dropRows = drops ?? [];
  if (!managerScope?.isScoped) {
    return { swaps: swapRows, drops: dropRows };
  }
  const shiftIds = [
    ...swapRows.flatMap((row) => [row.requester_shift_id, row.target_shift_id]),
    ...dropRows.map((row) => row.shift_id),
  ].filter(Boolean);
  const shiftFacilityMap = await loadShiftFacilityMap(supabase, tenantId, shiftIds);
  return {
    swaps: swapRows.filter(
      (row) =>
        isFacilityAllowedByScope(managerScope, shiftFacilityMap.get(row.requester_shift_id)) &&
        isFacilityAllowedByScope(managerScope, shiftFacilityMap.get(row.target_shift_id)),
    ),
    drops: dropRows.filter((row) => isFacilityAllowedByScope(managerScope, shiftFacilityMap.get(row.shift_id))),
  };
}

export async function reviewSwapRequest(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  requestId: string,
  decision: "approved" | "rejected",
  notes?: string | null,
  managerScope?: ScheduleLocationScope,
) {
  const { data: request, error } = await supabase
    .from("schedule_swap_requests")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  if (!request) throw new Error("Swap request not found.");
  if (managerScope?.isScoped) {
    await assertShiftIdsInScope(supabase, tenantId, managerScope, [
      request.requester_shift_id,
      request.target_shift_id,
    ]);
  }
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

  const { notifyWorkersMultiChannel, WORKER_SCHEDULE_PORTAL_LINK } = await import("./schedule-notifications");
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    employmentWorkerIds: [request.requester_worker_id, request.target_worker_id],
    type: "schedule_swap_decision",
    title: decision === "approved" ? "Shift swap approved" : "Shift swap declined",
    body:
      decision === "approved"
        ? "Your requested shift swap was approved and your schedule has been updated."
        : `Your shift swap request was declined${notes?.trim() ? `: ${notes.trim()}` : "."}`,
    link: WORKER_SCHEDULE_PORTAL_LINK,
  });

  return { id: requestId, status: decision };
}

export async function reviewDropRequest(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  requestId: string,
  decision: "approved" | "rejected",
  notes?: string | null,
  managerScope?: ScheduleLocationScope,
) {
  const { data: request, error } = await supabase
    .from("schedule_drop_requests")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  if (!request) throw new Error("Drop request not found.");
  if (managerScope?.isScoped) {
    await assertShiftIdsInScope(supabase, tenantId, managerScope, [request.shift_id]);
  }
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

  const { notifyWorkersMultiChannel, WORKER_SCHEDULE_PORTAL_LINK } = await import("./schedule-notifications");
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    employmentWorkerIds: [request.worker_id],
    type: "schedule_drop_decision",
    title: decision === "approved" ? "Shift drop approved" : "Shift drop declined",
    body:
      decision === "approved"
        ? "Your request to drop the shift was approved and the shift is now open."
        : `Your shift drop request was declined${notes?.trim() ? `: ${notes.trim()}` : "."}`,
    link: WORKER_SCHEDULE_PORTAL_LINK,
  });

  return { id: requestId, status: decision };
}

type BulkShiftRow = {
  id: string;
  worker_id: string | null;
  facility_id: string | null;
  department_id: string | null;
  work_date: string;
  start_time: string;
  end_time: string;
  title: string;
  rate_per_hour?: number | string | null;
  bill_rate_per_hour?: number | string | null;
  notes?: string | null;
  status?: string | null;
  unpaid_break_minutes?: number | null;
  repeat_rule?: string | null;
  repeat_days?: number[] | null;
  repeat_weeks?: number | null;
  series_id?: string | null;
  group_id?: string | null;
  tags?: string[] | null;
  tasks?: string[] | null;
  color?: string | null;
  cancelled_at?: string | null;
};

const BULK_SHIFT_SELECT =
  "id, worker_id, facility_id, department_id, work_date, start_time, end_time, title, rate_per_hour, bill_rate_per_hour, notes, status, unpaid_break_minutes, repeat_rule, repeat_days, repeat_weeks, series_id, group_id, tags, tasks, color, cancelled_at";
const BULK_SHIFT_SELECT_BASE =
  "id, worker_id, facility_id, department_id, work_date, start_time, end_time, title, rate_per_hour, bill_rate_per_hour, notes, status, unpaid_break_minutes, repeat_rule, repeat_days, repeat_weeks, series_id, group_id, tags";

function snapshotBulkRow(row: BulkShiftRow): UndoShiftSnapshot {
  return {
    id: row.id,
    workerId: row.worker_id ?? null,
    facilityId: row.facility_id ?? null,
    departmentId: row.department_id ?? null,
    workDate: String(row.work_date).slice(0, 10),
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    title: row.title,
    ratePerHour: row.rate_per_hour == null ? null : Number(row.rate_per_hour),
    billRatePerHour: row.bill_rate_per_hour == null ? null : Number(row.bill_rate_per_hour),
    notes: row.notes ?? null,
    status: (row.status as UndoShiftSnapshot["status"]) || (row.worker_id ? "confirmed" : "open"),
    unpaidBreakMinutes: typeof row.unpaid_break_minutes === "number" ? row.unpaid_break_minutes : 0,
    repeatRule: (row.repeat_rule as UndoShiftSnapshot["repeatRule"]) ?? null,
    repeatDays: Array.isArray(row.repeat_days) ? row.repeat_days : [],
    repeatWeeks: typeof row.repeat_weeks === "number" ? row.repeat_weeks : null,
    seriesId: row.series_id ?? null,
    groupId: row.group_id ?? null,
    tags: Array.isArray(row.tags) ? row.tags : [],
    tasks: Array.isArray(row.tasks) ? row.tasks : [],
    color: (row.color as UndoShiftSnapshot["color"]) ?? null,
  };
}

function isoDateDiffDays(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split("-").map(Number);
  const [ey, em, ed] = endIso.split("-").map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000);
}

function bulkShiftPaidHours(input: {
  workDate: string;
  startTime: string;
  endTime: string;
  unpaidBreakMinutes?: number | null;
}): number {
  const interval = shiftIntervalMinutes(input);
  if (!interval) return 0;
  const breakMins =
    typeof input.unpaidBreakMinutes === "number" && Number.isFinite(input.unpaidBreakMinutes)
      ? Math.max(0, input.unpaidBreakMinutes)
      : 0;
  return Math.max(0, interval.end - interval.start - breakMins) / 60;
}

async function loadBulkShiftsInRange(
  supabase: SupabaseClient,
  tenantId: string,
  fromDate: string,
  toDate: string,
): Promise<BulkShiftRow[]> {
  const run = async (columns: string): Promise<{ data: unknown; error: { message?: string } | null }> =>
    supabase
      .from("employee_schedule_shifts")
      .select(columns)
      .eq("tenant_id", tenantId)
      .gte("work_date", fromDate)
      .lte("work_date", toDate);

  let res = await run(BULK_SHIFT_SELECT);
  if (res.error && /tasks|color|cancelled_at|does not exist|schema cache/i.test(String(res.error.message ?? ""))) {
    res = await run(BULK_SHIFT_SELECT_BASE);
  }
  if (res.error) throw res.error;
  return ((res.data ?? []) as BulkShiftRow[]).filter((row) => !row.cancelled_at);
}

export async function copyPreviousWeekSchedule(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    start: string;
    end: string;
    facilityIds?: string[];
    departmentIds?: string[];
    positions?: string[];
  },
  managerScope?: ScheduleLocationScope,
): Promise<{
  copiedCount: number;
  skippedCount: number;
  updatedShiftIds: string[];
  beforeShifts: UndoShiftSnapshot[];
}> {
  const start = input.start.slice(0, 10);
  const end = input.end.slice(0, 10);
  const spanDays = Math.max(1, isoDateDiffDays(start, end) + 1);
  const prevStart = addDaysToIsoDate(start, -spanDays);
  const prevEnd = addDaysToIsoDate(end, -spanDays);

  const allShifts = await loadBulkShiftsInRange(supabase, tenantId, prevStart, end);

  const allowedFacilities = managerScope?.isScoped ? new Set(managerScope.facilityIds) : null;
  const filterFacilities = input.facilityIds?.length ? new Set(input.facilityIds) : null;
  const filterDepartments = input.departmentIds?.length ? new Set(input.departmentIds) : null;
  const filterPositions = input.positions?.length
    ? new Set(input.positions.map((p) => p.trim().toLowerCase()).filter(Boolean))
    : null;
  const previous = allShifts.filter(
    (row) =>
      String(row.work_date).slice(0, 10) >= prevStart &&
      String(row.work_date).slice(0, 10) <= prevEnd &&
      Boolean(row.worker_id) &&
      row.status !== "callout",
  );
  const currentRange = allShifts.filter(
    (row) => String(row.work_date).slice(0, 10) >= start && String(row.work_date).slice(0, 10) <= end,
  );

  const targets = currentRange.filter((row) => {
    if (row.worker_id || row.status === "callout") return false;
    if (allowedFacilities && (!row.facility_id || !allowedFacilities.has(row.facility_id))) return false;
    if (filterFacilities && (!row.facility_id || !filterFacilities.has(row.facility_id))) return false;
    if (filterDepartments && (!row.department_id || !filterDepartments.has(row.department_id))) return false;
    if (filterPositions && !filterPositions.has(row.title.trim().toLowerCase())) return false;
    return true;
  });

  if (targets.length === 0 || previous.length === 0) {
    return { copiedCount: 0, skippedCount: targets.length, updatedShiftIds: [], beforeShifts: [] };
  }

  const candidateWorkerIds = Array.from(
    new Set(previous.map((r) => r.worker_id).filter((id): id is string => Boolean(id))),
  );
  const [{ data: workerRows }, { data: facilityRows }, availability, eligibility] = await Promise.all([
    supabase
      .from("workers")
      .select("id, max_hours_per_week")
      .eq("tenant_id", tenantId)
      .in("id", candidateWorkerIds),
    supabase.from("facility").select("id, client_id").eq("tenant_id", tenantId),
    loadWeekAvailability(supabase, tenantId, candidateWorkerIds, start, end),
    loadTenantSchedulingEligibilityData(supabase, tenantId),
  ]);
  const { loadTenantSchedulingRules } = await import("./scheduling-rules");
  const { isSmbTenant } = await import("@/lib/tenant/smb-gating");
  const [schedulingRules, smb] = await Promise.all([
    loadTenantSchedulingRules(supabase, tenantId).catch(() => null),
    isSmbTenant(supabase, tenantId).catch(() => false),
  ]);

  const maxHoursByWorker = new Map(
    ((workerRows ?? []) as Array<{ id: string; max_hours_per_week?: number | null }>).map((w) => [
      w.id,
      typeof w.max_hours_per_week === "number" && w.max_hours_per_week > 0
        ? w.max_hours_per_week
        : schedulingRules?.maxHoursPerWeekDefault ?? 40,
    ]),
  );
  const clientIdByFacility = new Map(
    ((facilityRows ?? []) as Array<{ id: string; client_id?: string | null }>).map((f) => [
      f.id,
      f.client_id ?? null,
    ]),
  );
  const availabilityByWorker = new Map(availability.map((a) => [a.workerId, a]));

  const { data: offRows } = await supabase
    .from("worker_time_off")
    .select("worker_id, start_date, end_date, all_day, start_time, end_time")
    .eq("tenant_id", tenantId)
    .in("worker_id", candidateWorkerIds)
    .lte("start_date", end)
    .gte("end_date", start);
  const timeOffList = (offRows ?? []) as Array<{
    worker_id: string;
    start_date: string;
    end_date: string;
    all_day?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
  }>;

  const projected = currentRange.map((row) => ({ ...row }));
  const beforeShifts: UndoShiftSnapshot[] = [];
  const updatedShiftIds: string[] = [];
  let copiedCount = 0;
  let skippedCount = 0;

  for (const shift of targets) {
    const workDate = String(shift.work_date).slice(0, 10);
    const offset = isoDateDiffDays(start, workDate);
    if (offset < 0) {
      skippedCount += 1;
      continue;
    }
    const prevDate = addDaysToIsoDate(prevStart, offset);
    const match = previous.find(
      (item) =>
        String(item.work_date).slice(0, 10) === prevDate &&
        (item.facility_id ?? null) === (shift.facility_id ?? null) &&
        item.title.trim().toLowerCase() === shift.title.trim().toLowerCase() &&
        String(item.start_time).slice(0, 5) === String(shift.start_time).slice(0, 5) &&
        String(item.end_time).slice(0, 5) === String(shift.end_time).slice(0, 5),
    );
    const workerId = match?.worker_id?.trim() ?? "";
    if (!workerId) {
      skippedCount += 1;
      continue;
    }

    const startTime = String(shift.start_time).slice(0, 5);
    const endTime = String(shift.end_time).slice(0, 5);

    const hasOverlap = projected.some(
      (other) =>
        other.id !== shift.id &&
        other.worker_id === workerId &&
        shiftsOverlap(
          { workDate, startTime, endTime },
          {
            workDate: String(other.work_date).slice(0, 10),
            startTime: String(other.start_time).slice(0, 5),
            endTime: String(other.end_time).slice(0, 5),
          },
        ),
    );
    if (hasOverlap) {
      skippedCount += 1;
      continue;
    }

    const onLeave = timeOffList.some(
      (off) =>
        off.worker_id === workerId &&
        timeOffOverlapsShift(
          {
            startDate: String(off.start_date).slice(0, 10),
            endDate: String(off.end_date).slice(0, 10),
            allDay: off.all_day !== false,
            startTime: off.start_time ? String(off.start_time).slice(0, 5) : null,
            endTime: off.end_time ? String(off.end_time).slice(0, 5) : null,
          },
          { workDate, startTime, endTime },
        ),
    );
    if (onLeave) {
      skippedCount += 1;
      continue;
    }

    const availFit = availabilityFitForShift(availabilityByWorker.get(workerId), {
      workDate,
      startTime,
      endTime,
    });
    if (schedulingRules?.availabilityFeedsAutoFill !== false && availFit.fit !== "available") {
      skippedCount += 1;
      continue;
    }

    const facilityClientId = shift.facility_id ? clientIdByFacility.get(shift.facility_id) ?? null : null;
    const configuredTargetHasClearances = Boolean(
      (smb ? shift.facility_id : facilityClientId || shift.facility_id) &&
        eligibility.qualifications.some((row) => {
          if (row.status !== "cleared") return false;
          return smb
            ? row.facilityId === shift.facility_id
            : facilityClientId
              ? row.clientId === facilityClientId
              : row.facilityId === shift.facility_id;
        }),
    );
    const elig = evaluateWorkerEligibilityForShift({
      employee: {
        id: workerId,
        qualifications: eligibility.qualificationsByWorkerId.get(workerId),
        credentials: eligibility.credentialsByWorkerId.get(workerId),
      },
      shift: { title: shift.title, facilityId: shift.facility_id },
      isSmb: smb,
      facilityClientId,
      requiredCredentials: eligibility.requiredCredentials,
      configuredTargetHasClearances,
      requireApprovedCredentials: schedulingRules?.requireApprovedCredentials !== false,
    });
    if (!elig.credentialOk || !elig.qualificationOk) {
      skippedCount += 1;
      continue;
    }

    const maxHours = maxHoursByWorker.get(workerId) ?? 40;
    const currentHours = projected
      .filter((other) => other.worker_id === workerId)
      .reduce(
        (sum, other) =>
          sum +
          bulkShiftPaidHours({
            workDate: String(other.work_date).slice(0, 10),
            startTime: String(other.start_time).slice(0, 5),
            endTime: String(other.end_time).slice(0, 5),
            unpaidBreakMinutes: other.unpaid_break_minutes ?? 0,
          }),
        0,
      );
    const addHours = bulkShiftPaidHours({
      workDate,
      startTime,
      endTime,
      unpaidBreakMinutes: shift.unpaid_break_minutes ?? 0,
    });
    if (currentHours + addHours > maxHours) {
      skippedCount += 1;
      continue;
    }

    const beforeSnap = snapshotBulkRow(shift);
    const { error: updError } = await supabase
      .from("employee_schedule_shifts")
      .update({
        worker_id: workerId,
        status: "unconfirmed",
        confirmed_at: null,
        confirmation_requested_at: null,
        callout_by: null,
        callout_at: null,
        callout_reason: null,
        is_dirty: true,
        is_published: false,
      })
      .eq("tenant_id", tenantId)
      .eq("id", shift.id);
    if (updError) throw updError;

    await recordScheduleChange(supabase, tenantId, {
      shiftId: shift.id,
      changeType: "copied",
      summary: `Copied previous-week assignment for ${shift.title}`,
      facilityId: shift.facility_id,
      departmentId: shift.department_id,
      workDate,
      workerId,
    });

    const projIdx = projected.findIndex((p) => p.id === shift.id);
    if (projIdx >= 0) projected[projIdx].worker_id = workerId;
    beforeShifts.push(beforeSnap);
    updatedShiftIds.push(shift.id);
    copiedCount += 1;
  }

  return { copiedCount, skippedCount, updatedShiftIds, beforeShifts };
}

export async function clearScheduleRange(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    start: string;
    end: string;
    keepConfirmed?: boolean;
    facilityIds?: string[];
    departmentIds?: string[];
    positions?: string[];
    shiftIds?: string[];
  },
  managerScope?: ScheduleLocationScope,
): Promise<{
  clearedCount: number;
  clearedShiftIds: string[];
  beforeShifts: UndoShiftSnapshot[];
}> {
  const start = input.start.slice(0, 10);
  const end = input.end.slice(0, 10);
  const keepConfirmed = input.keepConfirmed !== false;

  const fetchedRows = await loadBulkShiftsInRange(supabase, tenantId, start, end);

  const allowedFacilities = managerScope?.isScoped ? new Set(managerScope.facilityIds) : null;
  const filterFacilities = input.facilityIds?.length ? new Set(input.facilityIds) : null;
  const filterDepartments = input.departmentIds?.length ? new Set(input.departmentIds) : null;
  const filterPositions = input.positions?.length
    ? new Set(input.positions.map((p) => p.trim().toLowerCase()).filter(Boolean))
    : null;
  const explicitIds = input.shiftIds?.length ? new Set(input.shiftIds) : null;

  const rows = fetchedRows.filter((row) => {
    if (!row.worker_id || row.status === "callout") return false;
    if (keepConfirmed && (row.status ?? "confirmed") === "confirmed") return false;
    if (allowedFacilities && (!row.facility_id || !allowedFacilities.has(row.facility_id))) return false;
    if (explicitIds && !explicitIds.has(row.id)) return false;
    if (filterFacilities && (!row.facility_id || !filterFacilities.has(row.facility_id))) return false;
    if (filterDepartments && (!row.department_id || !filterDepartments.has(row.department_id))) return false;
    if (filterPositions && !filterPositions.has(row.title.trim().toLowerCase())) return false;
    return true;
  });

  if (rows.length === 0) {
    return { clearedCount: 0, clearedShiftIds: [], beforeShifts: [] };
  }

  const beforeShifts = rows.map(snapshotBulkRow);
  const clearedShiftIds = rows.map((r) => r.id);

  const { error: clearError } = await supabase
    .from("employee_schedule_shifts")
    .update({
      worker_id: null,
      status: "open",
      confirmed_at: null,
      confirmation_requested_at: null,
      is_dirty: true,
      is_published: false,
    })
    .eq("tenant_id", tenantId)
    .in("id", clearedShiftIds);

  if (clearError) throw clearError;

  const first = rows[0];
  await recordScheduleChange(supabase, tenantId, {
    shiftId: first.id,
    changeType: "cleared",
    summary: `Cleared ${clearedShiftIds.length} assignment${clearedShiftIds.length === 1 ? "" : "s"}`,
    facilityId: first.facility_id,
    departmentId: first.department_id,
    workDate: String(first.work_date).slice(0, 10),
    previousWorkerId: rows.length === 1 ? first.worker_id : null,
  });

  return {
    clearedCount: clearedShiftIds.length,
    clearedShiftIds,
    beforeShifts,
  };
}
