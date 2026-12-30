import { easternDateString, startOfEasternWeek } from "@/lib/datetime/eastern";
import {
  formatShiftRange,
  shiftIntervalMinutes,
  shiftsOverlap,
  timeOffOverlapsShift,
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
  allDay?: boolean;
  startTime?: string | null;
  endTime?: string | null;
};

export type RankedWorkerMatch = {
  employee: EmployeeScheduleEmployee;
  roleMatches: boolean;
  onTimeOff: boolean;
  timeOffLabel: string | null;
  conflict: EmployeeScheduleShift | null;
  weeklyHours: number;
  projectedHours: number;
  projectedOvertime: number;
  distanceMiles: number | null;
  availabilityLabel: string;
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

/** Great-circle distance in miles. Returns null when either point is missing. */
export function milesBetween(
  fromLat: number | null | undefined,
  fromLng: number | null | undefined,
  toLat: number | null | undefined,
  toLng: number | null | undefined
): number | null {
  if (
    typeof fromLat !== "number" ||
    typeof fromLng !== "number" ||
    typeof toLat !== "number" ||
    typeof toLng !== "number" ||
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLng) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLng)
  ) {
    return null;
  }
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const earthMiles = 3958.8;
  const dLat = toRad(toLat - fromLat);
  const dLng = toRad(toLng - fromLng);
  const hav =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(fromLat)) * Math.cos(toRad(toLat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * earthMiles * Math.asin(Math.min(1, Math.sqrt(hav))) * 10) / 10;
}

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

function overtimeScore(projectedHours: number): number {
  if (projectedHours > 40) return 20;
  if (projectedHours >= 36) return 60;
  return 100;
}

function distanceScore(miles: number | null): number {
  if (miles == null) return 100;
  return 100 - (Math.min(miles, 45) / 45) * 100;
}

function reliabilityWord(score: number): string | null {
  if (score >= 96) return "very reliable";
  if (score >= 88) return "reliable";
  return null;
}

