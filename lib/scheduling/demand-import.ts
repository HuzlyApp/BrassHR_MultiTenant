import type { SupabaseClient } from "@supabase/supabase-js";
import { loadTenantFacilityDepartments } from "./open-shifts-loader";
import { createEmployeeScheduleShift } from "./employee-schedule-service";
import { assertFacilityInScope, type ScheduleLocationScope } from "./schedule-manager-scope";
import type { EmployeeScheduleShift } from "./employee-schedule";
import { SchedulingError } from "./v1-contract";
import {
  computeDemandNeededHeadcount,
  DEFAULT_DEMAND_END_TIME,
  DEFAULT_DEMAND_START_TIME,
  DEFAULT_DEMAND_UNITS_PER_PERSON,
  MAX_DEMAND_CREATED_SHIFTS,
  MAX_DEMAND_IMPORT_ROWS,
  parseDemandCsv,
  type DemandImportLineResult,
  type DemandImportResult,
  type DemandParseResult,
  type DemandRowParseError,
  type ParsedDemandRow,
} from "./demand-import-shared";

export {
  computeDemandNeededHeadcount,
  DEFAULT_DEMAND_END_TIME,
  DEFAULT_DEMAND_START_TIME,
  DEFAULT_DEMAND_UNITS_PER_PERSON,
  MAX_DEMAND_CREATED_SHIFTS,
  MAX_DEMAND_IMPORT_ROWS,
  parseDemandCsv,
  type DemandImportLineResult,
  type DemandImportResult,
  type DemandParseResult,
  type DemandRowParseError,
  type ParsedDemandRow,
};

const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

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
