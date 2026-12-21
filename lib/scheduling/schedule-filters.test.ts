import { describe, expect, it } from "vitest";
import {
  EMPTY_SCHEDULE_FILTERS,
  countActiveScheduleFilters,
  defaultSavedScheduleViews,
  employeeMatchesScheduleFilters,
  positionMatchesFilter,
  shiftMatchesScheduleFilters,
  toggleFilterValue,
} from "./schedule-filters";

const facilities = new Map<string, string | null>([["fac-1", "client-1"]]);
const departments = new Map([["dept-icu", "ICU"]]);

describe("schedule filters", () => {
  it("counts each active filter group once and treats empty groups as all", () => {
    expect(countActiveScheduleFilters(EMPTY_SCHEDULE_FILTERS, false)).toBe(0);
    expect(
      countActiveScheduleFilters(
        { ...EMPTY_SCHEDULE_FILTERS, positions: ["RN", "LPN"], locations: ["fac-1"] },
        true,
      ),
    ).toBe(3);
    expect(toggleFilterValue(["RN"], "LPN")).toEqual(["RN", "LPN"]);
    expect(toggleFilterValue(["RN", "LPN"], "RN")).toEqual(["LPN"]);
  });

  it("matches RN coverage against Registered Nurse titles and roles", () => {
    expect(positionMatchesFilter(["RN"], "Registered Nurse")).toBe(true);
    expect(positionMatchesFilter(["RN"], "ICU coverage", "Registered Nurse")).toBe(true);
    expect(positionMatchesFilter(["RN"], "CNA")).toBe(false);
  });

  it("applies AND across groups and OR within a group", () => {
    const rnNight = {
      id: "s1",
      workerId: "w1",
      workDate: "2026-12-10",
      startTime: "19:00",
      endTime: "07:00",
      title: "Registered Nurse",
      facilityId: "fac-1",
      facility: "Raleigh Main Campus",
      departmentId: "dept-icu",
      department: "ICU",
      ratePerHour: null,
      notes: null,
      tags: ["Night differential"],
    };
    expect(
      shiftMatchesScheduleFilters(
        rnNight,
        { ...EMPTY_SCHEDULE_FILTERS, clients: ["client-1"], positions: ["RN"], tags: ["Night differential", "Weekend premium"] },
        { facilityClientId: facilities, departmentNameById: departments },
      ),
    ).toBe(true);
    expect(
      shiftMatchesScheduleFilters(
        rnNight,
        { ...EMPTY_SCHEDULE_FILTERS, locations: ["fac-2"] },
        { facilityClientId: facilities, departmentNameById: departments },
      ),
    ).toBe(false);
  });

  it("keeps workers with matching shifts when a location filter is on", () => {
    const employee = { id: "w1", name: "Maria", jobRole: "Registered Nurse", jobId: null, client: "Oakridge", location: "Raleigh" };
    expect(
      employeeMatchesScheduleFilters(
        employee,
        { ...EMPTY_SCHEDULE_FILTERS, locations: ["fac-1"] },
        new Set(["w1"]),
        new Map([["client-1", "Oakridge"]]),
        new Map([["fac-1", "Raleigh Main Campus"]]),
      ),
    ).toBe(true);
    expect(
      employeeMatchesScheduleFilters(
        employee,
        { ...EMPTY_SCHEDULE_FILTERS, locations: ["fac-2"] },
        new Set(),
        new Map(),
        new Map([["fac-2", "Cary Oaks"]]),
      ),
    ).toBe(false);
  });

  it("returns edition-specific saved views", () => {
    expect(defaultSavedScheduleViews(false).map((view) => view.name)).toContain("RN coverage");
    expect(defaultSavedScheduleViews(true).map((view) => view.name)).toContain("Nursing only");
  });
});
