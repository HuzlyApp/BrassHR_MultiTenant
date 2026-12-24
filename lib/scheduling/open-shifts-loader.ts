import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  FacilityDepartmentRow,
  OpenShiftPickupRule,
  OpenShiftState,
  ScheduleOpenShiftMeta,
  ScheduleShiftClaim,
  ScheduleShiftOffer,
  ShiftClaimStatus,
  ShiftOfferMode,
  ShiftOfferStatus,
} from "@/lib/scheduling/employee-schedule";
import { isSchedulingRelationMissing } from "@/lib/scheduling/eligibility-service";

export type OpenShiftDbRow = {
  id: string;
  shift_id: string;
  group_id: string | null;
  pickup_rule: OpenShiftPickupRule;
  incentive_amount: number | string | null;
  incentive_label: string | null;
  claim_deadline: string | null;
  state: OpenShiftState;
  notified_worker_ids: string[] | null;
  notified_at: string | null;
  posted_at: string | null;
  closed_at: string | null;
  notes: string | null;
};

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

export function mapOpenShiftRow(row: OpenShiftDbRow): ScheduleOpenShiftMeta {
  const num =
    row.incentive_amount == null || row.incentive_amount === ""
      ? null
      : Number(row.incentive_amount);
  return {
    id: row.id,
    shiftId: row.shift_id,
    groupId: row.group_id ?? null,
    pickupRule: row.pickup_rule === "auto_confirm" ? "auto_confirm" : "approval",
    incentiveAmount: num != null && Number.isFinite(num) ? num : null,
    incentiveLabel: row.incentive_label ?? null,
    claimDeadline: row.claim_deadline ?? null,
    state: row.state,
    notifiedWorkerIds: Array.isArray(row.notified_worker_ids) ? row.notified_worker_ids : [],
    notifiedAt: row.notified_at ?? null,
    postedAt: row.posted_at ?? null,
    closedAt: row.closed_at ?? null,
    notes: row.notes ?? null,
  };
}

export async function loadOpenShiftMetadataForShifts(
  supabase: SupabaseClient,
  tenantId: string,
  shiftIds: string[],
  workerNamesById: Map<string, string>,
): Promise<{
  openShiftByShiftId: Map<string, ScheduleOpenShiftMeta>;
  claimsByShiftId: Map<string, ScheduleShiftClaim[]>;
  offersByShiftId: Map<string, ScheduleShiftOffer[]>;
}> {
  const openShiftByShiftId = new Map<string, ScheduleOpenShiftMeta>();
  const claimsByShiftId = new Map<string, ScheduleShiftClaim[]>();
  const offersByShiftId = new Map<string, ScheduleShiftOffer[]>();

  if (!shiftIds.length) {
    return { openShiftByShiftId, claimsByShiftId, offersByShiftId };
  }

  const chunkedIds: string[][] = [];
  for (let i = 0; i < shiftIds.length; i += 80) {
    chunkedIds.push(shiftIds.slice(i, i + 80));
  }

  const openRows: OpenShiftDbRow[] = [];
  const claimRows: ShiftClaimRow[] = [];
  const offerRows: ShiftOfferRow[] = [];

  await Promise.all(
    chunkedIds.map(async (chunk) => {
      const [openRes, claimRes, offerRes] = await Promise.all([
        supabase
          .from("schedule_open_shifts")
          .select(
            "id, shift_id, group_id, pickup_rule, incentive_amount, incentive_label, claim_deadline, state, notified_worker_ids, notified_at, posted_at, closed_at, notes",
          )
          .eq("tenant_id", tenantId)
          .in("shift_id", chunk),
        supabase
          .from("schedule_shift_claims")
          .select("id, open_shift_id, shift_id, worker_id, status, note, decision_note, decided_at, created_at")
          .eq("tenant_id", tenantId)
          .in("shift_id", chunk)
          .eq("status", "pending")
          .order("created_at", { ascending: true }),
        supabase
          .from("schedule_shift_offers")
          .select("id, shift_id, worker_id, offer_batch_id, mode, status, message, expires_at, responded_at, created_at")
          .eq("tenant_id", tenantId)
          .in("shift_id", chunk)
          .in("status", ["sent", "accepted", "declined"])
          .order("created_at", { ascending: false }),
      ]);

      if (!openRes.error) {
        openRows.push(...((openRes.data ?? []) as OpenShiftDbRow[]));
      } else if (!isSchedulingRelationMissing(openRes.error)) {
        throw openRes.error;
      }

      if (!claimRes.error) {
        claimRows.push(...((claimRes.data ?? []) as ShiftClaimRow[]));
      } else if (!isSchedulingRelationMissing(claimRes.error)) {
        throw claimRes.error;
      }

      if (!offerRes.error) {
        offerRows.push(...((offerRes.data ?? []) as ShiftOfferRow[]));
      } else if (!isSchedulingRelationMissing(offerRes.error)) {
        throw offerRes.error;
      }
    }),
  );

  for (const row of openRows) {
    openShiftByShiftId.set(row.shift_id, mapOpenShiftRow(row));
  }

  const missingNamesNeeded = new Set<string>();
  for (const r of claimRows) {
    if (!workerNamesById.has(r.worker_id)) missingNamesNeeded.add(r.worker_id);
  }
  for (const r of offerRows) {
    if (!workerNamesById.has(r.worker_id)) missingNamesNeeded.add(r.worker_id);
  }
  if (missingNamesNeeded.size > 0) {
    const { data: extraWorkers } = await supabase
      .from("workers")
      .select("id, first_name, last_name")
      .eq("tenant_id", tenantId)
      .in("id", [...missingNamesNeeded]);
    for (const w of (extraWorkers ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
      const full = `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim();
      if (full) workerNamesById.set(w.id, full);
    }
  }

  for (const row of claimRows) {
    const arr = claimsByShiftId.get(row.shift_id) ?? [];
    arr.push({
      id: row.id,
      openShiftId: row.open_shift_id,
      shiftId: row.shift_id,
      workerId: row.worker_id,
      workerName: workerNamesById.get(row.worker_id) ?? "Worker",
      status: row.status,
      note: row.note,
      decisionNote: row.decision_note,
      decidedAt: row.decided_at,
      createdAt: row.created_at,
    });
    claimsByShiftId.set(row.shift_id, arr);
  }

  for (const row of offerRows) {
    const arr = offersByShiftId.get(row.shift_id) ?? [];
    arr.push({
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
    });
    offersByShiftId.set(row.shift_id, arr);
  }

  return { openShiftByShiftId, claimsByShiftId, offersByShiftId };
}

export async function loadTenantFacilityDepartments(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<FacilityDepartmentRow[]> {
  const { data, error } = await supabase
    .from("facility_departments")
    .select("id, facility_id, department_id, positions, departments(name)")
    .eq("tenant_id", tenantId);

  if (error) {
    if (isSchedulingRelationMissing(error)) return [];
    throw error;
  }

  return ((data ?? []) as Array<{
    id: string;
    facility_id: string;
    department_id: string;
    positions: string[] | null;
    departments?: { name?: string | null } | Array<{ name?: string | null }> | null;
  }>).map((row) => {
    const dept = Array.isArray(row.departments) ? row.departments[0] : row.departments;
    return {
      id: row.id,
      facilityId: row.facility_id,
      departmentId: row.department_id,
      departmentName: dept?.name?.trim() || "Department",
      positions: Array.isArray(row.positions)
        ? row.positions.map((p) => String(p).trim()).filter(Boolean)
        : [],
    };
  });
}
