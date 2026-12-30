import { addEasternDays, easternDateString, easternWallClockToDate, startOfEasternDay, startOfEasternWeek } from "@/lib/datetime/eastern";

export type CalendarRangeView = "day" | "week" | "month" | "custom";
export function calendarViewRange(view: Exclude<CalendarRangeView, "custom">, anchor: Date) {
  const day = startOfEasternDay(anchor);
  if (view === "day") return { start: day, end: day };
  if (view === "week") { const start = startOfEasternWeek(day); return { start, end: addEasternDays(start, 6) }; }
  const [year, month] = easternDateString(day).split("-").map(Number);
  return { start: easternWallClockToDate(year, month, 1), end: addEasternDays(easternWallClockToDate(year, month + 1, 1), -1) };
}

export type EmployeeQualificationSummary = {
  clearedClientIds: string[];
  pendingClientIds: string[];
  revokedClientIds: string[];
  clearedFacilityIds: string[];
  pendingFacilityIds: string[];
  revokedFacilityIds: string[];
};

export type EmployeeCredentialSummary = {
  approvedNames: string[];
  pendingNames: string[];
  expiredNames: string[];
};

export type EmployeeScheduleEmployee = {
  id: string;
  /** Candidate record used by worker profile routes; schedule mutations keep the employment ID. */
  profileId?: string | null;
  client?: string | null;
  location?: string | null;
  status?: string | null;
  name: string;
  jobRole: string;
  /** Linked job requisition when known (for job details navigation). */
  jobId: string | null;
  maxHoursPerWeek?: number;
  reliabilityScore?: number;
  attendanceScore?: number;
  primaryPosition?: string | null;
  qualifications?: EmployeeQualificationSummary;
  credentials?: EmployeeCredentialSummary;
};

export type ScheduleEmployeeFilters = { worker: string; client: string; position: string; location: string; status: string };
export function matchesScheduleEmployeeFilters(employee: EmployeeScheduleEmployee, filters: ScheduleEmployeeFilters) {
  return (filters.worker === "all" || employee.id === filters.worker) &&
    (filters.client === "all" || employee.client === filters.client) &&
    (filters.position === "all" || employee.jobRole === filters.position) &&
    (filters.location === "all" || employee.location === filters.location) &&
    (filters.status === "all" || employee.status === filters.status);
}

export type ShiftStatus = "open" | "offered" | "unconfirmed" | "confirmed" | "callout";

export type ShiftRepeatRule = "Weekly" | "Weekdays" | "Every other week";

export const SCHEDULE_SHIFT_TAGS = [
  "Night differential",
  "Weekend premium",
  "Float OK",
  "Orientation",
  "Cross-trained",
  "Holiday",
] as const;

export const SHIFT_TASK_LIMIT = 20;
export const SHIFT_TASK_MAX_LENGTH = 80;

export const SHIFT_COLOR_OPTIONS = [
  { value: "#155dfc", label: "Blue" },
  { value: "#047857", label: "Green" },
  { value: "#bc8b41", label: "Gold" },
  { value: "#7c3aed", label: "Purple" },
  { value: "#db2777", label: "Pink" },
  { value: "#0e7490", label: "Teal" },
] as const;

export type ShiftColor = (typeof SHIFT_COLOR_OPTIONS)[number]["value"];

const SHIFT_COLOR_VALUES = new Set<string>(SHIFT_COLOR_OPTIONS.map((option) => option.value));

export function normalizeShiftColor(value: string | null | undefined): ShiftColor | null {
  const color = value?.trim().toLowerCase() ?? "";
  return SHIFT_COLOR_VALUES.has(color) ? (color as ShiftColor) : null;
}

export function shiftAccentColor(shift: { color?: string | null }): ShiftColor | null {
  return normalizeShiftColor(shift.color);
}

export function commitShiftTaskDraft(tasks: string[], draft: string): string[] {
  const task = draft.trim().slice(0, SHIFT_TASK_MAX_LENGTH);
  if (!task || tasks.length >= SHIFT_TASK_LIMIT || /<\/?[a-z][^>]*>/i.test(task)) return tasks;
  if (tasks.some((item) => item.toLowerCase() === task.toLowerCase())) return tasks;
  return [...tasks, task];
}

