import type { SupabaseClient } from "@supabase/supabase-js";
import {
  type EmployeeScheduleShift,
  type OpenShiftPickupRule,
  type OpenShiftState,
  type ScheduleOpenShiftMeta,
  type ScheduleShiftClaim,
  type ScheduleShiftOffer,
  type ShiftClaimStatus,
  type ShiftOfferMode,
  type ShiftOfferStatus,
} from "@/lib/scheduling/employee-schedule";
import {
  evaluateWorkerEligibilityForShift,
  isSchedulingRelationMissing,
  loadTenantSchedulingEligibilityData,
} from "@/lib/scheduling/eligibility-service";
import {
  assertNoWorkerShiftOverlap,
  loadEmployeeScheduleWeek,
  recordScheduleChange,
} from "@/lib/scheduling/employee-schedule-service";
import { loadTenantSchedulingRules } from "@/lib/scheduling/scheduling-rules";
import {
  mapOpenShiftRow,
  type OpenShiftDbRow,
} from "@/lib/scheduling/open-shifts-loader";
import { rankWorkersForShift, type MatchOffRecord } from "@/lib/scheduling/schedule-match";
import { notifyWorkersMultiChannel, WORKER_SCHEDULE_PORTAL_LINK } from "@/lib/scheduling/schedule-notifications";
import {
  isFacilityAllowedByScope,
  loadShiftFacilityMap,
  type ScheduleLocationScope,
} from "@/lib/scheduling/schedule-manager-scope";

type ShiftClaimRow = {
  id: string;
  open_shift_id: string | null;
  shift_id: string;
  worker_id: string;
  status: ShiftClaimStatus;
  note: string | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
};

type ShiftOfferRow = {
  id: string;
  shift_id: string;
  worker_id: string;
  offer_batch_id: string;
  mode: ShiftOfferMode;
  status: ShiftOfferStatus;
  message: string | null;
  expires_at: string | null;
  responded_at: string | null;
  created_at: string;
};

export async function postOrUpdateOpenShift(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  input: {
    shiftId: string;
    pickupRule?: OpenShiftPickupRule;
    incentiveAmount?: number | null;
    incentiveLabel?: string | null;
    claimDeadline?: string | null;
    state?: "draft" | "posted";
    notes?: string | null;
  },
): Promise<ScheduleOpenShiftMeta> {
  const { data: shiftRow, error: shiftErr } = await supabase
    .from("employee_schedule_shifts")
    .select("id, worker_id, title, facility_id, department_id, work_date, status, group_id")
    .eq("tenant_id", tenantId)
    .eq("id", input.shiftId)
    .maybeSingle();

  if (shiftErr) throw shiftErr;
  if (!shiftRow) throw new Error("Shift not found.");

  const state: OpenShiftState = input.state === "draft" ? "draft" : "posted";
  const pickupRule: OpenShiftPickupRule =
    input.pickupRule === "auto_confirm" ? "auto_confirm" : "approval";
  const incentiveAmount =
    typeof input.incentiveAmount === "number" && Number.isFinite(input.incentiveAmount) && input.incentiveAmount >= 0
      ? Math.round(input.incentiveAmount * 100) / 100
      : null;
  const incentiveLabel = input.incentiveLabel?.trim()
    ? input.incentiveLabel.trim().slice(0, 80)
    : incentiveAmount != null && incentiveAmount > 0
      ? `+$${incentiveAmount}/hr`
      : null;
  const claimDeadline = input.claimDeadline?.trim() ? input.claimDeadline.trim() : null;
  const nowIso = new Date().toISOString();

  if (shiftRow.worker_id || shiftRow.status !== "open") {
    const { error: updateShiftErr } = await supabase
      .from("employee_schedule_shifts")
      .update({
        worker_id: null,
        status: "open",
        confirmed_at: null,
        confirmation_requested_at: null,
        callout_by: null,
        callout_at: null,
        callout_reason: null,
        is_dirty: true,
        is_published: false,
      })
      .eq("tenant_id", tenantId)
      .eq("id", input.shiftId);
    if (updateShiftErr) throw updateShiftErr;
  }

  const existing = await supabase
    .from("schedule_open_shifts")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("shift_id", input.shiftId)
    .maybeSingle();
  if (existing.error) {
    if (isSchedulingRelationMissing(existing.error)) {
      throw new Error("Open shifts table is not migrated on this database yet.");
    }
    throw existing.error;
  }

  const payload = {
    tenant_id: tenantId,
    shift_id: input.shiftId,
    group_id: shiftRow.group_id ?? null,
    pickup_rule: pickupRule,
    incentive_amount: incentiveAmount,
    incentive_label: incentiveLabel,
    claim_deadline: claimDeadline,
    state,
    posted_by: userId,
    posted_at: state === "posted" ? nowIso : null,
    closed_at: null,
    notes: input.notes?.trim() || null,
  };

  const res = existing.data?.id
    ? await supabase
        .from("schedule_open_shifts")
        .update(payload)
        .eq("tenant_id", tenantId)
        .eq("id", existing.data.id)
        .select(
          "id, shift_id, group_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notified_worker_ids, notified_at, posted_at, closed_at, notes",
        )
        .single()
    : await supabase
        .from("schedule_open_shifts")
        .insert(payload)
        .select(
          "id, shift_id, group_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notified_worker_ids, notified_at, posted_at, closed_at, notes",
        )
        .single();

  if (res.error) throw res.error;

  if (state === "draft" || shiftRow.worker_id) {
    await recordScheduleChange(supabase, tenantId, {
      shiftId: input.shiftId,
      changeType: state === "draft" ? "edited" : "unassigned",
      summary:
        state === "draft"
          ? `Saved ${shiftRow.title} as draft open shift`
          : `Unassigned ${shiftRow.title} and posted it as an open shift`,
      facilityId: shiftRow.facility_id,
      departmentId: shiftRow.department_id,
      workDate: shiftRow.work_date,
      previousWorkerId: shiftRow.worker_id ?? null,
    });
  }

  return mapOpenShiftRow(res.data as OpenShiftDbRow);
}

