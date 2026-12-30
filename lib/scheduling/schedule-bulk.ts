/**
 * Bulk schedule actions for the Week View selection bar.
 * Pure helpers only — the page posts/patches through `/api/admin/scheduling/week`.
 */
import { addEasternDays, easternDateString, easternWallClockToDate } from "@/lib/datetime/eastern";
import {
  shiftsOverlap,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type PositionRequiredCredential,
} from "@/lib/scheduling/employee-schedule";
import { evaluateWorkerEligibilityForShift } from "@/lib/scheduling/eligibility-service";
import { availabilityFitForShift } from "@/lib/scheduling/schedule-availability";
import type { ScheduleWorkerAvailability } from "@/lib/scheduling/employee-schedule";
import {
  coverageCellKey,
  isShiftFilled,
  parseCoverageCellKey,
  positionAbbreviation,
  type CoverageGroup,
} from "@/lib/scheduling/schedule-coverage";

export type ScheduleClipboardItem = {
  offset: number;
  shifts: EmployeeScheduleShift[];
};

export type ScheduleClipboard = {
  sourceStart: string;
  items: ScheduleClipboardItem[];
};

function eachCoverageRow(groups: CoverageGroup[]) {
  const rows = [];
  for (const group of groups)
    for (const location of group.locations)
      for (const department of location.departments)
        for (const row of department.rows) rows.push(row);
  return rows;
}

function cellKey(rowKey: string, dateKey: string) {
  return coverageCellKey(rowKey, dateKey);
}

function shiftDateKey(workDate: string, days: number): string {
  const [year, month, day] = workDate.slice(0, 10).split("-").map(Number);
  return easternDateString(addEasternDays(easternWallClockToDate(year, month, day), days));
}

function dateOffset(sourceStart: string, dateKey: string): number {
  const [sy, sm, sd] = sourceStart.split("-").map(Number);
  const [ty, tm, td] = dateKey.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(sy, sm - 1, sd)) / 86_400_000);
}

function rolesMatch(jobRole: string, title: string): boolean {
  const role = jobRole.trim().toLowerCase();
  const shiftTitle = title.trim().toLowerCase();
  if (!role || !shiftTitle) return false;
  if (role === shiftTitle || shiftTitle.includes(role) || role.includes(shiftTitle)) return true;
  return positionAbbreviation(jobRole) === positionAbbreviation(title);
}

export function parseSelectedCell(key: string) {
  return parseCoverageCellKey(key);
}

export function shiftsForCoverageKeys(groups: CoverageGroup[], keys: Iterable<string>): EmployeeScheduleShift[] {
  const wanted = new Set(keys);
  const shifts: EmployeeScheduleShift[] = [];
  for (const row of eachCoverageRow(groups)) {
    for (const [dateKey, cell] of row.cells) {
      if (wanted.has(cellKey(row.key, dateKey))) shifts.push(...cell);
    }
  }
  return shifts;
}

export function coverageKeysForDate(groups: CoverageGroup[], dateKey: string): string[] {
  const keys: string[] = [];
  for (const row of eachCoverageRow(groups)) {
    if ((row.cells.get(dateKey) ?? []).length) keys.push(cellKey(row.key, dateKey));
  }
  return keys;
}

export function clipboardFromSelection(
  groups: CoverageGroup[],
  keys: Iterable<string>,
  sourceStart: string
): ScheduleClipboard {
  const items: ScheduleClipboardItem[] = [];
  const wanted = new Set(keys);
  for (const row of eachCoverageRow(groups)) {
    for (const [dateKey, cell] of row.cells) {
      if (!wanted.has(cellKey(row.key, dateKey)) || !cell.length) continue;
      items.push({ offset: dateOffset(sourceStart, dateKey), shifts: cell.slice() });
    }
  }
  return { sourceStart, items };
}

export function pasteWorkDate(rangeStart: Date, offset: number): string {
  return easternDateString(addEasternDays(rangeStart, offset));
}

export function nextShiftDate(workDate: string, days: number): string {
  return shiftDateKey(workDate, days);
}