export const SHIFT_REPEAT_OPTIONS: ReadonlyArray<ShiftRepeatRule> = [
  "Weekly",
  "Weekdays",
  "Every other week",
];

export const UNPAID_BREAK_OPTIONS = [0, 15, 30, 45, 60] as const;

export type OpenShiftPickupRule = "auto_confirm" | "approval";

export type OpenShiftState = "draft" | "posted" | "notified" | "claimed" | "filled" | "expired";

export type ShiftClaimStatus = "pending" | "approved" | "declined" | "withdrawn";

export type ShiftOfferStatus = "sent" | "accepted" | "declined" | "expired" | "withdrawn";

export type ShiftOfferMode = "top_3" | "team" | "direct";

export type ScheduleOpenShiftMeta = {
  id: string;
  shiftId: string;
  groupId: string | null;
  pickupRule: OpenShiftPickupRule;
  incentiveAmount: number | null;
  incentiveLabel: string | null;
  claimDeadline: string | null;
  state: OpenShiftState;
  notifiedWorkerIds: string[];
  notifiedAt: string | null;
  postedAt: string | null;
  closedAt: string | null;
  notes: string | null;
};

export type ScheduleShiftClaim = {
  id: string;
  openShiftId: string | null;
  shiftId: string;
  workerId: string;
  workerName: string;
  status: ShiftClaimStatus;
  note: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
};

export type ScheduleShiftOffer = {
  id: string;
  shiftId: string;
  workerId: string;
  workerName: string;
  offerBatchId: string;
  mode: ShiftOfferMode;
  status: ShiftOfferStatus;
  message: string | null;
  expiresAt: string | null;
  respondedAt: string | null;
  createdAt: string;
};

export type WorkerQualificationRecord = {
  id: string;
  workerId: string;
  clientId: string | null;
  facilityId: string | null;
  status: "cleared" | "pending" | "revoked";
  clearedAt: string | null;
  notes: string | null;
};

export type PositionRequiredCredential = {
  id: string;
  facilityId: string | null;
  positionTitle: string;
  credentialName: string;
  isMandatory: boolean;
};

export type FacilityDepartmentRow = {
  id: string;
  facilityId: string;
  departmentId: string;
  departmentName: string;
  positions: string[];
};

export type EmployeeScheduleShift = {
  id: string;
  /** Empty for an open shift that has not been assigned yet. */
  workerId: string;
  workDate: string;
  startTime: string;
  endTime: string;
  title: string;
  facilityId: string | null;
  facility: string;
  departmentId: string | null;
  department: string | null;
  ratePerHour: number | null;
  notes: string | null;
  status?: ShiftStatus;
  confirmationRequestedAt?: string | null;
  confirmedAt?: string | null;
  calloutBy?: string | null;
  calloutAt?: string | null;
  calloutReason?: string | null;
  tags?: string[];
  tasks?: string[];
  color?: string | null;
  unpaidBreakMinutes?: number;
  repeatRule?: ShiftRepeatRule | null;
  repeatDays?: number[];
  repeatWeeks?: number | null;
  billRatePerHour?: number | null;
  isPublished?: boolean;
  isDirty?: boolean;
  groupId?: string | null;
  seriesId?: string | null;
  timezone?: string | null;
  version?: number;
  openShift?: ScheduleOpenShiftMeta | null;
  pendingClaims?: ScheduleShiftClaim[];
  activeOffers?: ScheduleShiftOffer[];
  credentialOverride?: boolean;
  credentialOverrideReason?: string | null;
};

export function shiftHasUnpublishedChange(shift: Pick<EmployeeScheduleShift, "isDirty" | "isPublished">): boolean {
  return shift.isDirty === true || shift.isPublished === false;
}

export function effectiveShiftStatus(shift: Pick<EmployeeScheduleShift, "workerId" | "status">): ShiftStatus {
  if (shift.status) return shift.status;
  return shift.workerId?.trim() ? "confirmed" : "open";
}

export type ScheduleAvailabilityDay = {
  weekday: number;
  morning: boolean;
  afternoon: boolean;
  evening: boolean;
  overnight: boolean;
};

export type ScheduleUnavailableDate = {
  date: string;
  note: string | null;
};

