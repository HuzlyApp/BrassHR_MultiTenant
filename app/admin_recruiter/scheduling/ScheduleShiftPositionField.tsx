"use client";

import SettingsSelect from "@/app/admin_recruiter/settings/SettingsSelect";
import type {
  EmployeeScheduleShift,
  FacilityDepartmentRow,
  PositionRequiredCredential,
} from "@/lib/scheduling/employee-schedule";
import type { CoverageGroup } from "@/lib/scheduling/schedule-coverage";

export const CUSTOM_POSITION_VALUE = "__custom__";

export function collectFacilityPositionOptions({
  facilityId,
  coverageGroups,
  facilityDepartments,
  shifts,
  positionRequiredCredentials,
  tenantPositions,
  currentValue,
}: {
  facilityId: string;
  coverageGroups: ReadonlyArray<CoverageGroup>;
  facilityDepartments: ReadonlyArray<FacilityDepartmentRow>;
  shifts: ReadonlyArray<Pick<EmployeeScheduleShift, "facilityId" | "title">>;
  positionRequiredCredentials: ReadonlyArray<Pick<PositionRequiredCredential, "facilityId" | "positionTitle">>;
  tenantPositions: ReadonlyArray<{ value: string; label: string }>;
  currentValue?: string;
}): string[] {
  const byLower = new Map<string, string>();
  const add = (raw: string | null | undefined) => {
    const clean = raw?.trim() ?? "";
    if (!clean || clean === CUSTOM_POSITION_VALUE) return;
    const key = clean.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, clean);
  };

  if (facilityId) {
    for (const group of coverageGroups) {
      for (const location of group.locations) {
        if (location.facilityId !== facilityId) continue;
        for (const department of location.departments) {
          for (const row of department.rows) add(row.position);
        }
      }
    }
    for (const fd of facilityDepartments) {
      if (fd.facilityId !== facilityId) continue;
      for (const pos of fd.positions) add(pos);
    }
    for (const shift of shifts) {
      if (shift.facilityId === facilityId) add(shift.title);
    }
    for (const req of positionRequiredCredentials) {
      if (req.facilityId === facilityId) add(req.positionTitle);
    }
    // Fall back to tenant-wide positions when a new facility has none configured yet.
    if (byLower.size === 0) {
      for (const item of tenantPositions) add(item.label);
    }
  } else {
    for (const item of tenantPositions) add(item.label);
  }

  add(currentValue);
  return Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
}

export function departmentForFacilityPosition({
  coverageGroups,
  facilityDepartments,
  facilityId,
  position,
}: {
  coverageGroups: ReadonlyArray<CoverageGroup>;
  facilityDepartments: ReadonlyArray<FacilityDepartmentRow>;
  facilityId: string;
  position: string;
}): string {
  const target = position.trim().toLowerCase();
  if (!facilityId || !target) return "";

  for (const group of coverageGroups) {
    for (const location of group.locations) {
      if (location.facilityId !== facilityId) continue;
      for (const department of location.departments) {
        if (department.id && department.rows.some((row) => row.position.trim().toLowerCase() === target)) {
          return department.id;
        }
      }
    }
  }

  for (const fd of facilityDepartments) {
    if (fd.facilityId !== facilityId) continue;
    if (fd.positions.some((pos) => pos.trim().toLowerCase() === target)) {
      return fd.departmentId;
    }
  }

  return "";
}

export function ScheduleShiftPositionField({
  id,
  value,
  positions,
  customMode,
  onCustomModeChange,
  onChange,
  error,
  inputClassName,
  placeholder = "Choose position…",
  inputPlaceholder = "e.g. Registered Nurse, CNA",
}: {
  id: string;
  value: string;
  positions: ReadonlyArray<string>;
  customMode: boolean;
  onCustomModeChange: (custom: boolean) => void;
  onChange: (value: string) => void;
  error?: string;
  inputClassName: string;
  placeholder?: string;
  inputPlaceholder?: string;
}) {
  const showTextInput = customMode || positions.length === 0;

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="block text-xs font-semibold text-[#334155]">
          Position <span className="text-rose-500">*</span>
        </label>
        {customMode && positions.length > 0 ? (
          <button
            type="button"
            onClick={() => {
              onCustomModeChange(false);
              if (!positions.some((pos) => pos.toLowerCase() === value.trim().toLowerCase())) {
                onChange("");
              }
            }}
            className="cursor-pointer text-[11px] font-semibold text-[#155DFC] hover:underline"
          >
            Choose from list
          </button>
        ) : null}
      </div>

      {showTextInput ? (
        <input
          id={id}
          type="text"
          required
          autoComplete="off"
          aria-invalid={Boolean(error) || undefined}
          placeholder={inputPlaceholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputClassName} ${
            error ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""
          }`}
        />
      ) : (
        <SettingsSelect
          id={id}
          aria-label="Select position"
          value={value}
          placeholder={placeholder}
          searchable={positions.length > 6}
          searchPlaceholder="Search positions..."
          triggerClassName={`cursor-pointer rounded-[8px] ${
            error ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : "border-[#CBD5E1]"
          }`}
          options={[
            { value: "", label: placeholder },
            ...positions.map((pos) => ({ value: pos, label: pos })),
            { value: CUSTOM_POSITION_VALUE, label: "+ Custom position…" },
          ]}
          onChange={(next) => {
            if (next === CUSTOM_POSITION_VALUE) {
              onCustomModeChange(true);
              onChange("");
              return;
            }
            onCustomModeChange(false);
            onChange(next);
          }}
        />
      )}

      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
