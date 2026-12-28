import type { SupabaseClient } from "@supabase/supabase-js";
import { easternWallClockToDate } from "@/lib/datetime/eastern";
import { notifyPublishedScheduleWorkers, type PublishNotifyResult } from "./schedule-publish-notify";
import {
  changeMatchesScope,
  collapsePublishNotifications,
  formatPublishDay,
  formatPublishRange,
  isLiveScheduleAction,
  notifyWorkerIdsForChange,
  type PublishChangeReview,
  type PublishReviewPayload,
  type PublishScope,
} from "./schedule-publish-shared";

export type {
  PublishChangeReview,
  PublishReviewPayload,
  PublishScope,
} from "./schedule-publish-shared";
export {
  changeMatchesScope,
  formatPublishClock,
  formatPublishDay,
  formatPublishRange,
  notifyWorkerIdsForChange,
  tallyPublishChanges,
} from "./schedule-publish-shared";

export type PublishScheduleInput = {
  start: string;
  end: string;
  facilityId?: string | null;
  scope?: PublishScope;
  scopeValue?: string | null;
  changeIds?: string[] | null;
  notifyPush?: boolean;
  notifySms?: boolean;
  notifyEmail?: boolean;
  allowedFacilityIds?: string[] | null;
};

type ChangeRow = {
  id: string;
  shift_id: string | null;
  change_type: string;
  summary: string;
  facility_id: string | null;
  department_id: string | null;
  work_date: string | null;
  worker_id?: string | null;
  previous_worker_id?: string | null;
};

type ShiftRow = {
  id: string;
  worker_id: string | null;
  facility_id: string | null;
  department_id: string | null;
  work_date: string;
  start_time: string;
  end_time: string;
  title: string;
  is_published: boolean | null;
  is_dirty: boolean | null;
};

type NamedRow = { id: string; name: string | null };
type WorkerNameRow = { id: string; first_name: string | null; last_name: string | null };

export function workerDisplayName(row: WorkerNameRow | null | undefined): string {
  const name = `${row?.first_name ?? ""} ${row?.last_name ?? ""}`.trim();
  return name || "Worker";
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  const message = String((error as { message?: string }).message ?? "");
  return code === "42703" || code === "42P01" || code === "PGRST204" || code === "PGRST205" || /column .* does not exist|does not exist|schema cache/i.test(message);
}

