import { describe, expect, it } from "vitest";
import {
  addDaysToIsoDate,
  formatEmployeeShiftOverlapMessage,
  formatShiftRange,
  parseEmployeeScheduleShiftInput,
  parseEmployeeScheduleShiftExtras,
  commitShiftTaskDraft,
  effectiveShiftStatus,
  shiftIntervalMinutes,
  shiftsOverlap,
  calendarViewRange,
  matchesScheduleEmployeeFilters,
} from "./employee-schedule";
import { easternDateString } from "@/lib/datetime/eastern";

describe("calendar range views and employee filters", () => {
  it("builds day, Sunday-based week, and full calendar-month ranges", () => {
    const anchor = new Date("2026-11-20T12:00:00Z");
    const day = calendarViewRange("day", anchor);
    expect([easternDateString(day.start), easternDateString(day.end)]).toEqual(["2026-11-20", "2026-11-20"]);
    const week = calendarViewRange("week", anchor);
    expect([easternDateString(week.start), easternDateString(week.end)]).toEqual(["2026-11-15", "2026-11-21"]);
    const month = calendarViewRange("month", anchor);
    expect([easternDateString(month.start), easternDateString(month.end)]).toEqual(["2026-11-01", "2026-11-30"]);
    const leap = calendarViewRange("month", new Date("2028-02-15T12:00:00Z"));
    expect(easternDateString(leap.end)).toBe("2028-02-29");
  });
  it("combines worker, client, position, location and status filters", () => {
    const employee = { id: "employee-a", name: "Ana", jobId: null, jobRole: "Nurse", client: "Clinic", location: "Austin", status: "active" };
    const filters = { worker: "all", client: "all", position: "all", location: "all", status: "all" };
    expect(matchesScheduleEmployeeFilters(employee, filters)).toBe(true);
    expect(matchesScheduleEmployeeFilters(employee, { worker: "employee-a", client: "Clinic", position: "Nurse", location: "Austin", status: "active" })).toBe(true);
    expect(matchesScheduleEmployeeFilters(employee, { ...filters, client: "Other clinic" })).toBe(false);
    expect(matchesScheduleEmployeeFilters(employee, { ...filters, status: "terminated" })).toBe(false);
  });
});

describe("parseEmployeeScheduleShiftInput", () => {
  const valid = {
    title: "Warehouse",
    workerId: "emp-1",
    workDate: "2026-11-09",
    startTime: "08:00",
    endTime: "17:00",
    facilityId: "fac-1",
    ratePerHour: "25.5",
    notes: "  Dock 2  ",
  };

  it("normalizes a week-view shift", () => {
    const parsed = parseEmployeeScheduleShiftInput(valid);
    expect(parsed).toEqual({
      ok: true,
      value: {
        workerId: "emp-1",
        facilityId: "fac-1",
        departmentId: null,
        workDate: "2026-11-09",
        startTime: "08:00:00",
        endTime: "17:00:00",
        title: "Warehouse",
        ratePerHour: 25.5,
        notes: "Dock 2",
      },
    });
  });

  it("allows an open shift without an employee", () => {
    const parsed = parseEmployeeScheduleShiftInput({ ...valid, workerId: " " });
    expect(parsed).toMatchObject({ ok: true, value: { workerId: null } });
  });

  it("allows an overnight range and rejects equal times", () => {
    const overnight = parseEmployeeScheduleShiftInput({
      ...valid,
      startTime: "22:00:00",
      endTime: "06:00",
    });
    expect(overnight.ok).toBe(true);

    const same = parseEmployeeScheduleShiftInput({ ...valid, startTime: "08:00", endTime: "08:00" });
    expect(same).toEqual({ ok: false, error: "Start and end times must be different." });
  });
});

describe("formatShiftRange", () => {
  it.each([
    ["2026-03-08", 120],
    ["2027-03-08", 180],
    ["2027-03-14", 120],
    ["2027-11-07", 240],
  ])("uses the actual Eastern DST transition on %s", (workDate, minutes) => {
    const interval = shiftIntervalMinutes({ workDate, startTime: "01:00:00", endTime: "04:00:00" });
    expect(interval!.end - interval!.start).toBe(minutes);
  });
  it("renders the clock labels used on the week grid", () => {
    expect(formatShiftRange("08:00:00", "17:00:00")).toBe("8:00 AM - 5:00 PM");
    expect(formatShiftRange("22:00:00", "06:00:00")).toBe("10:00 PM - 6:00 AM (next day)");
  });

  it("appends a DST note when elapsed time differs from the wall-clock delta (BUG-456)", () => {
    // March 8, 2026: Eastern springs forward at 2:00 AM, so 1:00-4:00 AM only elapses 2 hours.
    expect(formatShiftRange("01:00:00", "04:00:00", "2026-03-08")).toBe(
      "1:00 AM - 4:00 AM (2h elapsed, DST)"
    );
  });

  it("does not append a DST note on a normal day", () => {
    expect(formatShiftRange("01:00:00", "04:00:00", "2026-03-09")).toBe("1:00 AM - 4:00 AM");
  });
});

