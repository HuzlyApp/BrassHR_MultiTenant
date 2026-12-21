import { SCHEDULE_SHIFT_TAGS, type EmployeeScheduleEmployee, type EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import { positionAbbreviation } from "@/lib/scheduling/schedule-coverage";

export type ScheduleFilterState = {
  clients: string[];
  locations: string[];
  departments: string[];
  positions: string[];
  tags: string[];
};

export const EMPTY_SCHEDULE_FILTERS: ScheduleFilterState = {
  clients: [],
  locations: [],
  departments: [],
  positions: [],
  tags: [],
};

export type SavedScheduleView = {
  id: string;
  name: string;
  builtin?: boolean;
  filters: ScheduleFilterState;
  gaps: boolean;
  range?: "day" | "week";
};

export type ScheduleFilterOption = { value: string; label: string };

const SAVED_VIEWS_KEY = "brasshr.schedule.savedViews";

export function cloneScheduleFilters(filters: ScheduleFilterState): ScheduleFilterState {
  return {
    clients: [...filters.clients],
    locations: [...filters.locations],
    departments: [...filters.departments],
    positions: [...filters.positions],
    tags: [...filters.tags],
  };
}

export function toggleFilterValue(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export function countActiveScheduleFilters(filters: ScheduleFilterState, gaps: boolean): number {
  return (
    (filters.clients.length ? 1 : 0) +
    (filters.locations.length ? 1 : 0) +
    (filters.departments.length ? 1 : 0) +
    (filters.positions.length ? 1 : 0) +
    (filters.tags.length ? 1 : 0) +
    (gaps ? 1 : 0)
  );
}

export function hasActiveScheduleFilters(filters: ScheduleFilterState, gaps: boolean): boolean {
  return countActiveScheduleFilters(filters, gaps) > 0;
}

export function positionMatchesFilter(selected: string[], title: string, jobRole?: string | null): boolean {
  if (!selected.length) return true;
  const candidates = [title, jobRole ?? ""].map((value) => value.trim()).filter(Boolean);
  return selected.some((wanted) => {
    const needle = wanted.trim();
    if (!needle) return false;
    const wantedAbbr = positionAbbreviation(needle);
    return candidates.some((candidate) => {
      if (candidate.toLowerCase() === needle.toLowerCase()) return true;
      const candidateAbbr = positionAbbreviation(candidate);
      return candidateAbbr === wantedAbbr || candidateAbbr === needle.toUpperCase();
    });
  });
}

export function departmentMatchesFilter(
  selected: string[],
  departmentId: string | null | undefined,
  departmentName: string | null | undefined,
  departmentNameById: Map<string, string>,
): boolean {
  if (!selected.length) return true;
  const id = departmentId?.trim() ?? "";
  const name = (departmentName ?? departmentNameById.get(id) ?? "").trim().toLowerCase();
  return selected.some((wanted) => {
    if (id && wanted === id) return true;
    const wantedName = (departmentNameById.get(wanted) ?? wanted).trim().toLowerCase();
    return Boolean(name && wantedName && name === wantedName);
  });
}

export function shiftMatchesScheduleFilters(
  shift: EmployeeScheduleShift,
  filters: ScheduleFilterState,
  options: {
    facilityClientId: Map<string, string | null>;
    departmentNameById: Map<string, string>;
    employeeRoleById?: Map<string, string>;
  },
): boolean {
  if (filters.locations.length && !filters.locations.includes(shift.facilityId ?? "")) return false;
  if (filters.clients.length) {
    const clientId = shift.facilityId ? options.facilityClientId.get(shift.facilityId) ?? null : null;
    if (!clientId || !filters.clients.includes(clientId)) return false;
  }
  if (
    !departmentMatchesFilter(
      filters.departments,
      shift.departmentId,
      shift.department,
      options.departmentNameById,
    )
  ) {
    return false;
  }
  const jobRole = shift.workerId ? options.employeeRoleById?.get(shift.workerId) : undefined;
  if (!positionMatchesFilter(filters.positions, shift.title, jobRole)) return false;
  if (filters.tags.length) {
    const tags = Array.isArray(shift.tags) ? shift.tags : [];
    if (!filters.tags.some((tag) => tags.includes(tag))) return false;
  }
  return true;
}

export function employeeMatchesScheduleFilters(
  employee: EmployeeScheduleEmployee,
  filters: ScheduleFilterState,
  matchingWorkerIds: Set<string>,
  clientNameById: Map<string, string>,
  locationNameById: Map<string, string>,
): boolean {
  if (!positionMatchesFilter(filters.positions, employee.jobRole, employee.jobRole)) return false;
  const shiftScoped =
    filters.clients.length > 0 ||
    filters.locations.length > 0 ||
    filters.departments.length > 0 ||
    filters.tags.length > 0;
  if (shiftScoped) {
    if (matchingWorkerIds.has(employee.id) || (employee.profileId && matchingWorkerIds.has(employee.profileId))) {
      return true;
    }
    if (filters.departments.length || filters.tags.length) return false;
    const clientOk =
      !filters.clients.length ||
      filters.clients.some((id) => (clientNameById.get(id) ?? "").toLowerCase() === (employee.client ?? "").toLowerCase());
    const locationOk =
      !filters.locations.length ||
      filters.locations.some(
        (id) => (locationNameById.get(id) ?? "").toLowerCase() === (employee.location ?? "").toLowerCase(),
      );
    return clientOk && locationOk;
  }
  return true;
}

export function defaultSavedScheduleViews(isSmb: boolean): SavedScheduleView[] {
  const staffing: SavedScheduleView[] = [
    { id: "all-coverage", name: "All coverage", builtin: true, filters: cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), gaps: false, range: "week" },
    { id: "gaps-this-week", name: "Gaps this week", builtin: true, filters: cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), gaps: true, range: "week" },
    {
      id: "nights-weekends",
      name: "Nights & weekends",
      builtin: true,
      filters: { ...cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), tags: ["Night differential", "Weekend premium"] },
      gaps: false,
      range: "week",
    },
    {
      id: "rn-coverage",
      name: "RN coverage",
      builtin: true,
      filters: { ...cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), positions: ["RN"] },
      gaps: false,
      range: "week",
    },
    { id: "todays-timeline", name: "Today's timeline", builtin: true, filters: cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), gaps: false, range: "day" },
  ];
  if (!isSmb) return staffing;
  return [
    staffing[0],
    staffing[1],
    {
      id: "nursing-only",
      name: "Nursing only",
      builtin: true,
      filters: { ...cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), departments: ["Nursing"] },
      gaps: false,
      range: "week",
    },
    {
      id: "kitchen-front-desk",
      name: "Kitchen & Front Desk",
      builtin: true,
      filters: { ...cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS), departments: ["Kitchen", "Front Desk"] },
      gaps: false,
      range: "week",
    },
    staffing[4],
  ];
}

