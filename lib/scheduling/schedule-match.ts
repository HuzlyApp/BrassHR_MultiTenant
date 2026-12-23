import { easternDateString, startOfEasternWeek } from "@/lib/datetime/eastern";
import {
  formatShiftRange,
  shiftIntervalMinutes,
  shiftsOverlap,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type PositionRequiredCredential,
  type ScheduleWorkerAvailability,
} from "@/lib/scheduling/employee-schedule";
import { isShiftFilled, positionAbbreviation } from "@/lib/scheduling/schedule-coverage";
import { availabilityFitForShift } from "@/lib/scheduling/schedule-availability";
import { evaluateWorkerEligibilityForShift } from "@/lib/scheduling/eligibility-service";

export type MatchOffRecord = {
  id: string;
  workerId: string;
  offType?: string;
  startDate: string;
  endDate: string;
};

export type RankedWorkerMatch = {
  employee: EmployeeScheduleEmployee;
  roleMatches: boolean;
  onTimeOff: boolean;
  timeOffLabel: string | null;
  conflict: EmployeeScheduleShift | null;
  weeklyHours: number;
  projectedOvertime: number;
  blocked: boolean;
  score: number;
  summaryLine: string;
  qualificationStatus: "cleared" | "missing" | "pending" | "revoked" | "unconfigured";
  qualificationOk: boolean;
  qualificationLabel: string;
  requiredCredentials: string[];
  missingCredentials: string[];
  expiredCredentials: string[];
  credentialOk: boolean;
  credentialLabel: string;
  requiresOverride: boolean;
  eligibleToNotify: boolean;
};

const BADGE_PALETTE = [
  { bg: "#EFF6FF", text: "#1D4ED8" },
  { bg: "#F5F3FF", text: "#7E22CE" },
  { bg: "#FFF7ED", text: "#C2410C" },
  { bg: "#F0FDFA", text: "#0F766E" },
  { bg: "#FFF1F2", text: "#BE123C" },
  { bg: "#FEFCE8", text: "#A16207" },
] as const;

const AVATAR_COLORS = [
  "#1D4ED8",
  "#7C3AED",
  "#C2410C",
  "#0F766E",
  "#BE123C",
  "#A16207",
  "#0369A1",
] as const;

/** Deterministic semantic badge theme for position abbreviations across grids and drawers. */
export function positionBadgeTheme(abbreviation: string): { bg: string; text: string } {
  let hash = 0;
  for (const char of abbreviation) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return BADGE_PALETTE[hash % BADGE_PALETTE.length];
}