describe("shiftsOverlap", () => {
  it("counts elapsed hours across both daylight-saving transitions (BUG-456)", () => {
    const spring = shiftIntervalMinutes({ workDate: "2026-03-08", startTime: "01:00", endTime: "04:00" })!;
    const autumn = shiftIntervalMinutes({ workDate: "2026-11-01", startTime: "00:00", endTime: "03:00" })!;
    expect(spring.end - spring.start).toBe(120);
    expect(autumn.end - autumn.start).toBe(240);
  });
  it("detects partial same-day overlap (BUG-124)", () => {
    expect(
      shiftsOverlap(
        { workDate: "2026-11-17", startTime: "09:00:00", endTime: "13:00:00" },
        { workDate: "2026-11-17", startTime: "11:00:00", endTime: "15:00:00" }
      )
    ).toBe(true);
  });

  it("allows back-to-back shifts that only touch at the boundary", () => {
    expect(
      shiftsOverlap(
        { workDate: "2026-11-17", startTime: "09:00:00", endTime: "13:00:00" },
        { workDate: "2026-11-17", startTime: "13:00:00", endTime: "17:00:00" }
      )
    ).toBe(false);
  });

  it("detects overnight overlap into the next morning", () => {
    expect(
      shiftsOverlap(
        { workDate: "2026-11-17", startTime: "22:00:00", endTime: "06:00:00" },
        { workDate: "2026-11-18", startTime: "05:00:00", endTime: "09:00:00" }
      )
    ).toBe(true);
  });

  it("formats a clear conflict message", () => {
    expect(
      formatEmployeeShiftOverlapMessage({
        title: "QA-TEST-Overlap-A",
        workDate: "2026-11-17",
        startTime: "09:00:00",
        endTime: "13:00:00",
      })
    ).toContain('already booked for "QA-TEST-Overlap-A"');
  });

  it("adds calendar days in UTC", () => {
    expect(addDaysToIsoDate("2026-11-17", -1)).toBe("2026-11-16");
    expect(addDaysToIsoDate("2026-11-17", 1)).toBe("2026-11-18");
  });

  it("accounts for Eastern spring DST transition (BUG-456)", () => {
    // March 8, 2026: Eastern springs forward at 2:00 AM (skips 2:00-2:59)
    // Shift from 1:00 AM to 4:00 AM elapsed time is 2 hours (120 minutes), not 3 hours
    const interval = shiftIntervalMinutes({
      workDate: "2026-03-08",
      startTime: "01:00:00",
      endTime: "04:00:00",
    });
    expect(interval).not.toBeNull();
    expect(interval!.end - interval!.start).toBe(120);
  });

  it("validates shift tags, unpaid break, repeat rule, and bill rate extras", () => {
    const ok = parseEmployeeScheduleShiftExtras({
      tags: ["Night differential", "Night differential", "Custom"],
      unpaidBreakMinutes: 30,
      repeatRule: "Weekly",
      repeatDays: [1, 3, 1],
      repeatWeeks: 4,
      billRatePerHour: 65,
    });
    expect(ok).toEqual({
      ok: true,
      value: {
        tags: ["Night differential", "Custom"],
        tasks: [],
        color: null,
        unpaidBreakMinutes: 30,
        repeatRule: "Weekly",
        repeatDays: [1, 3],
        repeatWeeks: 4,
        billRatePerHour: 65,
        seriesId: null,
        groupId: null,
      },
    });
    expect(parseEmployeeScheduleShiftExtras({ unpaidBreakMinutes: 300 }).ok).toBe(false);
    expect(parseEmployeeScheduleShiftExtras({ billRatePerHour: -5 }).ok).toBe(false);
    expect(parseEmployeeScheduleShiftExtras({ repeatWeeks: 3 }).ok).toBe(false);
    expect(parseEmployeeScheduleShiftExtras({ repeatDays: [9] }).ok).toBe(false);
  });

  it("validates shift checklist tasks and optional color", () => {
    const ok = parseEmployeeScheduleShiftExtras({
      tasks: ["Report to charge nurse", "Report to charge nurse", "Bring badge"],
      color: "#155DFC",
    });
    expect(ok).toMatchObject({
      ok: true,
      value: {
        tasks: ["Report to charge nurse", "Bring badge"],
        color: "#155dfc",
      },
    });
    expect(parseEmployeeScheduleShiftExtras({ color: "#ffffff" }).ok).toBe(false);
    expect(parseEmployeeScheduleShiftExtras({ tasks: ["<b>badge</b>"] }).ok).toBe(false);
    expect(commitShiftTaskDraft(["Bring badge"], "Bring badge")).toEqual(["Bring badge"]);
    expect(commitShiftTaskDraft([], "Check in")).toEqual(["Check in"]);
  });

  it("derives effective shift status from explicit state or worker assignment", () => {
    expect(effectiveShiftStatus({ workerId: "", status: undefined })).toBe("open");
    expect(effectiveShiftStatus({ workerId: "w1", status: undefined })).toBe("confirmed");
    expect(effectiveShiftStatus({ workerId: "w1", status: "unconfirmed" })).toBe("unconfirmed");
    expect(effectiveShiftStatus({ workerId: "", status: "callout" })).toBe("callout");
  });
});
