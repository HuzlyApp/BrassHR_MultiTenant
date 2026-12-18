/**
 * Coverage grid model for the admin Week View (reference: docs/html-reference-ui-docs,
 * "Schedule" coverage grid). Pure helpers only — no React, no Supabase — so the grouping,
 * fill-rate and overtime maths are unit-testable.
 *
 * Every schedule row is one slot: a shift with a worker is "filled", a shift without one is open.
 * Rows are grouped Client → Location → Department → Position (position = shift title / role).
 */
import { addEasternDays, easternDateString, startOfEasternDay, startOfEasternWeek } from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  shiftIntervalMinutes,
  shiftsOverlap,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
} from "@/lib/scheduling/employee-schedule";

export type CoverageLevel = "full" | "partial" | "gap" | "empty";

export type CoverageStats = { need: number; filled: number; open: number; pct: number };

export type CoverageRow = {
  key: string;
  position: string;
  abbreviation: string;
  departmentId: string | null;
  department: string | null;
  facilityId: string | null;
  /** Shifts per Eastern date key (YYYY-MM-DD), sorted by start time. */
  cells: Map<string, EmployeeScheduleShift[]>;
  stats: CoverageStats;
};

export type CoverageDepartment = { id: string | null; name: string | null; rows: CoverageRow[]; stats: CoverageStats };

export type CoverageLocation = {
  id: string;
  facilityId: string | null;
  name: string;
  departments: CoverageDepartment[];
  stats: CoverageStats;
};

export type CoverageGroup = {
  /** null when the tenant has no client tier (SMB, or Staffing with no clients). */
  client: { id: string; name: string } | null;
  locations: CoverageLocation[];
  stats: CoverageStats;
};

export type CoverageFacility = { id: string; name: string; clientId?: string | null };
export type CoverageClient = { id: string; name: string };

export const NO_LOCATION_ID = "__none__";
const OTHER_CLIENT_ID = "__other__";

export function isShiftFilled(shift: Pick<EmployeeScheduleShift, "workerId">): boolean {
  return Boolean(shift.workerId?.trim());
}

/** `row.key` already contains `|`, so cell keys use `::` before the date. */
export function coverageCellKey(rowKey: string, dateKey: string) {
  return `${rowKey}::${dateKey}`;
}

export function parseCoverageCellKey(key: string): { rowKey: string; dateKey: string } {
  const index = key.lastIndexOf("::");
  if (index < 0) return { rowKey: key, dateKey: "" };
  return { rowKey: key.slice(0, index), dateKey: key.slice(index + 2) };
}

export function coverageStats(shifts: ReadonlyArray<Pick<EmployeeScheduleShift, "workerId">>): CoverageStats {
  const need = shifts.length;
  const filled = shifts.filter(isShiftFilled).length;
  return { need, filled, open: need - filled, pct: need ? Math.round((filled / need) * 100) : 0 };
}

/** Same thresholds as the reference: 100% green, ≥50% amber, below that red. */
export function coverageLevel(need: number, filled: number): CoverageLevel {
  if (!need) return "empty";
  const ratio = filled / need;
  if (ratio >= 1) return "full";
  if (ratio >= 0.5) return "partial";
  return "gap";
}

/** Prototype default: Coverage summary stays hidden until the user turns it on. */
export const COVERAGE_SUMMARY_STORAGE_KEY = "brasshr.cov";

