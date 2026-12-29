import type { SupabaseClient } from "@supabase/supabase-js";
import { loadTenantFacilityDepartments } from "./open-shifts-loader";
import { createEmployeeScheduleShift } from "./employee-schedule-service";
import { assertFacilityInScope, type ScheduleLocationScope } from "./schedule-manager-scope";
import type { EmployeeScheduleShift } from "./employee-schedule";
import { SchedulingError } from "./v1-contract";

export const DEFAULT_DEMAND_UNITS_PER_PERSON = 15;
export const DEFAULT_DEMAND_START_TIME = "08:00";
export const DEFAULT_DEMAND_END_TIME = "17:00";
export const MAX_DEMAND_IMPORT_ROWS = 200;
export const MAX_DEMAND_CREATED_SHIFTS = 300;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export type ParsedDemandRow = {
  lineNumber: number;
  workDate: string;
  locationQuery: string;
  count: number;
  positionTitle: string | null;
};

export type DemandRowParseError = {
  lineNumber: number;
  raw: string;
  error: string;
};

export type DemandParseResult = {
  rows: ParsedDemandRow[];
  errors: DemandRowParseError[];
};

export type DemandImportLineResult = {
  lineNumber: number;
  workDate: string;
  facilityId: string;
  facilityName: string;
  positionTitle: string;
  departmentId: string | null;
  count: number;
  needed: number;
  existing: number;
  added: number;
};

export type DemandImportResult = {
  createdCount: number;
  skippedCount: number;
  unitsPerPerson: number;
  createdShiftIds: string[];
  createdShifts: EmployeeScheduleShift[];
  lines: DemandImportLineResult[];
  errors: DemandRowParseError[];
};

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  fields.push(current.trim());
  return fields;
}

function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function isHeaderRow(fields: string[]): boolean {
  const first = (fields[0] ?? "").toLowerCase();
  const third = (fields[2] ?? "").toLowerCase();
  return first === "date" || first === "work_date" || third === "count" || third === "census" || third === "volume";
}

export function computeDemandNeededHeadcount(count: number, unitsPerPerson = DEFAULT_DEMAND_UNITS_PER_PERSON): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const ratio = Number.isFinite(unitsPerPerson) && unitsPerPerson >= 1 ? unitsPerPerson : DEFAULT_DEMAND_UNITS_PER_PERSON;
  return Math.max(0, Math.ceil(count / ratio));
}

export function parseDemandCsv(csvText: string): DemandParseResult {
  const rawLines = csvText.split(/\r?\n/);
  const rows: ParsedDemandRow[] = [];
  const errors: DemandRowParseError[] = [];

  for (let index = 0; index < rawLines.length; index += 1) {
    const trimmed = rawLines[index]?.trim() ?? "";
    if (!trimmed) continue;

    const lineNumber = index + 1;
    const fields = splitCsvLine(trimmed);
    if (rows.length === 0 && errors.length === 0 && isHeaderRow(fields)) {
      continue;
    }

    if (fields.length < 3) {
      errors.push({
        lineNumber,
        raw: trimmed,
        error: "Expected at least 3 columns: date, location, count",
      });
      continue;
    }

    const workDate = fields[0] ?? "";
    const locationQuery = fields[1] ?? "";
    const countRaw = fields[2] ?? "";
    const positionRaw = fields[3]?.trim() ?? "";

    if (!isValidIsoDate(workDate)) {
      errors.push({
        lineNumber,
        raw: trimmed,
        error: `Invalid date "${workDate}" (use YYYY-MM-DD)`,
      });
      continue;
    }
    if (!locationQuery) {
      errors.push({
        lineNumber,
        raw: trimmed,
        error: "Location name or ID is required",
      });
      continue;
    }
    const count = Number(countRaw);
    if (!Number.isFinite(count) || count <= 0) {
      errors.push({
        lineNumber,
        raw: trimmed,
        error: `Invalid count "${countRaw}" (must be greater than 0)`,
      });
      continue;
    }
    if (positionRaw && /<\/?[a-z][^>]*>/i.test(positionRaw)) {
      errors.push({
        lineNumber,
        raw: trimmed,
        error: "Position title must be plain text",
      });
      continue;
    }

    rows.push({
      lineNumber,
      workDate,
      locationQuery,
      count,
      positionTitle: positionRaw ? positionRaw.slice(0, 120) : null,
    });

    if (rows.length >= MAX_DEMAND_IMPORT_ROWS) {
      break;
    }
  }

  return { rows, errors };
}