export async function transitionOpenShiftState(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string,
  action: "close" | "reopen" | "expire",
): Promise<ScheduleOpenShiftMeta | null> {
  const existing = await supabase
    .from("schedule_open_shifts")
    .select("id, state")
    .eq("tenant_id", tenantId)
    .eq("shift_id", shiftId)
    .maybeSingle();

  if (existing.error) {
    if (isSchedulingRelationMissing(existing.error)) return null;
    throw existing.error;
  }
  if (!existing.data?.id) {
    if (action === "reopen") {
      return postOrUpdateOpenShift(supabase, tenantId, "", { shiftId, state: "posted" });
    }
    return null;
  }

  const nowIso = new Date().toISOString();
  const nextState: OpenShiftState =
    action === "reopen" ? "posted" : action === "close" ? "filled" : "expired";

  if (action === "close" || action === "expire") {
    await supabase
      .from("schedule_shift_claims")
      .update({ status: "declined", decision_note: `Open shift ${nextState}`, decided_at: nowIso })
      .eq("tenant_id", tenantId)
      .eq("shift_id", shiftId)
      .eq("status", "pending");
  }

  const { data, error } = await supabase
    .from("schedule_open_shifts")
    .update({
      state: nextState,
      closed_at: action === "reopen" ? null : nowIso,
    })
    .eq("tenant_id", tenantId)
    .eq("id", existing.data.id)
    .select(
      "id, shift_id, group_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notified_worker_ids, notified_at, posted_at, closed_at, notes",
    )
    .single();
  if (error) throw error;
  return mapOpenShiftRow(data as OpenShiftDbRow);
}

async function loadShiftRankingContext(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string,
): Promise<{
  shift: EmployeeScheduleShift;
  ranked: ReturnType<typeof rankWorkersForShift>;
}> {
  const { data: rawShift, error: rawErr } = await supabase
    .from("employee_schedule_shifts")
    .select("id, work_date")
    .eq("tenant_id", tenantId)
    .eq("id", shiftId)
    .maybeSingle();
  if (rawErr) throw rawErr;
  if (!rawShift) throw new Error("Shift not found.");

  const workDate = String(rawShift.work_date).slice(0, 10);
  const week = await loadEmployeeScheduleWeek(supabase, tenantId, workDate, workDate, null, "full");
  const shift = week.shifts.find((s) => s.id === shiftId);
  if (!shift) throw new Error("Shift not found.");

  let facilityClientId: string | null = null;
  if (shift.facilityId) {
    const { data: fac } = await supabase
      .from("facility")
      .select("client_id")
      .eq("tenant_id", tenantId)
      .eq("id", shift.facilityId)
      .maybeSingle();
    facilityClientId = (fac as { client_id?: string | null } | null)?.client_id ?? null;
  }

  const { data: offRows, error: offErr } = await supabase
    .from("worker_time_off")
    .select("id, worker_id, off_type, start_date, end_date, all_day, start_time, end_time")
    .eq("tenant_id", tenantId)
    .lte("start_date", workDate)
    .gte("end_date", workDate);
  const resolvedOffRows =
    offErr && /all_day|start_time|end_time|does not exist|schema cache/i.test(String(offErr.message ?? ""))
      ? (
          await supabase
            .from("worker_time_off")
            .select("id, worker_id, off_type, start_date, end_date")
            .eq("tenant_id", tenantId)
            .lte("start_date", workDate)
            .gte("end_date", workDate)
        ).data
      : offRows;

  const offRecords: MatchOffRecord[] = ((resolvedOffRows ?? []) as Array<{
    id: string;
    worker_id: string;
    off_type: string | null;
    start_date: string;
    end_date: string;
    all_day?: boolean | null;
    start_time?: string | null;
    end_time?: string | null;
  }>).map((r) => ({
    id: r.id,
    workerId: r.worker_id,
    offType: r.off_type ?? undefined,
    startDate: r.start_date,
    endDate: r.end_date,
    allDay: r.all_day !== false,
    startTime: r.start_time ? String(r.start_time).slice(0, 5) : null,
    endTime: r.end_time ? String(r.end_time).slice(0, 5) : null,
  }));

  const isSmbRes = await supabase
    .from("tenant_product_editions")
    .select("edition_key")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  const isSmb = String((isSmbRes.data as { edition_key?: string } | null)?.edition_key ?? "").toLowerCase() === "smb";

  const rules = await loadTenantSchedulingRules(supabase, tenantId).catch(() => null);
  const ranked = rankWorkersForShift({
    shift,
    employees: week.employees,
    shifts: week.shifts,
    offRecords,
    availability: week.availability ?? [],
    isSmb,
    facilityClientId,
    requiredCredentials: week.positionRequiredCredentials ?? [],
    requireApprovedCredentials: rules?.requireApprovedCredentials !== false,
    availabilityFeedsAutoFill: rules?.availabilityFeedsAutoFill !== false,
  });

  return { shift, ranked };
}

export async function previewEligibleWorkersForShift(
  supabase: SupabaseClient,
  tenantId: string,
  shiftId: string,
) {
  const { shift, ranked } = await loadShiftRankingContext(supabase, tenantId, shiftId);
  const eligible = ranked.filter((m) => m.eligibleToNotify);
  const excluded = {
    onTimeOff: ranked.filter((m) => m.onTimeOff).length,
    conflict: ranked.filter((m) => Boolean(m.conflict)).length,
    missingQualification: ranked.filter((m) => !m.qualificationOk).length,
    missingCredential: ranked.filter((m) => !m.credentialOk).length,
    roleMismatch: ranked.filter((m) => !m.roleMatches).length,
  };

  return {
    shift,
    eligibleWorkers: eligible.map((m) => ({
      workerId: m.employee.id,
      name: m.employee.name,
      jobRole: m.employee.jobRole,
      score: m.score,
      weeklyHours: m.weeklyHours,
      projectedOvertime: m.projectedOvertime,
      qualificationLabel: m.qualificationLabel,
      credentialLabel: m.credentialLabel,
      summaryLine: m.summaryLine,
    })),
    excluded,
  };
}