export type ScheduleWorkerAvailability = {
  workerId: string;
  maxHoursPerWeek: number;
  days: ScheduleAvailabilityDay[];
  unavailableDates: string[];
  unavailableDateNotes?: ScheduleUnavailableDate[];
};

export type ScheduleWeeklyBudget = {
  facilityId: string;
  facilityName: string;
  timezone: string;
  weeklyBudgetAmount: number | null;
  weekAmount: number | null;
};

export type EmployeeScheduleWeekResponse = {
  employees: EmployeeScheduleEmployee[];
  shifts: EmployeeScheduleShift[];
  availability?: ScheduleWorkerAvailability[];
  budgets?: ScheduleWeeklyBudget[];
  unpublishedCount?: number;
  facilityDepartments?: FacilityDepartmentRow[];
  positionRequiredCredentials?: PositionRequiredCredential[];
  claims?: ScheduleShiftClaim[];
  offers?: ScheduleShiftOffer[];
  openShifts?: ScheduleOpenShiftMeta[];
  qualifications?: WorkerQualificationRecord[];
  meta: {
    tenantId: string;
    start: string;
    end: string;
    total: number;
    scope?: "full" | "grid" | "workers";
    /** Staffing Admin/Manager, or Scheduler with View billing. Omitted when unknown. */
    canViewBilling?: boolean;
    /** Only Admin/Owner/GodAdmin can override credential or clearance blocks. */
    canOverrideCredentials?: boolean;
    /** Location/client restrictions for scoped managers and branch staff. */
    locationScope?: {
      isScoped: boolean;
      facilityIds: string[];
      clientIds: string[];
    };
    schedulingRules?: {
      availabilityFeedsAutoFill: boolean;
      requireApprovedCredentials: boolean;
      availabilityChangesImmediate: boolean;
      maxHoursPerWeekDefault: number;
    };
  };
};

export type CreateEmployeeScheduleShiftInput = {
  workerId?: string | null;
  facilityId?: string | null;
  departmentId?: string | null;
  workDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  title?: string | null;
  ratePerHour?: number | string | null;
  notes?: string | null;
  status?: ShiftStatus | null;
  tags?: string[] | null;
  tasks?: string[] | null;
  color?: string | null;
  unpaidBreakMinutes?: number | string | null;
  repeatRule?: string | null;
  repeatDays?: Array<number | string> | null;
  repeatWeeks?: number | string | null;
  billRatePerHour?: number | string | null;
  seriesId?: string | null;
  groupId?: string | null;
  credentialOverride?: boolean;
  credentialOverrideReason?: string | null;
  availabilityOverride?: boolean;
  hoursOverride?: boolean;
};

export const SHIFT_REPEAT_WEEK_OPTIONS = [2, 4, 6, 8] as const;

export const SHIFT_REPEAT_WEEKDAYS = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 0, label: "Sun" },
] as const;

export function formatShiftRepeatDays(days: number[] | null | undefined): string {
  if (!days?.length) return "—";
  const selected = new Set(days);
  return SHIFT_REPEAT_WEEKDAYS.filter((item) => selected.has(item.day))
    .map((item) => item.label)
    .join(", ");
}

export function formatShiftRepeatWeeks(weeks: number | null | undefined): string {
  if (weeks == null) return "—";
  return weeks === 4 ? "Next 4 weeks" : `Next ${weeks} weeks`;
}

const SHIFT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseOptionalShiftUuid(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  return SHIFT_UUID_RE.test(trimmed) ? trimmed : null;
}

export type ParsedEmployeeScheduleShiftExtras = {
  status?: ShiftStatus;
  tags: string[];
  tasks: string[];
  color: ShiftColor | null;
  unpaidBreakMinutes: number;
  repeatRule: ShiftRepeatRule | null;
  repeatDays: number[];
  repeatWeeks: number | null;
  billRatePerHour: number | null;
  seriesId: string | null;
  groupId: string | null;
};