async function syncClientApprovalsOnPublish(
  supabase: SupabaseClient,
  tenantId: string,
  shiftIds: string[]
): Promise<void> {
  if (!shiftIds.length) return;
  const { data: shiftRows, error: shiftErr } = await supabase
    .from("employee_schedule_shifts")
    .select("id,facility_id,worker_id,work_date,start_time,cancelled_at")
    .eq("tenant_id", tenantId)
    .in("id", shiftIds);
  if (shiftErr) throw shiftErr;

  type AssignedShift = { id: string; facility_id: string; worker_id: string; work_date: string; start_time: string };
  const assignedAll = ((shiftRows ?? []) as Array<AssignedShift & { cancelled_at: string | null }>).filter(
    (row) => row.worker_id && row.facility_id && !row.cancelled_at
  );
  if (!assignedAll.length) return;

  // Skip shifts whose current worker already has a pending or approved decision.
  const { data: existing, error: existingErr } = await supabase
    .from("assignment_approvals")
    .select("shift_id,worker_id,status")
    .eq("tenant_id", tenantId)
    .in("shift_id", assignedAll.map((r) => r.id))
    .in("status", ["pending", "approved", "auto_approved"]);
  if (existingErr) throw existingErr;
  const decided = new Set(
    ((existing ?? []) as Array<{ shift_id: string; worker_id: string }>).map((r) => `${r.shift_id}:${r.worker_id}`)
  );
  const assigned = assignedAll.filter((row) => !decided.has(`${row.id}:${row.worker_id}`));
  if (!assigned.length) return;

  const facilityIds = [...new Set(assigned.map((r) => r.facility_id))];
  const { data: facilities, error: facilityErr } = await supabase
    .from("facility")
    .select("id,client_id")
    .eq("tenant_id", tenantId)
    .in("id", facilityIds);
  if (facilityErr) throw facilityErr;
  const clientByFacility = new Map<string, string>();
  for (const f of (facilities ?? []) as Array<{ id: string; client_id: string | null }>) {
    if (f.client_id) clientByFacility.set(f.id, f.client_id);
  }
  const clientIds = [...new Set(clientByFacility.values())];
  if (!clientIds.length) return;

  const { data: perms, error: permsErr } = await supabase
    .from("client_portal_permissions")
    .select("client_id,approve_assignments_mode,auto_approve_hours")
    .eq("tenant_id", tenantId)
    .in("client_id", clientIds);
  if (permsErr) throw permsErr;

  const permByClient = new Map<string, { mode: "optional" | "required"; autoHours: number }>();
  for (const p of (perms ?? []) as Array<{ client_id: string; approve_assignments_mode: string; auto_approve_hours: number }>) {
    if (p.approve_assignments_mode === "optional" || p.approve_assignments_mode === "required") {
      permByClient.set(p.client_id, { mode: p.approve_assignments_mode, autoHours: Number(p.auto_approve_hours || 0) });
    }
  }
  if (!permByClient.size) return;

  const toPend: Array<{
    tenant_id: string;
    client_id: string;
    facility_id: string;
    shift_id: string;
    worker_id: string;
    status: "pending";
    proposed_at: string;
    auto_approve_at: string | null;
    decided_at: null;
    decided_by: null;
    decided_by_name: null;
    decline_reason: null;
    decline_note: null;
  }> = [];
  const requiredShiftIds: string[] = [];
  const now = Date.now();

  for (const row of assigned) {
    const clientId = clientByFacility.get(row.facility_id);
    if (!clientId) continue;
    const perm = permByClient.get(clientId);
    if (!perm) continue;
    const autoAt = perm.autoHours > 0 ? now + perm.autoHours * 3_600_000 : null;
    let autoApproveAt = autoAt;
    if (perm.mode === "optional") {
      // Optional approval: silence counts as approval at shift start.
      const [y, m, d] = String(row.work_date).slice(0, 10).split("-").map(Number);
      const [hh, mm] = String(row.start_time ?? "00:00").split(":").map(Number);
      const startAt = easternWallClockToDate(y, m, d, hh || 0, mm || 0).getTime();
      autoApproveAt = autoAt === null ? startAt : Math.min(autoAt, startAt);
    } else {
      requiredShiftIds.push(row.id);
    }
    toPend.push({
      tenant_id: tenantId,
      client_id: clientId,
      facility_id: row.facility_id,
      shift_id: row.id,
      worker_id: row.worker_id,
      status: "pending",
      proposed_at: new Date(now).toISOString(),
      auto_approve_at: autoApproveAt === null ? null : new Date(autoApproveAt).toISOString(),
      decided_at: null,
      decided_by: null,
      decided_by_name: null,
      decline_reason: null,
      decline_note: null,
    });
  }
  if (!toPend.length) return;

  const pendingShiftIds = toPend.map((item) => item.shift_id);
  // Pending rows left for a previous worker on these shifts are stale.
  const { error: staleErr } = await supabase
    .from("assignment_approvals")
    .delete()
    .eq("tenant_id", tenantId)
    .in("shift_id", pendingShiftIds)
    .eq("status", "pending");
  if (staleErr) throw staleErr;

  const { error: upsertErr } = await supabase
    .from("assignment_approvals")
    .upsert(toPend, { onConflict: "shift_id,worker_id" });
  if (upsertErr) throw upsertErr;

  const { error: pendErr } = await supabase
    .from("employee_schedule_shifts")
    .update({ client_approval_status: "pending" })
    .eq("tenant_id", tenantId)
    .in("id", pendingShiftIds);
  if (pendErr) throw pendErr;

  if (requiredShiftIds.length) {
    const { error: holdErr } = await supabase
      .from("employee_schedule_shifts")
      .update({ status: "unconfirmed", confirmed_at: null })
      .eq("tenant_id", tenantId)
      .in("id", requiredShiftIds);
    if (holdErr) throw holdErr;
  }
}