export async function notifyEligibleForOpenShift(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  shiftId: string,
  explicitWorkerIds?: string[],
): Promise<{ notifiedCount: number; openShift: ScheduleOpenShiftMeta }> {
  const preview = await previewEligibleWorkersForShift(supabase, tenantId, shiftId);
  const targetWorkerIds =
    explicitWorkerIds && explicitWorkerIds.length > 0
      ? explicitWorkerIds
      : preview.eligibleWorkers.map((w) => w.workerId);

  const nowIso = new Date().toISOString();
  const existing = await supabase
    .from("schedule_open_shifts")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("shift_id", shiftId)
    .maybeSingle();

  if (existing.error) {
    if (isSchedulingRelationMissing(existing.error)) {
      throw new Error("Open shifts table is not migrated on this database yet.");
    }
    throw existing.error;
  }

  const upsertPayload = {
    tenant_id: tenantId,
    shift_id: shiftId,
    group_id: preview.shift.groupId ?? null,
    state: "notified" as const,
    notified_worker_ids: targetWorkerIds,
    notified_at: nowIso,
    posted_by: userId,
    posted_at: nowIso,
  };

  const res = existing.data?.id
    ? await supabase
        .from("schedule_open_shifts")
        .update(upsertPayload)
        .eq("tenant_id", tenantId)
        .eq("id", existing.data.id)
        .select(
          "id, shift_id, group_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notified_worker_ids, notified_at, posted_at, closed_at, notes",
        )
        .single()
    : await supabase
        .from("schedule_open_shifts")
        .insert(upsertPayload)
        .select(
          "id, shift_id, group_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notified_worker_ids, notified_at, posted_at, closed_at, notes",
        )
        .single();

  if (res.error) throw res.error;

  if (targetWorkerIds.length > 0) {
    const s = preview.shift;
    const when = `${s.workDate.slice(0, 10)} ${String(s.startTime).slice(0, 5)}–${String(s.endTime).slice(0, 5)}`;
    await notifyWorkersMultiChannel(supabase, {
      tenantId,
      employmentWorkerIds: targetWorkerIds,
      type: "open_shift_available",
      title: `Open ${s.title} shift available`,
      body: `${when} · ${s.facility || "Available shift"}. Open your schedule to claim.`,
      link: WORKER_SCHEDULE_PORTAL_LINK,
    });
  }

  return {
    notifiedCount: targetWorkerIds.length,
    openShift: mapOpenShiftRow(res.data as OpenShiftDbRow),
  };
}

export async function createShiftOffers(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  input: {
    shiftId: string;
    mode: ShiftOfferMode;
    workerIds?: string[];
    message?: string | null;
    expiresInHours?: number;
  },
): Promise<{ sentCount: number; offers: ScheduleShiftOffer[] }> {
  const { shift, ranked } = await loadShiftRankingContext(supabase, tenantId, input.shiftId);
  let targetMatches = ranked.filter((m) => m.eligibleToNotify);
  if (targetMatches.length === 0) {
    targetMatches = ranked.filter((m) => !m.blocked);
  }

  let selectedIds: string[];
  if (input.mode === "direct" && input.workerIds?.length) {
    selectedIds = Array.from(new Set(input.workerIds));
  } else if (input.mode === "top_3") {
    selectedIds = targetMatches.slice(0, 3).map((m) => m.employee.id);
  } else {
    selectedIds = targetMatches.map((m) => m.employee.id);
  }

  if (selectedIds.length === 0) {
    throw new Error("No eligible workers available to receive an offer for this shift.");
  }

  const batchId = crypto.randomUUID();
  const expiresHours =
    typeof input.expiresInHours === "number" && input.expiresInHours > 0
      ? Math.min(168, input.expiresInHours)
      : 12;
  const expiresAt = new Date(Date.now() + expiresHours * 3600_000).toISOString();

  // Withdraw previous active offers for the same shift+workers before creating fresh batch
  await supabase
    .from("schedule_shift_offers")
    .update({ status: "withdrawn" })
    .eq("tenant_id", tenantId)
    .eq("shift_id", input.shiftId)
    .eq("status", "sent");

  const rows = selectedIds.map((workerId) => ({
    tenant_id: tenantId,
    shift_id: input.shiftId,
    worker_id: workerId,
    offer_batch_id: batchId,
    mode: input.mode,
    status: "sent" as const,
    message: input.message?.trim() || null,
    expires_at: expiresAt,
    offered_by: userId,
  }));

  const insertRes = await supabase
    .from("schedule_shift_offers")
    .insert(rows)
    .select("id, shift_id, worker_id, offer_batch_id, mode, status, message, expires_at, responded_at, created_at");

  if (insertRes.error) {
    if (isSchedulingRelationMissing(insertRes.error)) {
      throw new Error("Shift offers table is not migrated on this database yet.");
    }
    throw insertRes.error;
  }

  await supabase
    .from("employee_schedule_shifts")
    .update({
      worker_id: null,
      status: "offered",
      is_dirty: true,
      is_published: false,
    })
    .eq("tenant_id", tenantId)
    .eq("id", input.shiftId);

  const workerNamesById = new Map(ranked.map((r) => [r.employee.id, r.employee.name]));
  const offers: ScheduleShiftOffer[] = ((insertRes.data ?? []) as ShiftOfferRow[]).map((row) => ({
    id: row.id,
    shiftId: row.shift_id,
    workerId: row.worker_id,
    workerName: workerNamesById.get(row.worker_id) ?? "Worker",
    offerBatchId: row.offer_batch_id,
    mode: row.mode,
    status: row.status,
    message: row.message,
    expiresAt: row.expires_at,
    respondedAt: row.responded_at,
    createdAt: row.created_at,
  }));

  await recordScheduleChange(supabase, tenantId, {
    shiftId: input.shiftId,
    changeType: "edited",
    summary: `Offered ${shift.title} shift to ${offers.length} worker${offers.length === 1 ? "" : "s"} (${input.mode === "top_3" ? "Top 3 matches" : input.mode === "team" ? "Eligible team" : "Direct"})`,
    facilityId: shift.facilityId,
    departmentId: shift.departmentId,
    workDate: shift.workDate,
  });

  const offerWhen = `${shift.workDate.slice(0, 10)} ${String(shift.startTime).slice(0, 5)}–${String(shift.endTime).slice(0, 5)}`;
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    employmentWorkerIds: selectedIds,
    type: "shift_offer_sent",
    title: `Shift offer: ${shift.title}`,
    body: `${offerWhen} · ${shift.facility || "Assigned location"}${input.message?.trim() ? ` — ${input.message.trim()}` : ""}`,
    link: WORKER_SCHEDULE_PORTAL_LINK,
  });

  return { sentCount: offers.length, offers };
}