export function parseEmployeeScheduleShiftExtras(
  input: CreateEmployeeScheduleShiftInput
): { ok: true; value: ParsedEmployeeScheduleShiftExtras } | { ok: false; error: string } {
  const validStatuses = new Set<ShiftStatus>(["open", "offered", "unconfirmed", "confirmed", "callout"]);
  let status: ShiftStatus | undefined;
  if (input.status !== undefined && input.status !== null && String(input.status).trim() !== "") {
    const candidate = String(input.status).trim() as ShiftStatus;
    if (!validStatuses.has(candidate)) {
      return { ok: false, error: "Invalid shift status." };
    }
    status = candidate;
  }

  let unpaidBreakMinutes = 0;
  if (
    input.unpaidBreakMinutes !== undefined &&
    input.unpaidBreakMinutes !== null &&
    input.unpaidBreakMinutes !== ""
  ) {
    const mins =
      typeof input.unpaidBreakMinutes === "number"
        ? input.unpaidBreakMinutes
        : Number(input.unpaidBreakMinutes);
    if (!Number.isInteger(mins) || mins < 0 || mins > 240) {
      return { ok: false, error: "Unpaid break must be between 0 and 240 minutes." };
    }
    unpaidBreakMinutes = mins;
  }

  let repeatRule: ShiftRepeatRule | null = null;
  if (input.repeatRule !== undefined && input.repeatRule !== null && input.repeatRule.trim() !== "") {
    const rule = input.repeatRule.trim() as ShiftRepeatRule;
    if (!SHIFT_REPEAT_OPTIONS.includes(rule)) {
      return { ok: false, error: "Invalid repeat rule." };
    }
    repeatRule = rule;
  }

  const repeatDays = Array.isArray(input.repeatDays)
    ? Array.from(
        new Set(
          input.repeatDays
            .map((day) => (typeof day === "number" ? day : Number(day)))
            .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
        ),
      ).sort((a, b) => a - b)
    : [];
  if (Array.isArray(input.repeatDays) && input.repeatDays.length > 0 && repeatDays.length === 0) {
    return { ok: false, error: "Repeat days must be weekdays from Sunday to Saturday." };
  }

  let repeatWeeks: number | null = null;
  if (input.repeatWeeks !== undefined && input.repeatWeeks !== null && input.repeatWeeks !== "") {
    const weeks = typeof input.repeatWeeks === "number" ? input.repeatWeeks : Number(input.repeatWeeks);
    if (!SHIFT_REPEAT_WEEK_OPTIONS.includes(weeks as (typeof SHIFT_REPEAT_WEEK_OPTIONS)[number])) {
      return { ok: false, error: "Repeat horizon must be 2, 4, 6, or 8 weeks." };
    }
    repeatWeeks = weeks;
  }

  if (input.seriesId != null && String(input.seriesId).trim() && !parseOptionalShiftUuid(String(input.seriesId))) {
    return { ok: false, error: "Invalid shift series." };
  }
  if (input.groupId != null && String(input.groupId).trim() && !parseOptionalShiftUuid(String(input.groupId))) {
    return { ok: false, error: "Invalid shift group." };
  }

  let billRatePerHour: number | null = null;
  if (
    input.billRatePerHour !== undefined &&
    input.billRatePerHour !== null &&
    input.billRatePerHour !== ""
  ) {
    const rate =
      typeof input.billRatePerHour === "number"
        ? input.billRatePerHour
        : Number(input.billRatePerHour);
    if (!Number.isFinite(rate) || rate < 0) {
      return { ok: false, error: "Bill rate per hour must be a positive amount." };
    }
    billRatePerHour = Math.round(rate * 100) / 100;
  }

  const tags = Array.isArray(input.tags)
    ? Array.from(
        new Set(
          input.tags
            .map((tag) => String(tag ?? "").trim())
            .filter((tag) => tag.length > 0 && tag.length <= 48 && !/<\/?[a-z][^>]*>/i.test(tag))
        )
      ).slice(0, 12)
    : [];

  const rawTasks = Array.isArray(input.tasks) ? input.tasks : [];
  if (rawTasks.length > SHIFT_TASK_LIMIT) {
    return { ok: false, error: `A shift can include up to ${SHIFT_TASK_LIMIT} tasks.` };
  }
  const tasks: string[] = [];
  for (const item of rawTasks) {
    const task = String(item ?? "").trim();
    if (!task) continue;
    if (task.length > SHIFT_TASK_MAX_LENGTH) {
      return { ok: false, error: `Each task must be ${SHIFT_TASK_MAX_LENGTH} characters or fewer.` };
    }
    if (/<\/?[a-z][^>]*>/i.test(task)) {
      return { ok: false, error: "Tasks must be plain text without HTML tags." };
    }
    if (!tasks.some((existing) => existing.toLowerCase() === task.toLowerCase())) tasks.push(task);
  }

  let color: ShiftColor | null = null;
  if (input.color !== undefined && input.color !== null && String(input.color).trim() !== "") {
    color = normalizeShiftColor(String(input.color));
    if (!color) return { ok: false, error: "Choose a shift color from the available palette." };
  }

  return {
    ok: true,
    value: {
      status,
      tags,
      tasks,
      color,
      unpaidBreakMinutes,
      repeatRule,
      repeatDays,
      repeatWeeks,
      billRatePerHour,
      seriesId: parseOptionalShiftUuid(input.seriesId ?? null),
      groupId: parseOptionalShiftUuid(input.groupId ?? null),
    },
  };
}

