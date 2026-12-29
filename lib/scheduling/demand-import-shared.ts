import type { EmployeeScheduleShift } from "./employee-schedule";

export const DEFAULT_DEMAND_UNITS_PER_PERSON = 15;
export const DEFAULT_DEMAND_START_TIME = "08:00";
export const DEFAULT_DEMAND_END_TIME = "17:00";
export const MAX_DEMAND_IMPORT_ROWS = 200;
export const MAX_DEMAND_CREATED_SHIFTS = 300;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