export async function listPendingShiftClaims(
  supabase: SupabaseClient,
  tenantId: string,
  managerScope?: ScheduleLocationScope,
): Promise<ScheduleShiftClaim[]> {
  if (managerScope?.isScoped && managerScope.facilityIds.length === 0) {
    return [];
  }
  const { data, error } = await supabase
    .from("schedule_shift_claims")
    .select("id, open_shift_id, shift_id, worker_id, status, note, decision_note, decided_at, created_at")
    .eq("tenant_id", tenantId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });

  if (error) {
    if (isSchedulingRelationMissing(error)) return [];
    throw error;
  }
  let rows = (data ?? []) as ShiftClaimRow[];
  if (managerScope?.isScoped && rows.length > 0) {
    const shiftFacilityMap = await loadShiftFacilityMap(
      supabase,
      tenantId,
      rows.map((r) => r.shift_id),
    );
    rows = rows.filter((row) => isFacilityAllowedByScope(managerScope, shiftFacilityMap.get(row.shift_id)));
  }
  const workerIds = [...new Set(rows.map((r) => r.worker_id))];
  const names = new Map<string, string>();
  if (workerIds.length) {
    const { data: workers } = await supabase
      .from("workers")
      .select("id, first_name, last_name")
      .eq("tenant_id", tenantId)
      .in("id", workerIds);
    for (const w of (workers ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
      const n = `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim();
      if (n) names.set(w.id, n);
    }
  }
  return rows.map((row) => ({
    id: row.id,
    openShiftId: row.open_shift_id,
    shiftId: row.shift_id,
    workerId: row.worker_id,
    workerName: names.get(row.worker_id) ?? "Worker",
    status: row.status,
    note: row.note,
    decisionNote: row.decision_note,
    decidedAt: row.decided_at,
    createdAt: row.created_at,
  }));
}

export async function reviewShiftClaim(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  claimId: string,
  decision: "approved" | "declined",
  decisionNote?: string | null,
): Promise<{ claimId: string; status: ShiftClaimStatus; shiftId: string; workerId: string }> {
  const { data: claim, error: claimErr } = await supabase
    .from("schedule_shift_claims")
    .select("id, open_shift_id, shift_id, worker_id, status")
    .eq("tenant_id", tenantId)
    .eq("id", claimId)
    .maybeSingle();

  if (claimErr) {
    if (isSchedulingRelationMissing(claimErr)) {
      throw new Error("Shift claims table is not migrated on this database yet.");
    }
    throw claimErr;
  }
  if (!claim) throw new Error("Shift claim not found.");
  if (claim.status !== "pending") {
    throw new Error("This claim has already been reviewed.");
  }

  const nowIso = new Date().toISOString();
  const cleanNote = decisionNote?.trim() || null;

  if (decision === "declined") {
    const { error: decErr } = await supabase
      .from("schedule_shift_claims")
      .update({
        status: "declined",
        decision_note: cleanNote,
        decided_by: userId,
        decided_at: nowIso,
      })
      .eq("tenant_id", tenantId)
      .eq("id", claimId);
    if (decErr) throw decErr;

    await notifyWorkersMultiChannel(supabase, {
      tenantId,
      employmentWorkerIds: [claim.worker_id],
      type: "shift_claim_declined",
      title: "Open shift claim declined",
      body: `Your claim for this open shift was declined${cleanNote ? `: ${cleanNote}` : "."}`,
      link: WORKER_SCHEDULE_PORTAL_LINK,
    });

    return { claimId, status: "declined", shiftId: claim.shift_id, workerId: claim.worker_id };
  }

  const { data: shiftRow, error: shiftErr } = await supabase
    .from("employee_schedule_shifts")
    .select("id, title, facility_id, department_id, work_date, start_time, end_time, rate_per_hour, notes, worker_id")
    .eq("tenant_id", tenantId)
    .eq("id", claim.shift_id)
    .maybeSingle();

  if (shiftErr) throw shiftErr;
  if (!shiftRow) throw new Error("Associated shift not found.");
  if (shiftRow.worker_id) {
    throw new Error("This shift has already been assigned to another worker.");
  }

  await assertNoWorkerShiftOverlap(
    supabase,
    tenantId,
    {
      workerId: claim.worker_id,
      facilityId: shiftRow.facility_id,
      departmentId: shiftRow.department_id,
      workDate: String(shiftRow.work_date).slice(0, 10),
      startTime: String(shiftRow.start_time),
      endTime: String(shiftRow.end_time),
      title: String(shiftRow.title),
      ratePerHour: shiftRow.rate_per_hour == null ? null : Number(shiftRow.rate_per_hour),
      notes: shiftRow.notes,
    },
    claim.shift_id,
  );

  const openRes = await supabase
    .from("schedule_open_shifts")
    .select("pickup_rule")
    .eq("tenant_id", tenantId)
    .eq("shift_id", claim.shift_id)
    .maybeSingle();

  const pickupRule =
    (openRes.data as { pickup_rule?: OpenShiftPickupRule } | null)?.pickup_rule ?? "approval";
  const nextShiftStatus = pickupRule === "auto_confirm" ? "confirmed" : "unconfirmed";

  const { error: assignErr } = await supabase
    .from("employee_schedule_shifts")
    .update({
      worker_id: claim.worker_id,
      status: nextShiftStatus,
      confirmed_at: nextShiftStatus === "confirmed" ? nowIso : null,
      callout_by: null,
      callout_at: null,
      callout_reason: null,
      is_dirty: true,
      is_published: false,
    })
    .eq("tenant_id", tenantId)
    .eq("id", claim.shift_id);
  if (assignErr) throw assignErr;

  const { error: approveErr } = await supabase
    .from("schedule_shift_claims")
    .update({
      status: "approved",
      decision_note: cleanNote,
      decided_by: userId,
      decided_at: nowIso,
    })
    .eq("tenant_id", tenantId)
    .eq("id", claimId);
  if (approveErr) throw approveErr;

  await supabase
    .from("schedule_shift_claims")
    .update({
      status: "declined",
      decision_note: "Shift filled by another claim",
      decided_by: userId,
      decided_at: nowIso,
    })
    .eq("tenant_id", tenantId)
    .eq("shift_id", claim.shift_id)
    .eq("status", "pending")
    .neq("id", claimId);

  await supabase
    .from("schedule_open_shifts")
    .update({ state: "filled", closed_at: nowIso })
    .eq("tenant_id", tenantId)
    .eq("shift_id", claim.shift_id);

  await supabase
    .from("schedule_shift_offers")
    .update({ status: "withdrawn" })
    .eq("tenant_id", tenantId)
    .eq("shift_id", claim.shift_id)
    .eq("status", "sent");

  await recordScheduleChange(supabase, tenantId, {
    shiftId: claim.shift_id,
    changeType: "assigned",
    summary: `Approved shift claim for ${shiftRow.title}`,
    facilityId: shiftRow.facility_id,
    departmentId: shiftRow.department_id,
    workDate: shiftRow.work_date,
    workerId: claim.worker_id,
  });

  const claimWhen = `${String(shiftRow.work_date).slice(0, 10)} ${String(shiftRow.start_time).slice(0, 5)}–${String(shiftRow.end_time).slice(0, 5)}`;
  await notifyWorkersMultiChannel(supabase, {
    tenantId,
    employmentWorkerIds: [claim.worker_id],
    type: "shift_claim_approved",
    title: `Shift claim approved: ${shiftRow.title}`,
    body: `You are scheduled for ${shiftRow.title} on ${claimWhen}.`,
    link: WORKER_SCHEDULE_PORTAL_LINK,
  });

  return { claimId, status: "approved", shiftId: claim.shift_id, workerId: claim.worker_id };
}

export async function approveAllPendingShiftClaims(
  supabase: SupabaseClient,
  tenantId: string,
  userId: string,
  managerScope?: ScheduleLocationScope,
): Promise<{ approvedCount: number; skippedCount: number; errors: string[] }> {
  const pending = await listPendingShiftClaims(supabase, tenantId, managerScope);
  const handledShifts = new Set<string>();
  let approvedCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const claim of pending) {
    if (handledShifts.has(claim.shiftId)) {
      continue;
    }
    try {
      await reviewShiftClaim(supabase, tenantId, userId, claim.id, "approved");
      handledShifts.add(claim.shiftId);
      approvedCount += 1;
    } catch (err) {
      skippedCount += 1;
      errors.push(err instanceof Error ? err.message : "Could not approve claim.");
    }
  }

  return { approvedCount, skippedCount, errors };
}

export async function submitWorkerShiftClaim(
  supabase: SupabaseClient,
  tenantId: string,
  workerId: string,
  shiftId: string,
  note?: string | null,
): Promise<{ claimId: string; status: ShiftClaimStatus; autoConfirmed: boolean }> {
  const { data: shiftRow, error: shiftErr } = await supabase
    .from("employee_schedule_shifts")
    .select("id, worker_id, title, facility_id, department_id, work_date, start_time, end_time, rate_per_hour, notes")
    .eq("tenant_id", tenantId)
    .eq("id", shiftId)
    .maybeSingle();

  if (shiftErr) throw shiftErr;
  if (!shiftRow) throw new Error("Shift not found.");
  if (shiftRow.worker_id) throw new Error("This shift has already been filled.");

  await assertNoWorkerShiftOverlap(
    supabase,
    tenantId,
    {
      workerId,
      facilityId: shiftRow.facility_id,
      departmentId: shiftRow.department_id,
      workDate: String(shiftRow.work_date).slice(0, 10),
      startTime: String(shiftRow.start_time),
      endTime: String(shiftRow.end_time),
      title: String(shiftRow.title),
      ratePerHour: shiftRow.rate_per_hour == null ? null : Number(shiftRow.rate_per_hour),
      notes: shiftRow.notes,
    },
    shiftId,
  );

  const openRes = await supabase
    .from("schedule_open_shifts")
    .select("id, pickup_rule, state, claim_deadline")
    .eq("tenant_id", tenantId)
    .eq("shift_id", shiftId)
    .maybeSingle();
  if (openRes.error && !isSchedulingRelationMissing(openRes.error)) throw openRes.error;
  if (openRes.error && isSchedulingRelationMissing(openRes.error)) {
    throw new Error("Open shifts table is not migrated on this database yet.");
  }

  const openMeta = openRes.data as {
    id: string;
    pickup_rule: OpenShiftPickupRule;
    state: OpenShiftState;
    claim_deadline: string | null;
  } | null;

  if (openMeta?.claim_deadline && new Date(openMeta.claim_deadline).getTime() < Date.now()) {
    throw new Error("The claim deadline for this open shift has passed.");
  }
  if (openMeta && (openMeta.state === "expired" || openMeta.state === "filled")) {
    throw new Error("This open shift is no longer open for claims.");
  }

  // Verify credentials and clearance/training eligibility if required
  let isSmb = false;
  try {
    const { loadTenantFeatures } = await import("@/lib/tenant/edition-features");
    const feat = await loadTenantFeatures(supabase, tenantId);
    isSmb = feat.edition === "smb";
  } catch {
    isSmb = false;
  }
  const [eligibilityData, facRes] = await Promise.all([
    loadTenantSchedulingEligibilityData(supabase, tenantId),
    shiftRow.facility_id
      ? supabase.from("facility").select("client_id").eq("tenant_id", tenantId).eq("id", shiftRow.facility_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const facilityClientId = (facRes.data as { client_id?: string | null } | null)?.client_id ?? null;
  const configuredTargetHasClearances = eligibilityData.qualifications.some((q) =>
    isSmb ? Boolean(shiftRow.facility_id && q.facilityId === shiftRow.facility_id) : Boolean(facilityClientId && q.clientId === facilityClientId),
  );
  const claimRules = await loadTenantSchedulingRules(supabase, tenantId).catch(() => null);
  const evalResult = evaluateWorkerEligibilityForShift({
    employee: {
      id: workerId,
      qualifications: eligibilityData.qualificationsByWorkerId.get(workerId),
      credentials: eligibilityData.credentialsByWorkerId.get(workerId),
    },
    shift: {
      title: String(shiftRow.title),
      facilityId: shiftRow.facility_id,
    },
    isSmb,
    facilityClientId,
    requiredCredentials: eligibilityData.requiredCredentials,
    configuredTargetHasClearances,
    requireApprovedCredentials: claimRules?.requireApprovedCredentials !== false,
  });
  if (!evalResult.qualificationOk) {
    throw new Error(`Cannot claim shift: ${evalResult.qualificationLabel}`);
  }
  if (!evalResult.credentialOk) {
    throw new Error(`Cannot claim shift: ${evalResult.credentialLabel}`);
  }

  const nowIso = new Date().toISOString();
  const isAuto = openMeta?.pickup_rule === "auto_confirm";

  const { data: inserted, error: insErr } = await supabase
    .from("schedule_shift_claims")
    .insert({
      tenant_id: tenantId,
      open_shift_id: openMeta?.id ?? null,
      shift_id: shiftId,
      worker_id: workerId,
      status: isAuto ? "approved" : "pending",
      note: note?.trim() || null,
      decided_at: isAuto ? nowIso : null,
      decision_note: isAuto ? "Auto-confirmed per open shift rule" : null,
    })
    .select("id, status")
    .single();
  if (insErr) throw insErr;

  if (isAuto) {
    await supabase
      .from("employee_schedule_shifts")
      .update({
        worker_id: workerId,
        status: "confirmed",
        confirmed_at: nowIso,
        is_dirty: false,
        is_published: true,
      })
      .eq("tenant_id", tenantId)
      .eq("id", shiftId);
    if (openMeta?.id) {
      await supabase
        .from("schedule_open_shifts")
        .update({ state: "filled", closed_at: nowIso })
        .eq("tenant_id", tenantId)
        .eq("id", openMeta.id);
    }
  } else if (openMeta?.id) {
    await supabase
      .from("schedule_open_shifts")
      .update({ state: "claimed" })
      .eq("tenant_id", tenantId)
      .eq("id", openMeta.id);
  }

  return {
    claimId: String(inserted.id),
    status: inserted.status as ShiftClaimStatus,
    autoConfirmed: isAuto,
  };
}

export type WorkerOpenShiftCard = {
  id: string;
  shift_id: string;
  pickup_rule: OpenShiftPickupRule;
  incentive_amount: number | null;
  incentive_label: string | null;
  claim_deadline: string | null;
  state: OpenShiftState;
  notes: string | null;
  eligible: boolean;
  ineligibleReasons: string[];
  myClaimStatus: ShiftClaimStatus | null;
  facilityName: string | null;
  departmentName: string | null;
  clientName: string | null;
  clientApprovalRequired: boolean;
  employee_schedule_shifts: {
    id: string;
    work_date: string;
    start_time: string;
    end_time: string;
    title: string;
    facility_id: string | null;
    department_id: string | null;
    rate_per_hour: number | null;
    worker_id: string | null;
    notes: string | null;
  };
};

export type WorkerOfferCard = {
  id: string;
  shift_id: string;
  mode: ShiftOfferMode;
  status: ShiftOfferStatus;
  message: string | null;
  expires_at: string | null;
  created_at: string;
  facilityName: string | null;
  departmentName: string | null;
  clientName: string | null;
  clientApprovalRequired: boolean;
  employee_schedule_shifts: {
    id: string;
    work_date: string;
    start_time: string;
    end_time: string;
    title: string;
    facility_id: string | null;
    department_id: string | null;
    rate_per_hour: number | null;
  };
};

/**
 * Loads open shifts (with per-shift eligibility and ineligible reasons), direct shift offers,
 * and claim statuses for a worker in the Applicant/Worker Portal.
 */
export async function listWorkerOpenShiftsAndOffers(
  supabase: SupabaseClient,
  tenantId: string,
  employmentWorkerId: string,
  todayDate: string,
): Promise<{
  edition: "smb" | "staffing";
  openShifts: WorkerOpenShiftCard[];
  offers: WorkerOfferCard[];
  claims: Array<{ id: string; shift_id: string; status: ShiftClaimStatus; note: string | null; decision_note: string | null; created_at: string }>;
}> {
  let edition: "smb" | "staffing" = "smb";
  try {
    const { loadTenantFeatures } = await import("@/lib/tenant/edition-features");
    const feat = await loadTenantFeatures(supabase, tenantId);
    edition = feat.edition;
  } catch {
    edition = "smb";
  }

  const workerOpenRules = await loadTenantSchedulingRules(supabase, tenantId).catch(() => null);
  const [openRes, offersRes, claimsRes, workerShiftsRes, eligibilityData] = await Promise.all([
    supabase
      .from("schedule_open_shifts")
      .select(
        "id, shift_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notes, employee_schedule_shifts!inner(id, work_date, start_time, end_time, title, facility_id, department_id, rate_per_hour, worker_id, notes)",
      )
      .eq("tenant_id", tenantId)
      .in("state", ["posted", "notified", "claimed"])
      .gte("employee_schedule_shifts.work_date", todayDate)
      .is("employee_schedule_shifts.worker_id", null),
    supabase
      .from("schedule_shift_offers")
      .select(
        "id, shift_id, mode, status, message, expires_at, created_at, employee_schedule_shifts!inner(id, work_date, start_time, end_time, title, facility_id, department_id, rate_per_hour)",
      )
      .eq("tenant_id", tenantId)
      .eq("worker_id", employmentWorkerId)
      .eq("status", "sent"),
    supabase
      .from("schedule_shift_claims")
      .select("id, shift_id, status, note, decision_note, created_at")
      .eq("tenant_id", tenantId)
      .eq("worker_id", employmentWorkerId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("employee_schedule_shifts")
      .select("id, work_date, start_time, end_time")
      .eq("tenant_id", tenantId)
      .eq("worker_id", employmentWorkerId)
      .gte("work_date", todayDate)
      .neq("status", "callout"),
    loadTenantSchedulingEligibilityData(supabase, tenantId).catch(() => ({
      qualifications: [],
      requiredCredentials: [],
      qualificationsByWorkerId: new Map(),
      credentialsByWorkerId: new Map(),
      facilityClientMap: new Map<string, string>(),
    })),
  ]);

  const rawOpen = (!openRes.error || isSchedulingRelationMissing(openRes.error) ? (openRes.data ?? []) : []) as Array<Record<string, unknown>>;
  const rawOffers = (!offersRes.error || isSchedulingRelationMissing(offersRes.error) ? (offersRes.data ?? []) : []) as Array<Record<string, unknown>>;
  const rawClaims = (!claimsRes.error || isSchedulingRelationMissing(claimsRes.error) ? (claimsRes.data ?? []) : []) as Array<{
    id: string;
    shift_id: string;
    status: ShiftClaimStatus;
    note: string | null;
    decision_note: string | null;
    created_at: string;
  }>;

  const unwrapShift = (val: unknown): Record<string, unknown> | null => {
    if (Array.isArray(val)) return (val[0] as Record<string, unknown>) ?? null;
    return (val as Record<string, unknown>) ?? null;
  };

  const facilityIds = Array.from(
    new Set(
      [...rawOpen, ...rawOffers]
        .map((row) => unwrapShift(row.employee_schedule_shifts)?.facility_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    ),
  );
  const departmentIds = Array.from(
    new Set(
      [...rawOpen, ...rawOffers]
        .map((row) => unwrapShift(row.employee_schedule_shifts)?.department_id)
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    ),
  );

  const [facilitiesRes, deptsRes] = await Promise.all([
    facilityIds.length
      ? supabase.from("facility").select("id, name, client_id").eq("tenant_id", tenantId).in("id", facilityIds)
      : Promise.resolve({ data: [], error: null }),
    departmentIds.length
      ? supabase.from("departments").select("id, name").eq("tenant_id", tenantId).in("id", departmentIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const facilityById = new Map<string, { name: string | null; clientId: string | null }>();
  const clientIds = new Set<string>();
  for (const f of (facilitiesRes.data ?? []) as Array<{ id: string; name: string | null; client_id?: string | null }>) {
    facilityById.set(f.id, { name: f.name ?? null, clientId: f.client_id ?? null });
    if (f.client_id) clientIds.add(f.client_id);
  }
  const deptById = new Map<string, string | null>(
    ((deptsRes.data ?? []) as Array<{ id: string; name: string | null }>).map((d) => [d.id, d.name ?? null]),
  );

  const [clientsRes, clientSettingsRes] = clientIds.size
    ? await Promise.all([
        supabase.from("clients").select("id, name").eq("tenant_id", tenantId).in("id", [...clientIds]),
        supabase
          .from("client_scheduling_settings")
          .select("client_id, approve_assignments_mode")
          .eq("tenant_id", tenantId)
          .in("client_id", [...clientIds]),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];

  const clientNameById = new Map<string, string | null>(
    ((clientsRes.data ?? []) as Array<{ id: string; name: string | null }>).map((c) => [c.id, c.name ?? null]),
  );
  const clientApprovalByClientId = new Map<string, boolean>();
  if (!clientSettingsRes.error && Array.isArray(clientSettingsRes.data)) {
    for (const s of clientSettingsRes.data as Array<{ client_id: string; approve_assignments_mode?: string | null }>) {
      clientApprovalByClientId.set(s.client_id, (s.approve_assignments_mode ?? "off") !== "off");
    }
  }

  const claimByShiftId = new Map<string, ShiftClaimStatus>();
  for (const c of rawClaims) {
    if (!claimByShiftId.has(c.shift_id)) {
      claimByShiftId.set(c.shift_id, c.status);
    }
  }

  const workerUpcomingShifts = ((workerShiftsRes.data ?? []) as Array<{ id: string; work_date: string; start_time: string; end_time: string }>);
  const toMins = (timeStr: string) => {
    const [hh, mm] = timeStr.slice(0, 5).split(":").map(Number);
    return (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);
  };
  const shiftsOverlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) => {
    const s1 = toMins(aStart);
    let e1 = toMins(aEnd);
    if (e1 <= s1) e1 += 24 * 60;
    const s2 = toMins(bStart);
    let e2 = toMins(bEnd);
    if (e2 <= s2) e2 += 24 * 60;
    return s1 < e2 && s2 < e1;
  };

  const nowMs = Date.now();
  const isSmb = edition === "smb";
  const configuredTargets = new Set<string>();
  for (const q of eligibilityData.qualifications) {
    if (isSmb && q.facilityId) configuredTargets.add(q.facilityId);
    if (!isSmb && q.clientId) configuredTargets.add(q.clientId);
  }

  const openShifts: WorkerOpenShiftCard[] = rawOpen
    .map((row): WorkerOpenShiftCard | null => {
      const shift = unwrapShift(row.employee_schedule_shifts);
      if (!shift) return null;
      const facilityId = (shift.facility_id as string | null) ?? null;
      const departmentId = (shift.department_id as string | null) ?? null;
      const fac = facilityId ? facilityById.get(facilityId) : undefined;
      const clientId = fac?.clientId ?? null;
      const deadline = (row.claim_deadline as string | null) ?? null;
      const evalResult = evaluateWorkerEligibilityForShift({
        employee: {
          id: employmentWorkerId,
          qualifications: eligibilityData.qualificationsByWorkerId.get(employmentWorkerId),
          credentials: eligibilityData.credentialsByWorkerId.get(employmentWorkerId),
        },
        shift: {
          title: String(shift.title ?? ""),
          facilityId,
        },
        isSmb,
        facilityClientId: clientId,
        requiredCredentials: eligibilityData.requiredCredentials,
        configuredTargetHasClearances: Boolean(
          isSmb ? facilityId && configuredTargets.has(facilityId) : clientId && configuredTargets.has(clientId),
        ),
        requireApprovedCredentials: workerOpenRules?.requireApprovedCredentials !== false,
      });

      const reasons: string[] = [];
      if (!evalResult.qualificationOk) reasons.push(evalResult.qualificationLabel);
      if (!evalResult.credentialOk) reasons.push(evalResult.credentialLabel);
      if (deadline && new Date(deadline).getTime() < nowMs) {
        reasons.push("Claim deadline passed");
      }
      const workDate = String(shift.work_date ?? "").slice(0, 10);
      const startTime = String(shift.start_time ?? "").slice(0, 8);
      const endTime = String(shift.end_time ?? "").slice(0, 8);
      if (
        workerUpcomingShifts.some(
          (wShift) =>
            String(wShift.work_date).slice(0, 10) === workDate &&
            shiftsOverlap(startTime, endTime, String(wShift.start_time), String(wShift.end_time)),
        )
      ) {
        reasons.push("Overlaps another scheduled shift");
      }

      const shiftId = String(shift.id);
      return {
        id: String(row.id),
        shift_id: String(row.shift_id),
        pickup_rule: (row.pickup_rule as OpenShiftPickupRule) === "auto_confirm" ? "auto_confirm" : "approval",
        incentive_amount: row.incentive_amount == null ? null : Number(row.incentive_amount),
        incentive_label: (row.incentive_label as string | null) ?? null,
        claim_deadline: deadline,
        state: row.state as OpenShiftState,
        notes: (row.notes as string | null) ?? null,
        eligible: reasons.length === 0,
        ineligibleReasons: reasons,
        myClaimStatus: claimByShiftId.get(shiftId) ?? null,
        facilityName: fac?.name ?? null,
        departmentName: departmentId ? deptById.get(departmentId) ?? null : null,
        clientName: clientId ? clientNameById.get(clientId) ?? null : null,
        clientApprovalRequired: !isSmb && Boolean(clientId && clientApprovalByClientId.get(clientId)),
        employee_schedule_shifts: {
          id: shiftId,
          work_date: workDate,
          start_time: startTime,
          end_time: endTime,
          title: String(shift.title ?? "Shift"),
          facility_id: facilityId,
          department_id: departmentId,
          rate_per_hour: shift.rate_per_hour == null ? null : Number(shift.rate_per_hour),
          worker_id: (shift.worker_id as string | null) ?? null,
          notes: (shift.notes as string | null) ?? null,
        },
      };
    })
    .filter((item): item is WorkerOpenShiftCard => Boolean(item))
    .sort((a, b) =>
      a.employee_schedule_shifts.work_date.localeCompare(b.employee_schedule_shifts.work_date) ||
      a.employee_schedule_shifts.start_time.localeCompare(b.employee_schedule_shifts.start_time),
    );

  const offers: WorkerOfferCard[] = rawOffers
    .map((row): WorkerOfferCard | null => {
      const shift = unwrapShift(row.employee_schedule_shifts);
      if (!shift) return null;
      const expiresAt = (row.expires_at as string | null) ?? null;
      if (expiresAt && new Date(expiresAt).getTime() < nowMs) return null;
      const facilityId = (shift.facility_id as string | null) ?? null;
      const departmentId = (shift.department_id as string | null) ?? null;
      const fac = facilityId ? facilityById.get(facilityId) : undefined;
      const clientId = fac?.clientId ?? null;
      return {
        id: String(row.id),
        shift_id: String(row.shift_id),
        mode: (row.mode as ShiftOfferMode) ?? "top_3",
        status: (row.status as ShiftOfferStatus) ?? "sent",
        message: (row.message as string | null) ?? null,
        expires_at: expiresAt,
        created_at: String(row.created_at ?? ""),
        facilityName: fac?.name ?? null,
        departmentName: departmentId ? deptById.get(departmentId) ?? null : null,
        clientName: clientId ? clientNameById.get(clientId) ?? null : null,
        clientApprovalRequired: !isSmb && Boolean(clientId && clientApprovalByClientId.get(clientId)),
        employee_schedule_shifts: {
          id: String(shift.id),
          work_date: String(shift.work_date ?? "").slice(0, 10),
          start_time: String(shift.start_time ?? "").slice(0, 8),
          end_time: String(shift.end_time ?? "").slice(0, 8),
          title: String(shift.title ?? "Shift"),
          facility_id: facilityId,
          department_id: departmentId,
          rate_per_hour: shift.rate_per_hour == null ? null : Number(shift.rate_per_hour),
        },
      };
    })
    .filter((item): item is WorkerOfferCard => Boolean(item))
    .sort((a, b) =>
      a.employee_schedule_shifts.work_date.localeCompare(b.employee_schedule_shifts.work_date) ||
      a.employee_schedule_shifts.start_time.localeCompare(b.employee_schedule_shifts.start_time),
    );

  return {
    edition,
    openShifts,
    offers,
    claims: rawClaims,
  };
}