export type ParsedEmployeeScheduleShift = {
  workerId: string | null;
  facilityId: string | null;
  departmentId: string | null;
  workDate: string;
  startTime: string;
  endTime: string;
  title: string;
  ratePerHour: number | null;
  notes: string | null;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

export function formatClockLabel(value: string | null | undefined): string {
  const raw = value?.trim() ?? "";
  if (!raw) return "—";
  const match = TIME_RE.exec(raw);
  if (!match) return raw;
  const hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return `${hour12}:${minute} ${suffix}`;
}

function wallClockMinutesOfDay(value: string): number | null {
  const clock = normalizeClock(value);
  if (!clock) return null;
  return clock.hour * 60 + clock.minute;
}

function formatDurationShort(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${mins}m`;
}

/**
 * Formats a shift's start/end clock times for display. When `workDate` is
 * provided and the shift crosses a DST transition, the actual elapsed time
 * (computed via `shiftIntervalMinutes`) differs from the naive wall-clock
 * delta, so we append a note (e.g. "(2h elapsed, DST)") to avoid showing a
 * range like "1:00 AM - 4:00 AM" with no indication that only 2 hours
 * actually passed (BUG-456).
 */
export function formatShiftRange(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
  workDate?: string
): string {
  const start = startTime ?? "";
  const end = endTime ?? "";
  if (!start || !end) return "—";
  const overnight = end.slice(0, 5) < start.slice(0, 5);
  const base = `${formatClockLabel(start)} - ${formatClockLabel(end)}${overnight ? " (next day)" : ""}`;
  if (!workDate) return base;

  const startMinutes = wallClockMinutesOfDay(start);
  const endMinutes = wallClockMinutesOfDay(end);
  const interval = shiftIntervalMinutes({ workDate, startTime: start, endTime: end });
  if (startMinutes === null || endMinutes === null || !interval) return base;

  const wallClockDelta = overnight ? endMinutes + 1440 - startMinutes : endMinutes - startMinutes;
  const elapsedMinutes = interval.end - interval.start;
  if (elapsedMinutes === wallClockDelta) return base;

  return `${base} (${formatDurationShort(elapsedMinutes)} elapsed, DST)`;
}

export type ShiftTimeWindow = {
  workDate: string;
  startTime: string;
  endTime: string;
};

export class EmployeeScheduleConflictError extends Error {
  readonly status = 409;
  readonly code: string;

  constructor(message: string, code = "SHIFT_OVERLAP") {
    super(message);
    this.name = "EmployeeScheduleConflictError";
    this.code = code;
  }
}

function normalizeClock(value: string): { hour: number; minute: number } | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/** Absolute minutes from UTC epoch in Eastern Time so overnight ranges and DST compare correctly. */
export function shiftIntervalMinutes(window: ShiftTimeWindow): { start: number; end: number } | null {
  if (!DATE_RE.test(window.workDate.trim())) return null;
  const startClock = normalizeClock(window.startTime);
  const endClock = normalizeClock(window.endTime);
  if (!startClock || !endClock) return null;

  const [year, month, day] = window.workDate.split("-").map(Number);
  const startDate = easternWallClockToDate(year, month, day, startClock.hour, startClock.minute);
  let endDate = easternWallClockToDate(year, month, day, endClock.hour, endClock.minute);
  // Overnight shifts store end_time earlier than start_time on the same work_date.
  if (endDate.getTime() <= startDate.getTime()) {
    const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
    endDate = easternWallClockToDate(
      nextDay.getUTCFullYear(),
      nextDay.getUTCMonth() + 1,
      nextDay.getUTCDate(),
      endClock.hour,
      endClock.minute
    );
  }
  const start = Math.floor(startDate.getTime() / 60_000);
  const end = Math.floor(endDate.getTime() / 60_000);
  return { start, end };
}

export function shiftsOverlap(a: ShiftTimeWindow, b: ShiftTimeWindow): boolean {
  const left = shiftIntervalMinutes(a);
  const right = shiftIntervalMinutes(b);
  if (!left || !right) return false;
  return left.start < right.end && right.start < left.end;
}

export type TimeOffSpan = {
  startDate: string;
  endDate: string;
  allDay?: boolean;
  startTime?: string | null;
  endTime?: string | null;
};

/** Returns true when an approved time-off span (all-day or partial) overlaps the shift window. */
export function timeOffOverlapsShift(
  off: TimeOffSpan,
  shift: Pick<EmployeeScheduleShift, "workDate" | "startTime" | "endTime">,
): boolean {
  const dateKey = shift.workDate.slice(0, 10);
  if (dateKey < off.startDate.slice(0, 10) || dateKey > off.endDate.slice(0, 10)) return false;
  if (off.allDay !== false || !off.startTime || !off.endTime) return true;
  return shiftsOverlap(
    { workDate: dateKey, startTime: off.startTime, endTime: off.endTime },
    { workDate: dateKey, startTime: shift.startTime, endTime: shift.endTime },
  );
}

export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatEmployeeShiftOverlapMessage(conflict: {
  title: string;
  workDate: string;
  startTime: string;
  endTime: string;
}): string {
  const title = conflict.title.trim() || "another shift";
  return (
    `This worker is already booked for "${title}" ` +
    `(${formatShiftRange(conflict.startTime, conflict.endTime, conflict.workDate)}) on ${conflict.workDate}. ` +
    `Choose a different time or worker.`
  );
}

export function parseEmployeeScheduleShiftInput(
  input: CreateEmployeeScheduleShiftInput
): { ok: true; value: ParsedEmployeeScheduleShift } | { ok: false; error: string } {
  const title = input.title?.trim() ?? "";
  if (!title) return { ok: false, error: "Shift title is required." };
  if (title.length > 120) return { ok: false, error: "Shift title must be 120 characters or fewer." };
  if (/<\/?[a-z][^>]*>/i.test(title)) return { ok: false, error: "Shift title must be plain text without HTML tags." };

  const workerId = input.workerId?.trim() || null;

  const workDate = input.workDate?.trim() ?? "";
  if (!DATE_RE.test(workDate)) return { ok: false, error: "A valid shift date is required." };

  const startMatch = TIME_RE.exec(input.startTime?.trim() ?? "");
  const endMatch = TIME_RE.exec(input.endTime?.trim() ?? "");
  if (!startMatch || !endMatch) return { ok: false, error: "Start and end times are required." };

  const startTime = `${startMatch[1]}:${startMatch[2]}:00`;
  const endTime = `${endMatch[1]}:${endMatch[2]}:00`;
  if (startTime === endTime) return { ok: false, error: "Start and end times must be different." };

  let ratePerHour: number | null = null;
  if (input.ratePerHour !== null && input.ratePerHour !== undefined && input.ratePerHour !== "") {
    const rate = typeof input.ratePerHour === "number" ? input.ratePerHour : Number(input.ratePerHour);
    if (!Number.isFinite(rate) || rate < 0) {
      return { ok: false, error: "Rate per hour must be a positive amount." };
    }
    ratePerHour = Math.round(rate * 100) / 100;
  }

  const notes = input.notes?.trim() || null;
  if (notes) {
    if (notes.length > 2000) {
      return { ok: false, error: "Notes must be 2000 characters or fewer." };
    }
    if (/<\/?[a-z][^>]*>/i.test(notes)) {
      return { ok: false, error: "Notes must be plain text without HTML tags." };
    }
  }

  return {
    ok: true,
    value: {
      workerId,
      facilityId: input.facilityId?.trim() || null,
      departmentId: input.departmentId?.trim() || null,
      workDate,
      startTime,
      endTime,
      title,
      ratePerHour,
      notes,
    },
  };
}
