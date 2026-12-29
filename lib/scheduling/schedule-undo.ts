import {
  effectiveShiftStatus,
  type EmployeeScheduleShift,
  type ShiftColor,
  type ShiftRepeatRule,
  type ShiftStatus,
} from "./employee-schedule";

export const SCHEDULE_UNDO_TTL_MS = 10_000;

export type UndoShiftSnapshot = {
  id: string;
  workerId: string | null;
  facilityId: string | null;
  departmentId: string | null;
  workDate: string;
  startTime: string;
  endTime: string;
  title: string;
  ratePerHour: number | null;
  billRatePerHour: number | null;
  notes: string | null;
  status: ShiftStatus;
  unpaidBreakMinutes: number;
  repeatRule: ShiftRepeatRule | null;
  repeatDays: number[];
  repeatWeeks: number | null;
  seriesId: string | null;
  groupId: string | null;
  tags: string[];
  tasks: string[];
  color: ShiftColor | null;
};

export type ScheduleUndoEntry = {
  id: string;
  label: string;
  expiresAt: number;
  createdShiftIds?: string[];
  restoredShifts?: UndoShiftSnapshot[];
  recreatedShifts?: Array<Omit<UndoShiftSnapshot, "id">>;
};

export type UndoFetcher = (input: string, init: RequestInit) => Promise<Response>;

export function snapshotShiftForUndo(shift: EmployeeScheduleShift): UndoShiftSnapshot {
  return {
    id: shift.id,
    workerId: shift.workerId?.trim() || null,
    facilityId: shift.facilityId ?? null,
    departmentId: shift.departmentId ?? null,
    workDate: shift.workDate.slice(0, 10),
    startTime: String(shift.startTime).slice(0, 5),
    endTime: String(shift.endTime).slice(0, 5),
    title: shift.title,
    ratePerHour: shift.ratePerHour ?? null,
    billRatePerHour: shift.billRatePerHour ?? null,
    notes: shift.notes ?? null,
    status: effectiveShiftStatus(shift),
    unpaidBreakMinutes: shift.unpaidBreakMinutes ?? 0,
    repeatRule: shift.repeatRule ?? null,
    repeatDays: Array.isArray(shift.repeatDays) ? shift.repeatDays.slice() : [],
    repeatWeeks: shift.repeatWeeks ?? null,
    seriesId: shift.seriesId ?? null,
    groupId: shift.groupId ?? null,
    tags: Array.isArray(shift.tags) ? shift.tags.slice() : [],
    tasks: Array.isArray(shift.tasks) ? shift.tasks.slice() : [],
    color: (shift.color as ShiftColor | null | undefined) ?? null,
  };
}

export async function executeScheduleUndo(
  entry: ScheduleUndoEntry,
  fetcher: UndoFetcher,
): Promise<{ deleted: number; restored: number; recreated: number }> {
  let deleted = 0;
  let restored = 0;
  let recreated = 0;

  for (const shiftId of entry.createdShiftIds ?? []) {
    const res = await fetcher("/api/admin/scheduling/week", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: shiftId }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || "Failed to undo created shift.");
    }
    deleted += 1;
  }

  for (const snapshot of entry.restoredShifts ?? []) {
    const res = await fetcher("/api/admin/scheduling/week", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: snapshot.id,
        title: snapshot.title,
        facilityId: snapshot.facilityId,
        departmentId: snapshot.departmentId,
        workerId: snapshot.workerId ?? "",
        workDate: snapshot.workDate,
        startTime: snapshot.startTime,
        endTime: snapshot.endTime,
        ratePerHour: snapshot.ratePerHour,
        billRatePerHour: snapshot.billRatePerHour,
        notes: snapshot.notes,
        status: snapshot.status,
        unpaidBreakMinutes: snapshot.unpaidBreakMinutes,
        repeatRule: snapshot.repeatRule,
        repeatDays: snapshot.repeatDays,
        repeatWeeks: snapshot.repeatWeeks,
        seriesId: snapshot.seriesId,
        groupId: snapshot.groupId,
        tags: snapshot.tags,
        tasks: snapshot.tasks,
        color: snapshot.color,
        availabilityOverride: true,
        hoursOverride: true,
        credentialOverride: true,
        credentialOverrideReason: "Restored by Undo",
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || "Failed to restore shift.");
    }
    restored += 1;
  }

  for (const snapshot of entry.recreatedShifts ?? []) {
    const res = await fetcher("/api/admin/scheduling/week", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: snapshot.title,
        facilityId: snapshot.facilityId,
        departmentId: snapshot.departmentId,
        workerId: snapshot.workerId ?? "",
        workDate: snapshot.workDate,
        startTime: snapshot.startTime,
        endTime: snapshot.endTime,
        ratePerHour: snapshot.ratePerHour,
        billRatePerHour: snapshot.billRatePerHour,
        notes: snapshot.notes,
        status: snapshot.status,
        unpaidBreakMinutes: snapshot.unpaidBreakMinutes,
        repeatRule: snapshot.repeatRule,
        repeatDays: snapshot.repeatDays,
        repeatWeeks: snapshot.repeatWeeks,
        seriesId: snapshot.seriesId,
        groupId: snapshot.groupId,
        tags: snapshot.tags,
        tasks: snapshot.tasks,
        color: snapshot.color,
        confirmPastDate: true,
        availabilityOverride: true,
        hoursOverride: true,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || "Failed to restore deleted shift.");
    }
    recreated += 1;
  }

  return { deleted, restored, recreated };
}