export function readCoverageSummaryPreference(): boolean {
  try {
    return localStorage.getItem(COVERAGE_SUMMARY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeCoverageSummaryPreference(on: boolean): void {
  try {
    localStorage.setItem(COVERAGE_SUMMARY_STORAGE_KEY, on ? "1" : "0");
  } catch {
    /* Private mode or blocked storage should not break the schedule. */
  }
}

export function coverageSummaryLabel(stats: CoverageStats): string {
  if (!stats.need) return "No shifts";
  return `${stats.pct}% filled · ${stats.open ? `${stats.open} to cover` : "fully covered"}`;
}

export type Coverage24Kind = "c" | "o" | "g";
export type Coverage24Run = { kind: Coverage24Kind; start: number; end: number };

function clockHours(value: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return null;
  return Number(match[1]) + Number(match[2]) / 60;
}

/**
 * 24-hour coverage runs for a cell (prototype `cov24`): filled hours, open hours,
 * and gaps between the earliest start and latest end.
 */
export function coverage24Runs(
  shifts: ReadonlyArray<Pick<EmployeeScheduleShift, "workerId" | "startTime" | "endTime">>
): Coverage24Run[] {
  if (!shifts.length) return [];
  const hours = new Array<0 | 1 | 2>(24).fill(0);
  const windows: Array<{ start: number; end: number }> = [];
  for (const shift of shifts) {
    const start = clockHours(shift.startTime);
    let end = clockHours(shift.endTime);
    if (start == null || end == null) continue;
    if (end <= start) end += 24;
    windows.push({ start, end });
    const mark: 1 | 2 = isShiftFilled(shift) ? 2 : 1;
    for (let hour = Math.floor(start); hour < Math.ceil(end); hour += 1) {
      const index = ((hour % 24) + 24) % 24;
      hours[index] = Math.max(hours[index], mark) as 0 | 1 | 2;
    }
  }
  if (!windows.length) return [];
  const lo = Math.min(...windows.map((window) => window.start));
  const hi = Math.max(...windows.map((window) => window.end));
  const inWindow = (hour: number) => (hour >= lo && hour < hi) || (hour + 24 >= lo && hour + 24 < hi);
  const runs: Array<{ kind: Coverage24Kind | "n"; start: number; end: number }> = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const kind: Coverage24Kind | "n" = hours[hour] === 2 ? "c" : hours[hour] === 1 ? "o" : inWindow(hour) ? "g" : "n";
    const current = runs.at(-1);
    if (current && current.kind === kind) current.end = hour + 1;
    else runs.push({ kind, start: hour, end: hour + 1 });
  }
  return runs.filter((run): run is Coverage24Run => run.kind !== "n");
}

function hourRangeLabel(start: number, end: number): string {
  const clock = (hour: number) => {
    const wrapped = ((hour % 24) + 24) % 24;
    const suffix = wrapped >= 12 ? "p" : "a";
    const hour12 = wrapped % 12 === 0 ? 12 : wrapped % 12;
    return `${hour12}${suffix}`;
  };
  return `${clock(start)}–${clock(end)}`;
}

export function coverage24Label(runs: Coverage24Run[]): string {
  const covered = runs.filter((run) => run.kind === "c").map((run) => hourRangeLabel(run.start, run.end));
  const open = runs.filter((run) => run.kind === "o").map((run) => hourRangeLabel(run.start, run.end));
  const gap = runs.filter((run) => run.kind === "g").map((run) => hourRangeLabel(run.start, run.end));
  return `24-hour coverage · covered ${covered.join(", ") || "none"}${open.length ? ` · open ${open.join(", ")}` : ""}${gap.length ? ` · gap ${gap.join(", ")}` : ""}`;
}

const KNOWN_ABBREVIATIONS: Array<[RegExp, string]> = [
  [/registered nurse|\brn\b/i, "RN"],
  [/practical nurse|vocational nurse|\blpn\b|\blvn\b/i, "LPN"],
  [/nursing assistant|nurse aide|\bcna\b/i, "CNA"],
  [/medication aide|med aide|\bcma\b/i, "CMA"],
  [/receptionist|front desk/i, "REC"],
  [/\bcook\b|chef/i, "COOK"],
  [/kitchen aide|dietary aide/i, "AIDE"],
  [/caregiver/i, "CG"],
  [/home health/i, "HHA"],
];

export function positionAbbreviation(position: string): string {
  const value = position.trim();
  if (!value) return "—";
  for (const [pattern, abbreviation] of KNOWN_ABBREVIATIONS) if (pattern.test(value)) return abbreviation;
  const words = value.split(/[\s/-]+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.slice(0, 3).map((word) => word[0]).join("").toUpperCase();
}

/** "06:00" → "6a", "14:30" → "2:30p" (compact label used inside grid cells). */
export function shortClockLabel(value: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return "";
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? "p" : "a";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}${minutes === "00" ? "" : `:${minutes}`}${suffix}`;
}

export function shortShiftRange(startTime: string | null | undefined, endTime: string | null | undefined): string {
  const start = shortClockLabel(startTime);
  const end = shortClockLabel(endTime);
  return start && end ? `${start}–${end}` : start || end;
}

export function shiftPosition(shift: Pick<EmployeeScheduleShift, "title">): string {
  return shift.title?.trim() || "Shift";
}

function compareText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b, undefined, { sensitivity: "base" });
}

export function buildCoverageGroups(input: {
  shifts: ReadonlyArray<EmployeeScheduleShift>;
  facilities: ReadonlyArray<CoverageFacility>;
  clients: ReadonlyArray<CoverageClient>;
  /** SMB has no client tier; Staffing groups locations under their client. */
  groupByClient: boolean;
  /** When false, rows under each location are shown without department sub-headers. */
  groupByDepartment?: boolean;
}): CoverageGroup[] {
  const facilityById = new Map(input.facilities.map((facility) => [facility.id, facility]));
  const clientById = new Map(input.clients.map((client) => [client.id, client]));

  const locations = new Map<string, { facilityId: string | null; name: string; rows: Map<string, CoverageRow> }>();
  for (const shift of input.shifts) {
    const facilityId = shift.facilityId?.trim() || null;
    const locationId = facilityId ?? NO_LOCATION_ID;
    let location = locations.get(locationId);
    if (!location) {
      const name = facilityId
        ? facilityById.get(facilityId)?.name || shift.facility || "Location"
        : "No location";
      location = { facilityId, name, rows: new Map() };
      locations.set(locationId, location);
    }
    const position = shiftPosition(shift);
    const useDepartment = input.groupByDepartment !== false;
    const departmentId = useDepartment ? shift.departmentId?.trim() || null : null;
    const departmentName = useDepartment ? shift.department?.trim() || null : null;
    const rowKey = `${locationId}|${departmentId ?? ""}|${position.toLowerCase()}`;
    let row = location.rows.get(rowKey);
    if (!row) {
      row = {
        key: rowKey,
        position,
        abbreviation: positionAbbreviation(position),
        departmentId,
        department: departmentName,
        facilityId,
        cells: new Map(),
        stats: coverageStats([]),
      };
      location.rows.set(rowKey, row);
    }
    const dateKey = shift.workDate.slice(0, 10);
    const cell = row.cells.get(dateKey) ?? [];
    cell.push(shift);
    row.cells.set(dateKey, cell);
  }

  const builtLocations: Array<CoverageLocation & { clientId: string | null }> = [];
  for (const [id, location] of locations) {
    const rows = [...location.rows.values()];
    const allShifts: EmployeeScheduleShift[] = [];
    for (const row of rows) {
      const rowShifts: EmployeeScheduleShift[] = [];
      for (const [dateKey, cell] of row.cells) {
        cell.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
        row.cells.set(dateKey, cell);
        rowShifts.push(...cell);
      }
      row.stats = coverageStats(rowShifts);
      allShifts.push(...rowShifts);
    }
    rows.sort((a, b) => compareText(a.department, b.department) || compareText(a.position, b.position));

    const departments: CoverageDepartment[] = [];
    for (const row of rows) {
      const last = departments.at(-1);
      if (last && last.id === row.departmentId) last.rows.push(row);
      else departments.push({ id: row.departmentId, name: row.department, rows: [row], stats: coverageStats([]) });
    }
    for (const department of departments) {
      department.stats = coverageStats(department.rows.flatMap((row) => [...row.cells.values()].flat()));
    }

    const clientId = location.facilityId ? facilityById.get(location.facilityId)?.clientId?.trim() || null : null;
    builtLocations.push({ id, facilityId: location.facilityId, name: location.name, departments, stats: coverageStats(allShifts), clientId });
  }
  builtLocations.sort((a, b) => {
    if (a.id === NO_LOCATION_ID) return 1;
    if (b.id === NO_LOCATION_ID) return -1;
    return compareText(a.name, b.name);
  });

  const strip = (location: CoverageLocation & { clientId: string | null }): CoverageLocation => ({
    id: location.id,
    facilityId: location.facilityId,
    name: location.name,
    departments: location.departments,
    stats: location.stats,
  });
  const groupStats = (list: CoverageLocation[]) =>
    list.reduce<CoverageStats>((acc, location) => {
      const need = acc.need + location.stats.need;
      const filled = acc.filled + location.stats.filled;
      return { need, filled, open: need - filled, pct: need ? Math.round((filled / need) * 100) : 0 };
    }, coverageStats([]));

  if (!input.groupByClient || input.clients.length === 0) {
    const list = builtLocations.map(strip);
    return list.length ? [{ client: null, locations: list, stats: groupStats(list) }] : [];
  }

  const byClient = new Map<string, CoverageLocation[]>();
  for (const location of builtLocations) {
    const key = location.clientId && clientById.has(location.clientId) ? location.clientId : OTHER_CLIENT_ID;
    const list = byClient.get(key) ?? [];
    list.push(strip(location));
    byClient.set(key, list);
  }
  return [...byClient.entries()]
    .map(([clientId, list]) => ({
      client: clientId === OTHER_CLIENT_ID ? { id: OTHER_CLIENT_ID, name: "Other locations" } : clientById.get(clientId)!,
      locations: list,
      stats: groupStats(list),
    }))
    .sort((a, b) => {
      if (a.client?.id === OTHER_CLIENT_ID) return 1;
      if (b.client?.id === OTHER_CLIENT_ID) return -1;
      return compareText(a.client?.name ?? null, b.client?.name ?? null);
    });
}

/** Keeps only rows with at least one open slot in range ("Show only gaps"). Empty parents are dropped. */
export function filterCoverageGaps(groups: CoverageGroup[]): CoverageGroup[] {
  return groups
    .map((group) => ({
      ...group,
      locations: group.locations
        .map((location) => ({
          ...location,
          departments: location.departments
            .map((department) => ({ ...department, rows: department.rows.filter((row) => row.stats.open > 0) }))
            .filter((department) => department.rows.length > 0),
        }))
        .filter((location) => location.departments.length > 0),
    }))
    .filter((group) => group.locations.length > 0);
}

function shiftMinutes(shift: EmployeeScheduleShift): number {
  const interval = shiftIntervalMinutes({ workDate: shift.workDate.slice(0, 10), startTime: shift.startTime, endTime: shift.endTime });
  if (!interval) return 0;
  const breakMins =
    typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes) && shift.unpaidBreakMinutes > 0
      ? shift.unpaidBreakMinutes
      : 0;
  return Math.max(0, interval.end - interval.start - breakMins);
}

export function scheduledHours(shifts: ReadonlyArray<EmployeeScheduleShift>): number {
  return shifts.reduce((total, shift) => total + shiftMinutes(shift), 0) / 60;
}

/** Hours above 40 per worker per Eastern calendar week, summed across the range. */
export function overtimeHours(shifts: ReadonlyArray<EmployeeScheduleShift>, weeklyLimitHours = 40): number {
  const minutesByWorkerWeek = new Map<string, number>();
  for (const shift of shifts) {
    if (!isShiftFilled(shift)) continue;
    const day = shift.workDate.slice(0, 10);
    const [year, month, date] = day.split("-").map(Number);
    if (!year || !month || !date) continue;
    const weekKey = easternDateString(startOfEasternWeek(new Date(Date.UTC(year, month - 1, date, 17))));
    const key = `${shift.workerId}|${weekKey}`;
    minutesByWorkerWeek.set(key, (minutesByWorkerWeek.get(key) ?? 0) + shiftMinutes(shift));
  }
  let overtimeMinutes = 0;
  for (const minutes of minutesByWorkerWeek.values()) overtimeMinutes += Math.max(0, minutes - weeklyLimitHours * 60);
  return Math.round((overtimeMinutes / 60) * 10) / 10;
}

export function estimatedPayrollCost(shifts: ReadonlyArray<EmployeeScheduleShift>): { total: number; ratedCount: number } {
  let total = 0;
  let ratedCount = 0;
  for (const shift of shifts) {
    if (shift.ratePerHour == null || !Number.isFinite(shift.ratePerHour)) continue;
    ratedCount += 1;
    total += (shiftMinutes(shift) / 60) * shift.ratePerHour;
  }
  return { total: Math.round(total * 100) / 100, ratedCount };
}

export function estimatedBillingAndMargin(shifts: ReadonlyArray<EmployeeScheduleShift>): {
  billTotal: number;
  payTotal: number;
  marginTotal: number;
  marginPct: number | null;
  billedCount: number;
} {
  let billTotal = 0;
  let payForBilled = 0;
  let billedCount = 0;
  for (const shift of shifts) {
    if (shift.billRatePerHour == null || !Number.isFinite(shift.billRatePerHour)) continue;
    const hours = shiftMinutes(shift) / 60;
    billedCount += 1;
    billTotal += hours * shift.billRatePerHour;
    if (shift.ratePerHour != null && Number.isFinite(shift.ratePerHour)) {
      payForBilled += hours * shift.ratePerHour;
    }
  }
  const roundedBill = Math.round(billTotal * 100) / 100;
  const roundedPay = Math.round(payForBilled * 100) / 100;
  const marginTotal = Math.round((roundedBill - roundedPay) * 100) / 100;
  const marginPct = roundedBill > 0 ? Math.round((marginTotal / roundedBill) * 1000) / 10 : null;
  return {
    billTotal: roundedBill,
    payTotal: roundedPay,
    marginTotal,
    marginPct,
    billedCount,
  };
}

export type ScheduleAttentionCategory = "callout" | "conflict" | "unfilled_urgent" | "unconfirmed_urgent";

export type ScheduleAttentionItem = {
  id: string;
  category: ScheduleAttentionCategory;
  priority: 1 | 2 | 3;
  shift: EmployeeScheduleShift;
  workerName: string | null;
  headline: string;
  detail: string;
};

export function computeScheduleAttentionItems(input: {
  shifts: ReadonlyArray<EmployeeScheduleShift>;
  employees: ReadonlyArray<Pick<EmployeeScheduleEmployee, "id" | "name">>;
  referenceNow?: Date;
}): ScheduleAttentionItem[] {
  const { shifts, employees, referenceNow = new Date() } = input;
  const employeeNameById = new Map(employees.map((e) => [e.id, e.name]));
  const todayKey = easternDateString(startOfEasternDay(referenceNow));
  const urgentEndKey = easternDateString(addEasternDays(startOfEasternDay(referenceNow), 2));
  const items: ScheduleAttentionItem[] = [];

  for (const shift of shifts) {
    const status = effectiveShiftStatus(shift);
    const dateKey = shift.workDate.slice(0, 10);
    const locationLabel = shift.facility || "Unassigned location";

    if (status === "callout") {
      const callerName = shift.calloutBy ? (employeeNameById.get(shift.calloutBy) ?? "Assigned worker") : null;
      items.push({
        id: `callout:${shift.id}`,
        category: "callout",
        priority: 1,
        shift,
        workerName: callerName,
        headline: `${shift.title} · Call-out`,
        detail: [
          callerName ? `${callerName} called out` : "Worker called out",
          shift.calloutReason ? shift.calloutReason : null,
          `${dateKey} · ${locationLabel}`,
        ]
          .filter(Boolean)
          .join(" — "),
      });
      continue;
    }

    const isUrgentWindow = dateKey >= todayKey && dateKey <= urgentEndKey;

    if (!isShiftFilled(shift) && isUrgentWindow) {
      items.push({
        id: `unfilled:${shift.id}`,
        category: "unfilled_urgent",
        priority: 2,
        shift,
        workerName: null,
        headline: `${shift.title} · Open within 48h`,
        detail: `${dateKey} (${shift.startTime.slice(0, 5)}–${shift.endTime.slice(0, 5)}) · ${locationLabel}`,
      });
    } else if (isShiftFilled(shift)) {
      const hasConflict = shifts.some(
        (other) =>
          other.id !== shift.id &&
          other.workerId === shift.workerId &&
          shiftsOverlap(
            { workDate: dateKey, startTime: shift.startTime, endTime: shift.endTime },
            { workDate: other.workDate.slice(0, 10), startTime: other.startTime, endTime: other.endTime },
          ),
      );
      if (hasConflict) {
        const wName = employeeNameById.get(shift.workerId) ?? "Worker";
        items.push({
          id: `conflict:${shift.id}`,
          category: "conflict",
          priority: 2,
          shift,
          workerName: wName,
          headline: `${wName} · Overlapping shift`,
          detail: `${shift.title} on ${dateKey} (${shift.startTime.slice(0, 5)}–${shift.endTime.slice(0, 5)}) · ${locationLabel}`,
        });
      } else if (status === "unconfirmed" && isUrgentWindow) {
        const wName = employeeNameById.get(shift.workerId) ?? "Worker";
        items.push({
          id: `unconfirmed:${shift.id}`,
          category: "unconfirmed_urgent",
          priority: 3,
          shift,
          workerName: wName,
          headline: `${wName} · Unconfirmed within 48h`,
          detail: `${shift.title} on ${dateKey} · ${locationLabel}`,
        });
      }
    }
  }

  return items.sort(
    (a, b) =>
      a.priority - b.priority ||
      a.shift.workDate.localeCompare(b.shift.workDate) ||
      a.shift.startTime.localeCompare(b.shift.startTime),
  );
}
