import { describe, expect, it } from "vitest";
import { buildCoverageGroups } from "@/lib/scheduling/schedule-coverage";
import {
  clipboardFromSelection,
  coverageKeysForDate,
  nextShiftDate,
  pasteWorkDate,
  pickAutoFillWorker,
  shiftsForCoverageKeys,
} from "./schedule-bulk";
import { easternWallClockToDate } from "@/lib/datetime/eastern";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";

function shift(partial: Partial<EmployeeScheduleShift> & Pick<EmployeeScheduleShift, "id" | "workDate">): EmployeeScheduleShift {
  return {
    workerId: "",
    startTime: "08:00",
    endTime: "16:00",
    title: "Registered Nurse",
    facilityId: "fac-1",
    facility: "Raleigh Main Campus",
    departmentId: null,
    department: null,
    ratePerHour: null,
    notes: null,
    ...partial,
  };
}

describe("schedule bulk helpers", () => {
  const shifts = [
    shift({ id: "a", workDate: "2026-12-14", workerId: "w1" }),
    shift({ id: "b", workDate: "2026-12-15" }),
  ];
  const groups = buildCoverageGroups({
    shifts,
    facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "c1" }],
    clients: [{ id: "c1", name: "Oakridge" }],
    groupByClient: true,
  });

  it("resolves selected cell keys even when the row key contains pipes", () => {
    const keys = coverageKeysForDate(groups, "2026-12-14");
    expect(keys).toHaveLength(1);
    expect(keys[0]).toContain("::2026-12-14");
    expect(shiftsForCoverageKeys(groups, keys).map((item) => item.id)).toEqual(["a"]);
  });

  it("builds a clipboard with day offsets from the range start", () => {
    const clip = clipboardFromSelection(groups, coverageKeysForDate(groups, "2026-12-15"), "2026-12-14");
    expect(clip.items).toHaveLength(1);
    expect(clip.items[0].offset).toBe(1);
    expect(pasteWorkDate(easternWallClockToDate(2026, 12, 21), clip.items[0].offset)).toBe("2026-12-22");
    expect(nextShiftDate("2026-12-14", 7)).toBe("2026-12-21");
  });

  it("auto-fills an open shift with a matching worker who is free", () => {
    const open = shifts[1];
    const employees = [
      { id: "w1", name: "Maria", jobRole: "Registered Nurse", jobId: null },
      { id: "w2", name: "Luis", jobRole: "CNA", jobId: null },
    ];
    expect(pickAutoFillWorker(open, employees, shifts)).toBe("w1");
    expect(pickAutoFillWorker(shifts[0], employees, shifts)).toBeNull();
  });

  it("skips a worker who is unavailable for part of the shift", () => {
    const open = shifts[1];
    const employees = [{ id: "w1", name: "Maria", jobRole: "Registered Nurse", jobId: null }];
    const days = [
      { weekday: 0, morning: true, afternoon: true, evening: true, overnight: true },
      { weekday: 1, morning: true, afternoon: true, evening: true, overnight: true },
      { weekday: 2, morning: true, afternoon: false, evening: true, overnight: true },
      { weekday: 3, morning: true, afternoon: true, evening: true, overnight: true },
      { weekday: 4, morning: true, afternoon: true, evening: true, overnight: true },
      { weekday: 5, morning: true, afternoon: true, evening: true, overnight: true },
      { weekday: 6, morning: true, afternoon: true, evening: true, overnight: true },
    ];
    expect(
      pickAutoFillWorker(open, employees, shifts, [
        { workerId: "w1", maxHoursPerWeek: 40, days, unavailableDates: [] },
      ]),
    ).toBeNull();
  });
});
