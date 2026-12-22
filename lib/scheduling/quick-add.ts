const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::\d{2})?$/;

export const QUICK_ADD_MAX_SLOTS = 20;
export const QUICK_ADD_MAX_MINUTES = 16 * 60;
export const QUICK_ADD_MAX_DATES = 14;

export class QuickAddValidationError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 400, code = "invalid_quick_add") {
    super(message);
    this.name = "QuickAddValidationError";
    this.status = status;
    this.code = code;
  }
}

export type QuickAddBatchInput = {
  workDates?: unknown;
  slots?: unknown;
  title?: unknown;
  facilityId?: unknown;
  departmentId?: unknown;
  startTime?: unknown;
  endTime?: unknown;
};

export type ParsedQuickAddBatch = {
  workDates: string[];
  slots: number;
  title: string;
  facilityId: string;
  departmentId: string | null;
  startTime: string;
  endTime: string;
};

function clockMinutes(value: string): number | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

export function quickAddDurationMinutes(startTime: string, endTime: string): number | null {
  const start = clockMinutes(startTime);
  const end = clockMinutes(endTime);
  if (start === null || end === null) return null;
  const duration = end <= start ? end + 24 * 60 - start : end - start;
  return duration > 0 ? duration : null;
}

function normalizeClock(value: string): string | null {
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59 || minute % 30 !== 0) return null;
  return `${match[1]}:${match[2]}:00`;
}

export function parseQuickAddBatchInput(
  input: QuickAddBatchInput
): { ok: true; value: ParsedQuickAddBatch } | { ok: false; error: string; status: number; code: string } {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return { ok: false, error: "Shift title is required.", status: 400, code: "invalid_quick_add" };
  if (title.length > 120) {
    return { ok: false, error: "Shift title must be 120 characters or fewer.", status: 400, code: "invalid_quick_add" };
  }

  const facilityId = typeof input.facilityId === "string" ? input.facilityId.trim() : "";
  if (!facilityId) return { ok: false, error: "A location is required.", status: 400, code: "invalid_quick_add" };

  const departmentId =
    typeof input.departmentId === "string" && input.departmentId.trim() ? input.departmentId.trim() : null;

  const rawDates = Array.isArray(input.workDates) ? input.workDates : [];
  const workDates = Array.from(
    new Set(
      rawDates
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter((value) => DATE_RE.test(value))
    )
  ).sort();
  if (workDates.length === 0) {
    return { ok: false, error: "Choose at least one day.", status: 400, code: "invalid_quick_add" };
  }
  if (workDates.length > QUICK_ADD_MAX_DATES) {
    return { ok: false, error: "Quick add can cover 14 days or fewer.", status: 400, code: "invalid_quick_add" };
  }

  const slots = typeof input.slots === "number" ? input.slots : Number(input.slots);
  if (!Number.isInteger(slots) || slots < 1) {
    return { ok: false, error: "Slots must be at least 1.", status: 400, code: "invalid_quick_add" };
  }
  if (slots > QUICK_ADD_MAX_SLOTS) {
    return {
      ok: false,
      error: "Quick add supports 20 slots or fewer.",
      status: 422,
      code: "too_many_slots",
    };
  }

  const startTime = typeof input.startTime === "string" ? normalizeClock(input.startTime) : null;
  const endTime = typeof input.endTime === "string" ? normalizeClock(input.endTime) : null;
  if (!startTime || !endTime) {
    return { ok: false, error: "Start and end times must use 30-minute steps.", status: 400, code: "invalid_quick_add" };
  }
  const duration = quickAddDurationMinutes(startTime, endTime);
  if (duration === null) {
    return { ok: false, error: "End time must be after the start time.", status: 400, code: "invalid_quick_add" };
  }
  if (duration > QUICK_ADD_MAX_MINUTES) {
    return {
      ok: false,
      error: "A shift can be 16 hours or shorter.",
      status: 422,
      code: "shift_too_long",
    };
  }

  return {
    ok: true,
    value: { workDates, slots, title, facilityId, departmentId, startTime, endTime },
  };
}