/** Deterministic avatar background color per worker ID. */
export function workerAvatarColor(workerId: string): string {
  let hash = 0;
  for (const char of workerId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

/** Up to two uppercase initials for compact worker avatars. */
export function workerInitials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

function rolesMatch(jobRole: string, shiftTitle: string): boolean {
  const role = jobRole.trim().toLowerCase();
  const title = shiftTitle.trim().toLowerCase();
  if (!role || !title) return false;
  if (role === title || title.includes(role) || role.includes(title)) return true;
  return positionAbbreviation(jobRole) === positionAbbreviation(shiftTitle);
}

function shiftHours(shift: Pick<EmployeeScheduleShift, "workDate" | "startTime" | "endTime" | "unpaidBreakMinutes">): number {
  const interval = shiftIntervalMinutes({
    workDate: shift.workDate.slice(0, 10),
    startTime: shift.startTime,
    endTime: shift.endTime,
  });
  if (!interval) return 0;
  const breakMins =
    typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes) && shift.unpaidBreakMinutes > 0
      ? shift.unpaidBreakMinutes
      : 0;
  return Math.max(0, interval.end - interval.start - breakMins) / 60;
}

function weekKeyForDate(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return isoDate.slice(0, 10);
  return easternDateString(startOfEasternWeek(new Date(Date.UTC(year, month - 1, day, 17))));
}

/**
 * Ranks available employees for assigning/reassigning a shift using loaded week shifts
 * and approved time-off records (mirrors prototype `rep5` scoring without extra DB tables).
 */
export function rankWorkersForShift(input: {
  shift: EmployeeScheduleShift;
  employees: ReadonlyArray<EmployeeScheduleEmployee>;
  shifts: ReadonlyArray<EmployeeScheduleShift>;
  offRecords: ReadonlyArray<MatchOffRecord>;
  availability?: ReadonlyArray<ScheduleWorkerAvailability>;
  isSmb?: boolean;
  facilityClientId?: string | null;
  requiredCredentials?: ReadonlyArray<PositionRequiredCredential>;
}): RankedWorkerMatch[] {
  const {
    shift,
    employees,
    shifts,
    offRecords,
    availability = [],
    isSmb = false,
    facilityClientId = null,
    requiredCredentials = [],
  } = input;
  const availabilityByWorker = new Map(availability.map((item) => [item.workerId, item]));
  const dateKey = shift.workDate.slice(0, 10);
  const targetWeekKey = weekKeyForDate(dateKey);
  const thisShiftHours = shiftHours(shift);

  const targetId = isSmb ? shift.facilityId : (facilityClientId || shift.facilityId);
  const usingFacility = Boolean(isSmb || (!facilityClientId && shift.facilityId));
  const configuredTargetHasClearances = Boolean(
    targetId &&
      employees.some((employee) => {
        const q = employee.qualifications;
        if (!q) return false;
        const cleared = usingFacility ? q.clearedFacilityIds : q.clearedClientIds;
        return cleared.includes(targetId);
      }),
  );

  const hoursByWorker = new Map<string, number>();
  for (const item of shifts) {
    if (!isShiftFilled(item) || item.id === shift.id) continue;
    if (weekKeyForDate(item.workDate) !== targetWeekKey) continue;
    hoursByWorker.set(item.workerId, (hoursByWorker.get(item.workerId) ?? 0) + shiftHours(item));
  }

  const results: RankedWorkerMatch[] = [];
  for (const employee of employees) {
    if (shift.workerId && employee.id === shift.workerId) continue;
    if (shift.calloutBy && employee.id === shift.calloutBy) continue;

    const roleMatches = rolesMatch(employee.jobRole, shift.title);
    const workerIds = new Set([employee.id, employee.profileId].filter(Boolean));
    const offMatch = offRecords.find(
      (record) =>
        workerIds.has(record.workerId) &&
        dateKey >= record.startDate.slice(0, 10) &&
        dateKey <= record.endDate.slice(0, 10)
    );
    const onTimeOff = Boolean(offMatch);
    const conflict =
      shifts.find((other) => {
        if (other.id === shift.id || other.workerId !== employee.id) return false;
        return shiftsOverlap(
          { workDate: dateKey, startTime: shift.startTime, endTime: shift.endTime },
          { workDate: other.workDate.slice(0, 10), startTime: other.startTime, endTime: other.endTime }
        );
      }) ?? null;

    const eligibility = evaluateWorkerEligibilityForShift({
      employee,
      shift,
      isSmb,
      facilityClientId,
      requiredCredentials,
      configuredTargetHasClearances,
    });

    const weeklyHours = Math.round((hoursByWorker.get(employee.id) ?? 0) * 10) / 10;
    const maxHours = employee.maxHoursPerWeek ?? 40;
    const projectedOvertime = Math.max(0, Math.round((weeklyHours + thisShiftHours - maxHours) * 10) / 10);
    const availabilityFit = availabilityFitForShift(availabilityByWorker.get(employee.id), shift);
    const unavailable = availabilityFit.fit === "unavailable";
    const overHours = weeklyHours + thisShiftHours > maxHours;
    const hardBlocked = onTimeOff || Boolean(conflict) || unavailable;
    const blocked = hardBlocked || !eligibility.credentialOk || !eligibility.qualificationOk;
    const eligibleToNotify = !hardBlocked && roleMatches && eligibility.credentialOk && eligibility.qualificationOk;

    let score = 40 + Math.round((employee.reliabilityScore ?? employee.attendanceScore ?? 80) * 0.3);
    if (roleMatches) score += 20;
    if (eligibility.qualificationStatus === "cleared") score += 8;
    if (eligibility.requiredCredentials.length > 0 && eligibility.credentialOk) score += 6;
    if (projectedOvertime === 0) score += 12;
    else score -= Math.min(20, Math.round(projectedOvertime * 2));
    if (weeklyHours < Math.max(24, maxHours - 8)) score += 5;
    if (onTimeOff) score -= 45;
    if (conflict) score -= 45;
    if (unavailable) score -= 40;
    if (!eligibility.qualificationOk) score -= 30;
    if (!eligibility.credentialOk) score -= 35;
    if (availabilityFit.fit === "partial") score = Math.round(score * 0.6);
    if (overHours) score -= 10;
    score = Math.max(blocked ? 10 : 1, Math.min(99, score));
    if (blocked) score = Math.min(score, 49);

    const parts: string[] = [];
    if (onTimeOff) parts.push(`Time off (${offMatch?.offType || "PTO"})`);
    else if (conflict) parts.push(`Conflict ${formatShiftRange(conflict.startTime, conflict.endTime)}`);
    else if (unavailable) parts.push(availabilityFit.reason || "Unavailable");
    else if (!eligibility.credentialOk) parts.push(eligibility.credentialLabel);
    else if (!eligibility.qualificationOk) parts.push(eligibility.qualificationLabel);
    else if (availabilityFit.reason) parts.push(availabilityFit.reason);
    else parts.push("Free");

    if (!roleMatches && employee.jobRole) parts.push(`Role: ${employee.jobRole}`);
    parts.push(`Reliability ${employee.reliabilityScore ?? employee.attendanceScore ?? 80}`);
    parts.push(projectedOvertime > 0 ? `+${projectedOvertime}h overtime` : `${maxHours}h limit`);

    results.push({
      employee,
      roleMatches,
      onTimeOff,
      timeOffLabel: offMatch?.offType || (onTimeOff ? "Time off" : null),
      conflict,
      weeklyHours,
      projectedOvertime,
      blocked,
      score,
      summaryLine: parts.join(" · "),
      qualificationStatus: eligibility.qualificationStatus,
      qualificationOk: eligibility.qualificationOk,
      qualificationLabel: eligibility.qualificationLabel,
      requiredCredentials: eligibility.requiredCredentials,
      missingCredentials: eligibility.missingCredentials,
      expiredCredentials: eligibility.expiredCredentials,
      credentialOk: eligibility.credentialOk,
      credentialLabel: eligibility.credentialLabel,
      requiresOverride: !hardBlocked && eligibility.requiresOverride,
      eligibleToNotify,
    });
  }

  return results.sort(
    (a, b) =>
      Number(a.blocked) - Number(b.blocked) ||
      Number(b.roleMatches) - Number(a.roleMatches) ||
      b.score - a.score ||
      a.weeklyHours - b.weeklyHours ||
      a.employee.name.localeCompare(b.employee.name)
  );
}