export function readCustomSavedScheduleViews(): SavedScheduleView[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SAVED_VIEWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedScheduleView[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((view) => view && typeof view.id === "string" && typeof view.name === "string")
      .map((view) => ({
        id: view.id,
        name: view.name,
        filters: {
          clients: Array.isArray(view.filters?.clients) ? view.filters.clients : [],
          locations: Array.isArray(view.filters?.locations) ? view.filters.locations : [],
          departments: Array.isArray(view.filters?.departments) ? view.filters.departments : [],
          positions: Array.isArray(view.filters?.positions) ? view.filters.positions : [],
          tags: Array.isArray(view.filters?.tags) ? view.filters.tags : [],
        },
        gaps: Boolean(view.gaps),
        range: view.range === "day" ? "day" : "week",
      }));
  } catch {
    return [];
  }
}

export function writeCustomSavedScheduleViews(views: SavedScheduleView[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views.filter((view) => !view.builtin)));
}

export function collectPositionOptions(
  employees: EmployeeScheduleEmployee[],
  shifts: EmployeeScheduleShift[],
): ScheduleFilterOption[] {
  const values = new Set<string>();
  for (const employee of employees) {
    if (employee.jobRole?.trim()) values.add(employee.jobRole.trim());
  }
  for (const shift of shifts) {
    if (shift.title?.trim()) values.add(shift.title.trim());
  }
  return [...values].sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value }));
}

export function collectTagOptions(shifts: EmployeeScheduleShift[]): ScheduleFilterOption[] {
  const values = new Set<string>(SCHEDULE_SHIFT_TAGS);
  for (const shift of shifts) {
    for (const tag of shift.tags ?? []) {
      if (tag.trim()) values.add(tag.trim());
    }
  }
  return [...values].map((value) => ({ value, label: value }));
}

export function collectDepartmentOptions(
  departments: Array<{ id: string; name: string }>,
  shifts: EmployeeScheduleShift[],
): ScheduleFilterOption[] {
  const byId = new Map(departments.map((department) => [department.id, department.name]));
  for (const shift of shifts) {
    if (shift.departmentId && shift.department && !byId.has(shift.departmentId)) {
      byId.set(shift.departmentId, shift.department);
    }
  }
  return [...byId.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function resolveSavedDepartmentIds(
  selected: string[],
  departments: Array<{ id: string; name: string }>,
): string[] {
  if (!selected.length) return [];
  return selected.map((wanted) => {
    const match = departments.find(
      (department) => department.id === wanted || department.name.toLowerCase() === wanted.toLowerCase(),
    );
    return match?.id ?? wanted;
  });
}

export function labelForFilterValues(
  values: string[],
  options: ScheduleFilterOption[],
  singular: string,
  plural: string,
): string {
  if (values.length === 1) {
    return options.find((option) => option.value === values[0])?.label ?? values[0];
  }
  return `${values.length} ${plural || singular}`;
}