function shiftTitle(changeType: string, summary: string, title: string, workerName: string | null, previousName: string | null) {
  const position = title.trim() || "shift";
  if (changeType === "assigned" && workerName) return `Assigned ${workerName} to ${position} shift`;
  if (changeType === "unassigned" && previousName) return `Unassigned ${previousName} from ${position} shift`;
  if (changeType === "call_out" && previousName) return `Call-out recorded for ${previousName}`;
  if (changeType === "added") return workerName ? `Added ${position} shift for ${workerName}` : `Added open ${position} shift`;
  if (changeType === "removed") return previousName ? `Removed ${position} shift for ${previousName}` : `Removed ${position} shift`;
  if (changeType === "edited" && workerName) return `Edited ${position} shift for ${workerName}`;
  return summary.trim() || `Updated ${position} shift`;
}

async function loadNameMaps(
  supabase: SupabaseClient,
  tenantId: string,
  facilityIds: string[],
  departmentIds: string[],
  workerIds: string[]
) {
  const [facilities, departments, workers] = await Promise.all([
    facilityIds.length
      ? supabase.from("facility").select("id, name").eq("tenant_id", tenantId).in("id", facilityIds)
      : Promise.resolve({ data: [] as NamedRow[], error: null }),
    departmentIds.length
      ? supabase.from("departments").select("id, name").eq("tenant_id", tenantId).in("id", departmentIds)
      : Promise.resolve({ data: [] as NamedRow[], error: null }),
    workerIds.length
      ? supabase.from("workers").select("id, first_name, last_name").eq("tenant_id", tenantId).in("id", workerIds)
      : Promise.resolve({ data: [] as WorkerNameRow[], error: null }),
  ]);
  if (facilities.error) throw facilities.error;
  if (departments.error) throw departments.error;
  if (workers.error) throw workers.error;
  return {
    facilities: new Map(((facilities.data ?? []) as NamedRow[]).map((row) => [row.id, row.name?.trim() || "Location"])),
    departments: new Map(((departments.data ?? []) as NamedRow[]).map((row) => [row.id, row.name?.trim() || "Department"])),
    workers: new Map(((workers.data ?? []) as WorkerNameRow[]).map((row) => [row.id, workerDisplayName(row)])),
  };
}

async function loadUnpublishedChangeRows(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string
): Promise<ChangeRow[]> {
  const withWorkers = await supabase
    .from("schedule_changes")
    .select("id, shift_id, change_type, summary, facility_id, department_id, work_date, worker_id, previous_worker_id")
    .eq("tenant_id", tenantId)
    .is("publish_batch_id", null)
    .gte("work_date", startDate)
    .lte("work_date", endDate)
    .order("created_at", { ascending: true })
    .limit(300);
  if (!withWorkers.error) {
    return ((withWorkers.data ?? []) as ChangeRow[]).filter(
      (row) => !isLiveScheduleAction(row.summary, row.previous_worker_id)
    );
  }
  if (!isMissingColumnError(withWorkers.error)) throw withWorkers.error;

  const fallback = await supabase
    .from("schedule_changes")
    .select("id, shift_id, change_type, summary, facility_id, department_id, work_date")
    .eq("tenant_id", tenantId)
    .is("publish_batch_id", null)
    .gte("work_date", startDate)
    .lte("work_date", endDate)
    .order("created_at", { ascending: true })
    .limit(300);
  if (fallback.error) throw fallback.error;
  return ((fallback.data ?? []) as ChangeRow[]).filter((row) => !isLiveScheduleAction(row.summary));
}