type FacilityRow = {
  id: string;
  name: string | null;
};

type ExistingShiftRow = {
  id: string;
  facility_id: string | null;
  department_id: string | null;
  work_date: string;
  title: string;
};

export async function applyDemandImport(
  supabase: SupabaseClient,
  tenantId: string,
  _actorUserId: string | null,
  input: {
    csv: string;
    unitsPerPerson?: number;
    startTime?: string;
    endTime?: string;
    defaultPosition?: string | null;
  },
  managerScope?: ScheduleLocationScope,
): Promise<DemandImportResult> {
  const unitsPerPerson =
    typeof input.unitsPerPerson === "number" && Number.isFinite(input.unitsPerPerson) && input.unitsPerPerson >= 1 && input.unitsPerPerson <= 500
      ? Math.round(input.unitsPerPerson)
      : DEFAULT_DEMAND_UNITS_PER_PERSON;
  const startTime = CLOCK_RE.test(input.startTime?.trim() ?? "") ? input.startTime!.trim() : DEFAULT_DEMAND_START_TIME;
  const endTime = CLOCK_RE.test(input.endTime?.trim() ?? "") ? input.endTime!.trim() : DEFAULT_DEMAND_END_TIME;
  if (startTime === endTime) {
    throw new SchedulingError("Start and end times must be different.", "VALIDATION_ERROR", 400);
  }

  const parsed = parseDemandCsv(input.csv);
  if (parsed.rows.length === 0) {
    const firstError = parsed.errors[0]?.error || "Enter at least one demand row (date, location, count).";
    throw new SchedulingError(firstError, "VALIDATION_ERROR", 400);
  }

  const { data: facilitiesData, error: facilityError } = await supabase
    .from("facility")
    .select("id, name")
    .eq("tenant_id", tenantId);
  if (facilityError) throw facilityError;

  const facilities = (facilitiesData ?? []) as FacilityRow[];
  const facilityById = new Map(facilities.map((f) => [f.id.toLowerCase(), f]));
  const facilityByName = new Map(
    facilities
      .filter((f) => f.name?.trim())
      .map((f) => [f.name!.trim().toLowerCase(), f]),
  );

  const facilityDepartments = await loadTenantFacilityDepartments(supabase, tenantId);
  const dates = parsed.rows.map((r) => r.workDate).sort();
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];

  const { data: existingData, error: existingError } = await supabase
    .from("employee_schedule_shifts")
    .select("id, facility_id, department_id, work_date, title")
    .eq("tenant_id", tenantId)
    .gte("work_date", minDate)
    .lte("work_date", maxDate)
    .is("cancelled_at", null);
  if (existingError) throw existingError;

  const existingShifts = (existingData ?? []) as ExistingShiftRow[];
  const existingCounts = new Map<string, number>();
  const lastTitleByFacility = new Map<string, { title: string; departmentId: string | null }>();
  for (const row of existingShifts) {
    if (!row.facility_id) continue;
    const dateKey = String(row.work_date).slice(0, 10);
    const titleKey = String(row.title ?? "").trim().toLowerCase();
    const key = `${row.facility_id}|${dateKey}|${titleKey}`;
    existingCounts.set(key, (existingCounts.get(key) ?? 0) + 1);
    if (titleKey) {
      lastTitleByFacility.set(row.facility_id, {
        title: String(row.title).trim(),
        departmentId: row.department_id ?? null,
      });
    }
  }

  const createdShifts: EmployeeScheduleShift[] = [];
  const lines: DemandImportLineResult[] = [];
  const errors: DemandRowParseError[] = [...parsed.errors];
  let skippedCount = 0;

  for (const row of parsed.rows) {
    const queryKey = row.locationQuery.toLowerCase();
    const facility = facilityById.get(queryKey) ?? facilityByName.get(queryKey);
    if (!facility) {
      errors.push({
        lineNumber: row.lineNumber,
        raw: `${row.workDate}, ${row.locationQuery}, ${row.count}`,
        error: `Unknown location "${row.locationQuery}"`,
      });
      skippedCount += 1;
      continue;
    }

    if (managerScope?.isScoped) {
      assertFacilityInScope(managerScope, facility.id);
    }

    const facDepts = facilityDepartments.filter((d) => d.facilityId === facility.id);
    let resolvedTitle = row.positionTitle?.trim() || "";
    let resolvedDeptId: string | null = null;

    if (resolvedTitle) {
      const matchedDept = facDepts.find((d) =>
        d.positions.some((p) => p.trim().toLowerCase() === resolvedTitle.toLowerCase()),
      );
      resolvedDeptId = matchedDept?.departmentId ?? (facDepts.length === 1 ? facDepts[0].departmentId : null);
    } else {
      const fromExisting = lastTitleByFacility.get(facility.id);
      const fromDeptPos = facDepts.find((d) => d.positions.length > 0);
      if (fromDeptPos) {
        resolvedTitle = fromDeptPos.positions[0].trim();
        resolvedDeptId = fromDeptPos.departmentId;
      } else if (fromExisting) {
        resolvedTitle = fromExisting.title;
        resolvedDeptId = fromExisting.departmentId;
      } else if (input.defaultPosition?.trim()) {
        resolvedTitle = input.defaultPosition.trim();
      } else {
        resolvedTitle = "RN";
      }
    }

    const needed = computeDemandNeededHeadcount(row.count, unitsPerPerson);
    const key = `${facility.id}|${row.workDate}|${resolvedTitle.toLowerCase()}`;
    const existing = existingCounts.get(key) ?? 0;
    const toAdd = Math.max(0, needed - existing);

    if (createdShifts.length + toAdd > MAX_DEMAND_CREATED_SHIFTS) {
      throw new SchedulingError(
        `Demand import cannot add more than ${MAX_DEMAND_CREATED_SHIFTS} open shifts in one batch.`,
        "VALIDATION_ERROR",
        400,
      );
    }

    let addedForLine = 0;
    for (let i = 0; i < toAdd; i += 1) {
      const created = await createEmployeeScheduleShift(supabase, tenantId, {
        title: resolvedTitle,
        facilityId: facility.id,
        departmentId: resolvedDeptId,
        workerId: "",
        workDate: row.workDate,
        startTime,
        endTime,
        ratePerHour: null,
        notes: `Added from demand import (${row.count} units)`,
        tags: [],
        tasks: [],
      });
      createdShifts.push(created);
      existingCounts.set(key, (existingCounts.get(key) ?? 0) + 1);
      addedForLine += 1;
    }

    lines.push({
      lineNumber: row.lineNumber,
      workDate: row.workDate,
      facilityId: facility.id,
      facilityName: facility.name?.trim() || row.locationQuery,
      positionTitle: resolvedTitle,
      departmentId: resolvedDeptId,
      count: row.count,
      needed,
      existing,
      added: addedForLine,
    });
  }

  return {
    createdCount: createdShifts.length,
    skippedCount,
    unitsPerPerson,
    createdShiftIds: createdShifts.map((s) => s.id),
    createdShifts,
    lines,
    errors,
  };
}