/**
 * Ranks workers for a shift using credentials, clearance or training, availability,
 * hours, overlap and time off. Score follows FSD 5.3.3.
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
  distanceMilesByWorkerId?: ReadonlyMap<string, number | null> | Record<string, number | null>;
  requireApprovedCredentials?: boolean;
  availabilityFeedsAutoFill?: boolean;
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
    distanceMilesByWorkerId,
    requireApprovedCredentials = true,
    availabilityFeedsAutoFill = true,
  } = input;
  const availabilityByWorker = new Map(availability.map((item) => [item.workerId, item]));
  const dateKey = shift.workDate.slice(0, 10);
  const targetWeekKey = weekKeyForDate(dateKey);
  const thisShiftHours = shiftHours(shift);
  const distanceOf = (workerId: string): number | null => {
    if (!distanceMilesByWorkerId) return null;
    if (distanceMilesByWorkerId instanceof Map) return distanceMilesByWorkerId.get(workerId) ?? null;
    return (distanceMilesByWorkerId as Record<string, number | null>)[workerId] ?? null;
  };

  const positionOf = (employee: EmployeeScheduleEmployee) =>
    employee.primaryPosition?.trim() || employee.jobRole;
  const positionMatched = employees.filter((employee) => rolesMatch(positionOf(employee), shift.title));
  // Free-text shift titles that match nobody still need an assignable pool.
  const candidates = positionMatched.length ? positionMatched : employees;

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
  for (const employee of candidates) {
    if (shift.workerId && employee.id === shift.workerId && isShiftFilled(shift)) continue;
    if (shift.calloutBy && employee.id === shift.calloutBy) continue;

    const roleMatches = rolesMatch(positionOf(employee), shift.title);
    const workerIds = new Set([employee.id, employee.profileId].filter(Boolean));
    const offMatch = offRecords.find(
      (record) =>
        workerIds.has(record.workerId) &&
        timeOffOverlapsShift(record, { workDate: dateKey, startTime: shift.startTime, endTime: shift.endTime })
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
      requireApprovedCredentials,
    });

    const weeklyHours = Math.round((hoursByWorker.get(employee.id) ?? 0) * 10) / 10;
    const maxHours = employee.maxHoursPerWeek ?? 40;
    const projectedHours = Math.round((weeklyHours + thisShiftHours) * 10) / 10;
    const projectedOvertime = Math.max(0, Math.round((projectedHours - maxHours) * 10) / 10);
    const availabilityFit = availabilityFitForShift(availabilityByWorker.get(employee.id), shift);
    const unavailable = availabilityFeedsAutoFill && availabilityFit.fit === "unavailable";
    const hardBlocked = onTimeOff || Boolean(conflict) || unavailable;
    const blocked = hardBlocked || !eligibility.credentialOk || !eligibility.qualificationOk;
    const eligibleToNotify =
      !hardBlocked &&
      (!availabilityFeedsAutoFill || availabilityFit.fit === "available") &&
      roleMatches &&
      eligibility.credentialOk &&
      eligibility.qualificationOk &&
      projectedHours <= maxHours;

    const reliability = isSmb
      ? (employee.attendanceScore ?? employee.reliabilityScore ?? 80)
      : (employee.reliabilityScore ?? employee.attendanceScore ?? 80);
    const miles = isSmb ? null : distanceOf(employee.id);
    const oS = overtimeScore(projectedHours);
    const rawScore = isSmb
      ? 0.4 * reliability + 0.35 * oS + 0.25 * (blocked ? 0 : 100)
      : 0.4 * reliability + 0.25 * distanceScore(miles) + 0.2 * oS + 0.15 * (blocked ? 0 : 100);
    let score = Math.round(rawScore);
    if (availabilityFit.fit === "partial" && !blocked) score = Math.round(score * 0.6);
    score = Math.max(1, Math.min(99, score));
    if (blocked) score = Math.min(score, 49);

    const parts: string[] = [];
    if (!eligibility.qualificationOk) parts.push(eligibility.qualificationLabel);
    else if (!eligibility.credentialOk) parts.push(eligibility.credentialLabel);
    else if (unavailable) parts.push(availabilityFit.reason || "Unavailable");
    else if (onTimeOff) parts.push(`On time off (${offMatch?.offType || "PTO"})`);
    else if (conflict) parts.push(`Already booked ${formatShiftRange(conflict.startTime, conflict.endTime)}`);
    else if (!roleMatches) parts.push(`Role: ${positionOf(employee) || "Other"}`);
    else {
      parts.push("Free");
      parts.push(projectedOvertime > 0 ? `+${projectedOvertime}h overtime` : "no overtime");
      if (!isSmb && miles != null) parts.push(`${miles} mi`);
      const word = reliabilityWord(reliability);
      if (word) parts.push(word);
    }
    if (availabilityFit.fit === "partial" && !blocked && availabilityFit.reason) parts.push(availabilityFit.reason);

    results.push({
      employee,
      roleMatches,
      onTimeOff,
      timeOffLabel: offMatch?.offType || (onTimeOff ? "Time off" : null),
      conflict,
      weeklyHours,
      projectedHours,
      projectedOvertime,
      distanceMiles: miles,
      availabilityLabel: onTimeOff
        ? offMatch?.offType || "Time off"
        : conflict
          ? "Conflict"
          : unavailable
            ? "Unavailable"
            : availabilityFit.fit === "partial"
              ? "Partial"
              : "Free",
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
      requiresOverride: !hardBlocked && roleMatches && eligibility.requiresOverride,
      eligibleToNotify,
    });
  }

  return results.sort(
    (a, b) =>
      Number(a.blocked) - Number(b.blocked) ||
      b.score - a.score ||
      a.weeklyHours - b.weeklyHours ||
      a.employee.name.localeCompare(b.employee.name)
  );
}