export async function loadPublishReview(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string,
  allowedFacilityIds?: string[] | null,
): Promise<PublishReviewPayload> {
  if (allowedFacilityIds && allowedFacilityIds.length === 0) {
    return { changes: [], locations: [], departments: [], days: [] };
  }
  const [changeRows, shiftResult] = await Promise.all([
    loadUnpublishedChangeRows(supabase, tenantId, startDate, endDate),
    supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id, facility_id, department_id, work_date, start_time, end_time, title, is_published, is_dirty")
      .eq("tenant_id", tenantId)
      .gte("work_date", startDate)
      .lte("work_date", endDate)
      .or("is_dirty.eq.true,is_published.eq.false"),
  ]);
  if (shiftResult.error) throw shiftResult.error;
  const allowedSet = allowedFacilityIds ? new Set(allowedFacilityIds) : null;
  const shifts = ((shiftResult.data ?? []) as ShiftRow[]).filter(
    (row) => !allowedSet || (row.facility_id != null && allowedSet.has(row.facility_id)),
  );
  const shiftById = new Map(shifts.map((shift) => [shift.id, shift]));

  const missingShiftIds = [
    ...new Set(
      changeRows
        .map((row) => row.shift_id)
        .filter((id): id is string => Boolean(id))
        .filter((id) => !shiftById.has(id))
    ),
  ];
  if (missingShiftIds.length) {
    const extra = await supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id, facility_id, department_id, work_date, start_time, end_time, title, is_published, is_dirty")
      .eq("tenant_id", tenantId)
      .in("id", missingShiftIds);
    if (extra.error) throw extra.error;
    for (const shift of (extra.data ?? []) as ShiftRow[]) shiftById.set(shift.id, shift);
  }

  const coveredShiftIds = new Set(changeRows.map((row) => row.shift_id).filter(Boolean));
  const syntheticShifts = shifts.filter((shift) => !coveredShiftIds.has(shift.id));

  const facilityIds = [
    ...new Set(
      [...changeRows.map((row) => row.facility_id), ...shifts.map((shift) => shift.facility_id)].filter(
        (id): id is string => Boolean(id)
      )
    ),
  ];
  const departmentIds = [
    ...new Set(
      [...changeRows.map((row) => row.department_id), ...shifts.map((shift) => shift.department_id)].filter(
        (id): id is string => Boolean(id)
      )
    ),
  ];
  const workerIds = [
    ...new Set(
      [
        ...changeRows.flatMap((row) => [row.worker_id, row.previous_worker_id]),
        ...[...shiftById.values()].map((shift) => shift.worker_id),
      ].filter((id): id is string => Boolean(id))
    ),
  ];
  const names = await loadNameMaps(supabase, tenantId, facilityIds, departmentIds, workerIds);

  const changes: PublishChangeReview[] = changeRows
    .map((row) => {
    const shift = row.shift_id ? shiftById.get(row.shift_id) : undefined;
    const facilityId = row.facility_id ?? shift?.facility_id ?? null;
    if (allowedSet && (!facilityId || !allowedSet.has(facilityId))) return null;
    const departmentId = row.department_id ?? shift?.department_id ?? null;
    const workDate = (row.work_date ?? shift?.work_date ?? null)?.slice(0, 10) ?? null;
    const workerId = row.worker_id ?? (row.change_type === "unassigned" || row.change_type === "removed" || row.change_type === "call_out" ? null : shift?.worker_id) ?? null;
    const previousWorkerId = row.previous_worker_id ?? null;
    const notifyWorkerIds = notifyWorkerIdsForChange({
      changeType: row.change_type,
      workerId,
      previousWorkerId,
      shiftWorkerId: shift?.worker_id ?? null,
    });
    const workerName = workerId ? names.workers.get(workerId) ?? null : null;
    const previousName = previousWorkerId ? names.workers.get(previousWorkerId) ?? null : null;
    const facilityName = facilityId ? names.facilities.get(facilityId) ?? "Location" : "No location";
    const range = formatPublishRange(shift?.start_time, shift?.end_time);
    return {
      id: row.id,
      shiftId: row.shift_id,
      changeType: row.change_type,
      title: shiftTitle(row.change_type, row.summary, shift?.title ?? "", workerName, previousName),
      subtitle: [facilityName, formatPublishDay(workDate), range].filter(Boolean).join(" · "),
      workDate,
      facilityId,
      facilityName,
      departmentId,
      departmentName: departmentId ? names.departments.get(departmentId) ?? "Department" : null,
      notifyCount: notifyWorkerIds.length,
      notifyWorkerIds,
      previousWorkerId,
      synthetic: false,
    };
  })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  for (const shift of syntheticShifts) {
    const notifyWorkerIds = shift.worker_id ? [shift.worker_id] : [];
    const workerName = shift.worker_id ? names.workers.get(shift.worker_id) ?? "Worker" : null;
    const facilityName = shift.facility_id ? names.facilities.get(shift.facility_id) ?? "Location" : "No location";
    changes.push({
      id: `shift:${shift.id}`,
      shiftId: shift.id,
      changeType: shift.worker_id ? "edited" : "added",
      title: shift.worker_id ? `Updated ${shift.title} for ${workerName}` : `Updated open ${shift.title} shift`,
      subtitle: [facilityName, formatPublishDay(shift.work_date), formatPublishRange(shift.start_time, shift.end_time)]
        .filter(Boolean)
        .join(" · "),
      workDate: shift.work_date.slice(0, 10),
      facilityId: shift.facility_id,
      facilityName,
      departmentId: shift.department_id,
      departmentName: shift.department_id ? names.departments.get(shift.department_id) ?? "Department" : null,
      notifyCount: notifyWorkerIds.length,
      notifyWorkerIds,
      previousWorkerId: null,
      synthetic: true,
    });
  }

  const locations = new Map<string, { id: string; name: string; count: number }>();
  const departments = new Map<string, { id: string; name: string; count: number }>();
  const days = new Map<string, { date: string; label: string; count: number }>();
  for (const change of changes) {
    if (change.facilityId) {
      const current = locations.get(change.facilityId) ?? { id: change.facilityId, name: change.facilityName, count: 0 };
      current.count += 1;
      locations.set(change.facilityId, current);
    }
    if (change.departmentId) {
      const current = departments.get(change.departmentId) ?? {
        id: change.departmentId,
        name: change.departmentName ?? "Department",
        count: 0,
      };
      current.count += 1;
      departments.set(change.departmentId, current);
    }
    if (change.workDate) {
      const current = days.get(change.workDate) ?? { date: change.workDate, label: formatPublishDay(change.workDate), count: 0 };
      current.count += 1;
      days.set(change.workDate, current);
    }
  }

  return {
    changes,
    locations: [...locations.values()].sort((a, b) => a.name.localeCompare(b.name)),
    departments: [...departments.values()].sort((a, b) => a.name.localeCompare(b.name)),
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

function resolveScope(input: PublishScheduleInput): { scope: PublishScope; scopeValue: string | null } {
  if (input.scope === "location" || input.scope === "department" || input.scope === "day") {
    return { scope: input.scope, scopeValue: input.scopeValue?.trim() || null };
  }
  if (input.facilityId) return { scope: "location", scopeValue: input.facilityId };
  return { scope: "all", scopeValue: null };
}

export async function publishScheduleChanges(
  supabase: SupabaseClient,
  tenantId: string,
  actorId: string,
  input: PublishScheduleInput
) {
  const review = await loadPublishReview(supabase, tenantId, input.start, input.end, input.allowedFacilityIds);
  const { scope, scopeValue } = resolveScope(input);
  const scoped = review.changes.filter((change) => changeMatchesScope(change, scope, scopeValue));
  const selectedIds = input.changeIds?.length ? new Set(input.changeIds) : null;
  const selected = selectedIds ? review.changes.filter((change) => selectedIds.has(change.id)) : scoped;
  if (!selected.length) {
    throw new Error("Select at least one change to publish.");
  }

  const selectedShiftIds = new Set(selected.map((change) => change.shiftId).filter((id): id is string => Boolean(id)));
  const blockedShiftIds = new Set(
    review.changes
      .filter((change) => change.shiftId && selectedShiftIds.has(change.shiftId) && !selected.some((item) => item.id === change.id))
      .map((change) => change.shiftId as string)
  );
  const publishShiftIds = [...selectedShiftIds].filter((id) => !blockedShiftIds.has(id));

  const notifyPush = input.notifyPush !== false;
  const notifySms = input.notifySms === true;
  const notifyEmail = input.notifyEmail !== false;
  const selectedShiftIdsForNotify = [...selectedShiftIds];
  const currentWorkerByShift = new Map<string, string | null>();
  if (selectedShiftIdsForNotify.length) {
    const current = await supabase
      .from("employee_schedule_shifts")
      .select("id, worker_id")
      .eq("tenant_id", tenantId)
      .in("id", selectedShiftIdsForNotify);
    if (current.error) throw current.error;
    const found = new Set(((current.data ?? []) as Array<{ id: string; worker_id: string | null }>).map((row) => row.id));
    const missing = selected.filter((change) => change.shiftId && !found.has(change.shiftId) && change.changeType !== "removed");
    if (missing.length) {
      throw new Error("Some selected changes are no longer valid because the shift was deleted.");
    }
    for (const row of (current.data ?? []) as Array<{ id: string; worker_id: string | null }>) {
      currentWorkerByShift.set(row.id, row.worker_id);
    }
  }

  const previousWorkerByShift = new Map<string, string | null>();
  for (const change of selected) {
    if (!change.shiftId || previousWorkerByShift.has(change.shiftId)) continue;
    if (change.previousWorkerId) {
      previousWorkerByShift.set(change.shiftId, change.previousWorkerId);
      continue;
    }
    // No recorded previous worker: an assignment from open started unassigned.
    const startedOpen = selected.some(
      (item) => item.shiftId === change.shiftId && (item.changeType === "assigned" || item.changeType === "added")
    );
    previousWorkerByShift.set(
      change.shiftId,
      startedOpen ? null : (currentWorkerByShift.get(change.shiftId) ?? null)
    );
  }

  const notifyWorkerIds = collapsePublishNotifications(selected, currentWorkerByShift, previousWorkerByShift);

  const { data: batch, error: batchError } = await supabase
    .from("schedule_publish_batches")
    .insert({
      tenant_id: tenantId,
      scope,
      scope_value: scopeValue,
      change_count: selected.length,
      people_notified: 0,
      notify_push: notifyPush,
      notify_sms: notifySms,
      notify_email: notifyEmail,
      published_by: actorId,
    })
    .select("id")
    .single();
  if (batchError) throw batchError;

  if (publishShiftIds.length) {
    const { error: updateError } = await supabase
      .from("employee_schedule_shifts")
      .update({ is_published: true, is_dirty: false })
      .eq("tenant_id", tenantId)
      .in("id", publishShiftIds);
    if (updateError) throw updateError;

    try {
      await syncClientApprovalsOnPublish(supabase, tenantId, publishShiftIds);
    } catch (syncError) {
      if (!isMissingColumnError(syncError)) {
        console.warn("[schedule-publish] client approval sync skipped:", syncError);
      }
    }
  }

  const realChangeIds = selected.filter((change) => !change.synthetic).map((change) => change.id);
  if (realChangeIds.length) {
    const { error: changeError } = await supabase
      .from("schedule_changes")
      .update({ publish_batch_id: batch.id })
      .eq("tenant_id", tenantId)
      .is("publish_batch_id", null)
      .in("id", realChangeIds);
    if (changeError) throw changeError;
  }

  let delivery: PublishNotifyResult = {
    peopleNotified: 0,
    email: { sent: 0, skipped: 0, failed: 0 },
    sms: { sent: 0, skipped: 0, failed: 0 },
    push: { sent: 0, skipped: 0, failed: 0 },
  };
  if (notifyWorkerIds.length && (notifyPush || notifySms || notifyEmail)) {
    delivery = await notifyPublishedScheduleWorkers(supabase, {
      tenantId,
      workerIds: notifyWorkerIds,
      changes: selected.filter((change) => change.notifyCount > 0),
      channels: { push: notifyPush, sms: notifySms, email: notifyEmail },
    });
  }

  const { error: notifiedError } = await supabase
    .from("schedule_publish_batches")
    .update({ people_notified: delivery.peopleNotified })
    .eq("tenant_id", tenantId)
    .eq("id", batch.id);
  if (notifiedError) throw notifiedError;

  return {
    batchId: batch.id,
    changeCount: selected.length,
    publishedShiftCount: publishShiftIds.length,
    heldShiftCount: blockedShiftIds.size,
    peopleNotified: delivery.peopleNotified,
    delivery,
  };
}

export async function listUnpublishedChanges(
  supabase: SupabaseClient,
  tenantId: string,
  startDate: string,
  endDate: string
) {
  const review = await loadPublishReview(supabase, tenantId, startDate, endDate);
  return review.changes;
}
