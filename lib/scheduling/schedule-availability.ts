import type { EmployeeScheduleShift, ScheduleAvailabilityDay, ScheduleWorkerAvailability } from "./employee-schedule";

export const AVAILABILITY_BANDS = ["morning", "afternoon", "evening", "overnight"] as const;
export type AvailabilityBand = (typeof AVAILABILITY_BANDS)[number];

/** Until part-of-day slots are saved, a day counts as available all day, including overnight. */
export const DEFAULT_AVAILABILITY_DAY: Omit<ScheduleAvailabilityDay, "weekday"> = {
  morning: true,
  afternoon: true,
  evening: true,
  overnight: true,
};

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function availabilityDateLabel(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  const weekday = WEEKDAY_SHORT[new Date(Date.UTC(year, (month || 1) - 1, day || 1)).getUTCDay()] ?? "Day";
  return `${weekday} ${MONTH_SHORT[(month || 1) - 1] ?? ""} ${day || ""}`.trim();
}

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
  const label = availabilityDateLabel(dateKey);
  if (availability?.unavailableDates.includes(dateKey)) {
    const note = availability.unavailableDateNotes?.find((item) => item.date === dateKey)?.note?.trim();
    return {
      fit: "unavailable",
      reason: note ? `Unavailable ${label} (set by worker · ${note})` : `Unavailable ${label} (set by worker)`,
    };
  }
  const weekday = weekdayIndex(dateKey);
  const day = availability?.days.find((item) => item.weekday === weekday) ?? {
    weekday,
    ...DEFAULT_AVAILABILITY_DAY,
  };
  const needed = bandsForShift(shift);
  const open = needed.filter((band) => day[band]);
  if (open.length === 0) {
    return { fit: "unavailable", reason: `Unavailable ${label} (set by worker)` };
  }
  if (open.length < needed.length) {
    const closed = needed.filter((band) => !day[band]);
    const afterNoon = closed.includes("afternoon") || closed.includes("evening") || closed.includes("overnight");
    const reason = afterNoon && !closed.includes("morning")
      ? `Unavailable ${WEEKDAY_SHORT[weekday]} after 12 pm`
      : `Unavailable ${WEEKDAY_SHORT[weekday]} for ${closed.join(", ")}`;
    return { fit: "partial", reason };
  }
  return { fit: "available", reason: null };
}

export function workerAvailableForWholeShift(
  availability: ScheduleWorkerAvailability | undefined,
  shift: Pick<EmployeeScheduleShift, "workDate" | "startTime" | "endTime">,
): boolean {
  return availabilityFitForShift(availability, shift).fit === "available";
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
