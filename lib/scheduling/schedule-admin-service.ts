import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToIsoDate } from "./employee-schedule";
import { createEmployeeScheduleShift } from "./employee-schedule-service";
import { defaultAvailabilityDays } from "./schedule-availability";
import type { ScheduleAvailabilityDay } from "./employee-schedule";

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function listUnpublishedChanges(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string
) {
  const { data, error } = await supabase
    .from("schedule_changes")
    .select("id, shift_id, change_type, summary, facility_id, department_id, work_date, created_at")
    .eq("tenant_id", tenantId)
    .is("publish_batch_id", null)
    .gte("work_date", startDate)
    .lte("work_date", endDate)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data ?? [];
}

export async function publishScheduleChanges(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  input: { start: string; end: string; facilityId?: string | null }
) {
  let shiftQuery = supabase
    .from("employee_schedule_shifts")
    .select("id, worker_id, facility_id, work_date")
    .eq("tenant_id", tenantId)
    .eq("is_dirty", true)
    .gte("work_date", input.start)
    .lte("work_date", input.end);
  if (input.facilityId) shiftQuery = shiftQuery.eq("facility_id", input.facilityId);
  const { data: dirty, error: dirtyError } = await shiftQuery;
  if (dirtyError) throw dirtyError;
  const shifts = dirty ?? [];
  const people = new Set(shifts.map((row) => row.worker_id).filter(Boolean));

  const { data: batch, error: batchError } = await supabase
    .from("schedule_publish_batches")
    .insert({
      tenant_id: tenantId,
      scope: input.facilityId ? "location" : "all",
      scope_value: input.facilityId ?? null,
      change_count: shifts.length,
      people_notified: people.size,
      published_by: actorId,
    })
    .select("id")
    .single();
  if (batchError) throw batchError;

  if (shifts.length) {
    const ids = shifts.map((row) => row.id);
    const { error: updateError } = await supabase
      .from("employee_schedule_shifts")
      .update({ is_published: true, is_dirty: false })
      .eq("tenant_id", tenantId)
      .in("id", ids);
    if (updateError) throw updateError;
  }

  let changeQuery = supabase
    .from("schedule_changes")
    .update({ publish_batch_id: batch.id })
    .eq("tenant_id", tenantId)
    .is("publish_batch_id", null)
    .gte("work_date", input.start)
    .lte("work_date", input.end);
  if (input.facilityId) changeQuery = changeQuery.eq("facility_id", input.facilityId);
  const { error: changeError } = await changeQuery;
  if (changeError) throw changeError;

  return { batchId: batch.id, changeCount: shifts.length, peopleNotified: people.size };
}

export async function saveWorkerAvailability(
  supabase: SupabaseClient,
  tenantId: string,
  input: {
    workerId: string;
    maxHoursPerWeek: number;
    days: ScheduleAvailabilityDay[];
    unavailableDates?: string[];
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

  if (input.unavailableDates) {
    const { error: deleteError } = await supabase
      .from("worker_unavailable_dates")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("worker_id", input.workerId);
    if (deleteError) throw deleteError;
    const rows = input.unavailableDates
      .map((date) => date.slice(0, 10))
      .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
      .map((date) => ({ tenant_id: tenantId, worker_id: input.workerId, unavailable_date: date }));
    if (rows.length) {
      const { error: insertError } = await supabase.from("worker_unavailable_dates").insert(rows);
      if (insertError) throw insertError;
    }
  }

  return { workerId: input.workerId, maxHoursPerWeek: maxHours };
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
  let created = 0;
  for (const row of rows ?? []) {
    await createEmployeeScheduleShift(supabase, tenantId, {
      title: row.title,
      facilityId: row.facility_id,
      departmentId: row.department_id,
      workerId: keepWorkers ? row.worker_id : null,
      workDate: addDaysToIsoDate(input.start, row.day_offset),
      startTime: String(row.start_time).slice(0, 5),
      endTime: String(row.end_time).slice(0, 5),
      unpaidBreakMinutes: row.unpaid_break_minutes ?? 0,
      tags: row.tags ?? [],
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
