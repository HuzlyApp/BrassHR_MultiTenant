import type { EmployeeScheduleShift, ScheduleAvailabilityDay, ScheduleWorkerAvailability } from "./employee-schedule";

export const AVAILABILITY_BANDS = ["morning", "afternoon", "evening", "overnight"] as const;
export type AvailabilityBand = (typeof AVAILABILITY_BANDS)[number];

export const DEFAULT_AVAILABILITY_DAY: Omit<ScheduleAvailabilityDay, "weekday"> = {
  morning: true,
  afternoon: true,
  evening: true,
  overnight: false,
};

export function defaultAvailabilityDays(): ScheduleAvailabilityDay[] {
  return Array.from({ length: 7 }, (_, weekday) => ({ weekday, ...DEFAULT_AVAILABILITY_DAY }));
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.slice(0, 5).split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/** Bands a shift overlaps. Overnight is 12a–6a, morning 6a–12p, afternoon 12p–6p, evening 6p–12a. */
export function bandsForShift(shift: Pick<EmployeeScheduleShift, "startTime" | "endTime">): AvailabilityBand[] {
  const start = minutesOf(shift.startTime);
  let end = minutesOf(shift.endTime);
  if (end <= start) end += 24 * 60;
  const windows: Array<{ band: AvailabilityBand; from: number; to: number }> = [
    { band: "overnight", from: 0, to: 6 * 60 },
    { band: "morning", from: 6 * 60, to: 12 * 60 },
    { band: "afternoon", from: 12 * 60, to: 18 * 60 },
    { band: "evening", from: 18 * 60, to: 24 * 60 },
    { band: "overnight", from: 24 * 60, to: 30 * 60 },
  ];
  const hits = new Set<AvailabilityBand>();
  for (const window of windows) {
    if (start < window.to && end > window.from) hits.add(window.band);
  }
  return [...hits];
}

export function weekdayIndex(isoDate: string): number {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1)).getUTCDay();
}

export type AvailabilityFit = "available" | "partial" | "unavailable";

export function availabilityFitForShift(
  availability: ScheduleWorkerAvailability | undefined,
  shift: Pick<EmployeeScheduleShift, "workDate" | "startTime" | "endTime">
): { fit: AvailabilityFit; reason: string | null } {
  const dateKey = shift.workDate.slice(0, 10);
  if (availability?.unavailableDates.includes(dateKey)) {
    return { fit: "unavailable", reason: `Unavailable ${dateKey} (set by worker)` };
  }
  const weekday = weekdayIndex(dateKey);
  const day = availability?.days.find((item) => item.weekday === weekday) ?? {
    weekday,
    ...DEFAULT_AVAILABILITY_DAY,
  };
  const needed = bandsForShift(shift);
  const open = needed.filter((band) => day[band]);
  if (open.length === 0) {
    return { fit: "unavailable", reason: `Unavailable ${dateKey} (set by worker)` };
  }
  if (open.length < needed.length) {
    const closed = needed.filter((band) => !day[band]);
    return { fit: "partial", reason: `Unavailable for ${closed.join(", ")}` };
  }
  return { fit: "available", reason: null };
}

export function paidShiftHours(shift: Pick<EmployeeScheduleShift, "startTime" | "endTime" | "unpaidBreakMinutes">): number {
  const start = minutesOf(shift.startTime);
  let end = minutesOf(shift.endTime);
  if (end <= start) end += 24 * 60;
  const breakMins =
    typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes)
      ? Math.max(0, shift.unpaidBreakMinutes)
      : 0;
  return Math.max(0, end - start - breakMins) / 60;
}