export function workerHasOverlap(
  workerId: string,
  candidate: Pick<EmployeeScheduleShift, "workDate" | "startTime" | "endTime">,
  shifts: ReadonlyArray<EmployeeScheduleShift>,
  excludeShiftId?: string
): boolean {
  return shifts.some((shift) => {
    if (shift.workerId !== workerId) return false;
    if (excludeShiftId && shift.id === excludeShiftId) return false;
    return shiftsOverlap(
      { workDate: candidate.workDate.slice(0, 10), startTime: candidate.startTime, endTime: candidate.endTime },
      { workDate: shift.workDate.slice(0, 10), startTime: shift.startTime, endTime: shift.endTime }
    );
  });
}

export function pickAutoFillWorker(
  shift: EmployeeScheduleShift,
  employees: ReadonlyArray<EmployeeScheduleEmployee>,
  assigned: ReadonlyArray<EmployeeScheduleShift>,
  availability: ReadonlyArray<{ workerId: string; maxHoursPerWeek: number; days: Array<{ weekday: number; morning: boolean; afternoon: boolean; evening: boolean; overnight: boolean }>; unavailableDates: string[] }> = [],
  eligibilityOptions?: {
    isSmb?: boolean;
    facilityClientId?: string | null;
    requiredCredentials?: ReadonlyArray<PositionRequiredCredential>;
    requireApprovedCredentials?: boolean;
    availabilityFeedsAutoFill?: boolean;
    maxHoursPerWeekDefault?: number;
  },
): string | null {
  if (isShiftFilled(shift)) return null;
  const availabilityByWorker = new Map(availability.map((item) => [item.workerId, item]));
  for (const employee of employees) {
    if (shift.calloutBy && employee.id === shift.calloutBy) continue;
    if (!rolesMatch(employee.jobRole, shift.title)) continue;
    if (workerHasOverlap(employee.id, shift, assigned)) continue;
    const evalResult = evaluateWorkerEligibilityForShift({
      employee,
      shift,
      isSmb: eligibilityOptions?.isSmb,
      facilityClientId: eligibilityOptions?.facilityClientId,
      requiredCredentials: eligibilityOptions?.requiredCredentials,
      requireApprovedCredentials: eligibilityOptions?.requireApprovedCredentials,
    });
    if (!evalResult.credentialOk || !evalResult.qualificationOk) continue;
    const weeklyHours = assigned
      .filter((item) => item.workerId === employee.id)
      .reduce((sum, item) => {
        const start = item.startTime.slice(0, 5);
        const end = item.endTime.slice(0, 5);
        const [sh, sm] = start.split(":").map(Number);
        const [eh, em] = end.split(":").map(Number);
        let minutes = (eh * 60 + em) - (sh * 60 + sm);
        if (minutes <= 0) minutes += 24 * 60;
        return sum + Math.max(0, minutes - (item.unpaidBreakMinutes ?? 0)) / 60;
      }, 0);
    const maxHours =
      employee.maxHoursPerWeek ??
      availabilityByWorker.get(employee.id)?.maxHoursPerWeek ??
      eligibilityOptions?.maxHoursPerWeekDefault ??
      40;
    if (weeklyHours + 0.01 > maxHours) continue;
    const record = availabilityByWorker.get(employee.id) as ScheduleWorkerAvailability | undefined;
    if (
      eligibilityOptions?.availabilityFeedsAutoFill !== false &&
      availabilityFitForShift(record, shift).fit !== "available"
    ) {
      continue;
    }
    return employee.id;
  }
  return null;
}

export function shiftMutationPayload(shift: EmployeeScheduleShift, overrides: Partial<EmployeeScheduleShift> = {}) {
  const next = { ...shift, ...overrides };
  return {
    title: next.title,
    facilityId: next.facilityId,
    departmentId: next.departmentId,
    workerId: next.workerId?.trim() ? next.workerId : null,
    workDate: next.workDate.slice(0, 10),
    startTime: next.startTime,
    endTime: next.endTime,
    ratePerHour: next.ratePerHour,
    billRatePerHour: next.billRatePerHour ?? null,
    unpaidBreakMinutes: next.unpaidBreakMinutes ?? 0,
    tags: next.tags ?? [],
    tasks: next.tasks ?? [],
    color: next.color ?? null,
    repeatRule: next.repeatRule ?? null,
    repeatDays: next.repeatDays ?? [],
    repeatWeeks: next.repeatWeeks ?? null,
    seriesId: next.seriesId ?? null,
    groupId: next.groupId ?? null,
    notes: next.notes,
  };
}
