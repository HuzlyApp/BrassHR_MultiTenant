import { describe, expect, it } from "vitest";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import {
  buildCoverageGroups,
  computeScheduleAttentionItems,
  coverage24Label,
  coverage24Runs,
  coverageLevel,
  coverageStats,
  coverageSummaryLabel,
  estimatedBillingAndMargin,
  estimatedLaborCost,
  estimatedPayrollCost,
  filterCoverageGaps,
  NO_LOCATION_ID,
  overtimeHours,
  positionAbbreviation,
  scheduledHours,
  shortShiftRange,
} from "./schedule-coverage";
import { rankWorkersForShift } from "./schedule-match";

function shift(partial: Partial<EmployeeScheduleShift> & { id: string }): EmployeeScheduleShift {
  return {
    workerId: "",
    workDate: "2026-12-07",
    startTime: "06:00",
    endTime: "14:00",
    title: "Registered Nurse",
    facilityId: "fac-a",
    facility: "Raleigh Main Campus",
    departmentId: null,
    department: null,
    ratePerHour: null,
    notes: null,
    ...partial,
  };
}

describe("coverage stats and levels", () => {
  it("counts assigned shifts as filled and the rest as open", () => {
    expect(coverageStats([shift({ id: "a", workerId: "w1" }), shift({ id: "b" }), shift({ id: "c", workerId: "w2" })])).toEqual({
      need: 3,
      filled: 2,
      open: 1,
      pct: 67,
    });
    expect(coverageStats([])).toEqual({ need: 0, filled: 0, open: 0, pct: 0 });
  });

  it("uses the reference thresholds (100% full, ≥50% partial, else gap)", () => {
    expect(coverageLevel(0, 0)).toBe("empty");
    expect(coverageLevel(2, 2)).toBe("full");
    expect(coverageLevel(4, 2)).toBe("partial");
    expect(coverageLevel(3, 1)).toBe("gap");
  });

  it("labels a day the same way as the Coverage summary row", () => {
    expect(coverageSummaryLabel(coverageStats([shift({ id: "a", workerId: "w1" }), shift({ id: "b" })]))).toBe("50% filled · 1 to cover");
    expect(coverageSummaryLabel(coverageStats([shift({ id: "a", workerId: "w1" })]))).toBe("100% filled · fully covered");
    expect(coverageSummaryLabel(coverageStats([]))).toBe("No shifts");
  });
});

describe("24-hour coverage bar", () => {
  it("marks filled, open, and gap hours across the day's span", () => {
    const runs = coverage24Runs([
      shift({ id: "am", workerId: "w1", startTime: "06:00", endTime: "10:00" }),
      shift({ id: "pm", startTime: "14:00", endTime: "18:00" }),
    ]);
    expect(runs).toEqual([
      { kind: "c", start: 6, end: 10 },
      { kind: "g", start: 10, end: 14 },
      { kind: "o", start: 14, end: 18 },
    ]);
    expect(coverage24Label(runs)).toBe("24-hour coverage · covered 6a–10a · open 2p–6p · gap 10a–2p");
  });

  it("wraps overnight shifts onto the next morning", () => {
    expect(coverage24Runs([shift({ id: "night", workerId: "w1", startTime: "22:00", endTime: "06:00" })])).toEqual([
      { kind: "c", start: 0, end: 6 },
      { kind: "c", start: 22, end: 24 },
    ]);
  });
});

describe("labels", () => {
  it("abbreviates common healthcare positions and falls back to initials", () => {
    expect(positionAbbreviation("Registered Nurse")).toBe("RN");
    expect(positionAbbreviation("Licensed Practical Nurse")).toBe("LPN");
    expect(positionAbbreviation("Certified Nursing Assistant")).toBe("CNA");
    expect(positionAbbreviation("Warehouse Staff")).toBe("WS");
    expect(positionAbbreviation("Security")).toBe("SECU");
  });

  it("formats compact shift ranges", () => {
    expect(shortShiftRange("06:00", "14:00")).toBe("6a–2p");
    expect(shortShiftRange("22:30:00", "06:00:00")).toBe("10:30p–6a");
    expect(shortShiftRange("12:00", "00:00")).toBe("12p–12a");
  });
});

describe("buildCoverageGroups", () => {
  const facilities = [
    { id: "fac-a", name: "Raleigh Main Campus", clientId: "client-1" },
    { id: "fac-b", name: "Garner Care Center", clientId: "client-1" },
    { id: "fac-c", name: "Other Site", clientId: null },
  ];
  const clients = [{ id: "client-1", name: "Oakridge Regional Health" }];
  const shifts = [
    shift({ id: "1", workerId: "w1" }),
    shift({ id: "2", workDate: "2026-12-07", startTime: "14:00", endTime: "22:00" }),
    shift({ id: "3", facilityId: "fac-b", facility: "Garner Care Center", title: "Nursing Assistant", workerId: "w2" }),
    shift({ id: "4", facilityId: "fac-c", facility: "Other Site", title: "Registered Nurse" }),
    shift({ id: "5", facilityId: null, facility: "No facility", title: "Cook", workerId: "w3" }),
  ];

  it("groups Client → Location → Position with per-day cells for Staffing", () => {
    const groups = buildCoverageGroups({ shifts, facilities, clients, groupByClient: true });
    expect(groups.map((group) => group.client?.name)).toEqual(["Oakridge Regional Health", "Other locations"]);
    const oakridge = groups[0];
    expect(oakridge.locations.map((location) => location.name)).toEqual(["Garner Care Center", "Raleigh Main Campus"]);
    expect(oakridge.stats).toMatchObject({ need: 3, filled: 2 });
    const raleighRow = oakridge.locations[1].departments[0].rows[0];
    expect(raleighRow).toMatchObject({ position: "Registered Nurse", abbreviation: "RN", stats: { need: 2, filled: 1, pct: 50 } });
    expect(raleighRow.cells.get("2026-12-07")?.map((s) => s.id)).toEqual(["1", "2"]);
    const other = groups[1];
    expect(other.locations.at(-1)?.id).toBe(NO_LOCATION_ID);
  });

  it("uses a single location tier for SMB and separates departments", () => {
    const groups = buildCoverageGroups({
      shifts: [
        shift({ id: "1", departmentId: "d-kitchen", department: "Kitchen", title: "Cook" }),
        shift({ id: "2", departmentId: "d-front", department: "Front Desk", title: "Receptionist", workerId: "w1" }),
      ],
      facilities,
      clients,
      groupByClient: false,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].client).toBeNull();
    expect(groups[0].locations[0].departments.map((department) => department.name)).toEqual(["Front Desk", "Kitchen"]);
  });

  it("keeps only rows with open slots when filtering gaps", () => {
    const groups = filterCoverageGaps(buildCoverageGroups({ shifts, facilities, clients, groupByClient: true }));
    const positions = groups.flatMap((group) => group.locations.flatMap((location) => location.departments.flatMap((department) => department.rows.map((row) => `${location.name}:${row.position}`))));
    expect(positions).toEqual(["Raleigh Main Campus:Registered Nurse", "Other Site:Registered Nurse"]);
  });
});

describe("hours", () => {
  it("sums scheduled hours and per-worker weekly overtime", () => {
    const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].map((workDate, index) =>
      shift({ id: `s${index}`, workerId: "w1", workDate, startTime: "06:00", endTime: "16:00" })
    );
    expect(scheduledHours(week)).toBe(50);
    expect(overtimeHours(week)).toBe(10);
    expect(overtimeHours([shift({ id: "open", startTime: "00:00", endTime: "23:00" })])).toBe(0);
  });

  it("computes estimated payroll cost for shifts with ratePerHour", () => {
    const result = estimatedPayrollCost([
      shift({ id: "r1", startTime: "06:00", endTime: "14:00", ratePerHour: 45 }),
      shift({ id: "r2", startTime: "14:00", endTime: "22:00", ratePerHour: null }),
    ]);
    expect(result).toEqual({ total: 360, ratedCount: 1 });
  });

  it("subtracts unpaid break minutes and computes billing and margin", () => {
    const s1 = shift({
      id: "b1",
      workerId: "w1",
      startTime: "07:00",
      endTime: "15:30",
      unpaidBreakMinutes: 30,
      ratePerHour: 40,
      billRatePerHour: 60,
    });
    expect(scheduledHours([s1])).toBe(8);
    expect(estimatedPayrollCost([s1])).toEqual({ total: 320, ratedCount: 1 });
    expect(estimatedLaborCost([s1])).toEqual({ total: 320, ratedCount: 1 });
    expect(estimatedBillingAndMargin([s1])).toEqual({
      billTotal: 480,
      payTotal: 320,
      marginTotal: 160,
      marginPct: 33,
      billedCount: 1,
    });
  });

  it("counts billed and labor cost on filled shifts only", () => {
    const filled = shift({ id: "filled", workerId: "w1", ratePerHour: 40, billRatePerHour: 60 });
    const open = shift({ id: "open", workerId: "", ratePerHour: 40, billRatePerHour: 60 });
    expect(estimatedLaborCost([filled, open])).toEqual({ total: 320, ratedCount: 1 });
    expect(estimatedBillingAndMargin([filled, open])).toMatchObject({ billTotal: 480, billedCount: 1, marginPct: 33 });
  });

  it("prioritizes call-outs, urgent gaps, and unconfirmed shifts in attention items", () => {
    const items = computeScheduleAttentionItems({
      referenceNow: new Date("2026-12-10T12:00:00Z"),
      employees: [{ id: "w1", name: "Alice RN" }],
      shifts: [
        shift({ id: "u1", workerId: "w1", workDate: "2026-12-11", status: "unconfirmed" }),
        shift({ id: "o1", workerId: "", workDate: "2026-12-11", status: "open" }),
        shift({ id: "c1", workerId: "", workDate: "2026-12-15", status: "callout", calloutBy: "w1", calloutReason: "Sick" }),
      ],
    });
    expect(items.map((i) => i.category)).toEqual(["callout", "unfilled_urgent", "unconfirmed_urgent"]);
    expect(items[0]?.title).toBe("Call-out · Alice RN");
    expect(items[1]?.primaryLabel).toBe("Notify eligible");
    expect(items[2]?.primaryLabel).toBe("Request confirmation");
  });

  it("keeps needs-attention items inside the next 7 days and flags time-off conflicts", () => {
    const items = computeScheduleAttentionItems({
      referenceNow: new Date("2026-12-10T12:00:00Z"),
      employees: [{ id: "w1", name: "Alice RN" }],
      offRecords: [{ workerId: "w1", startDate: "2026-12-11", endDate: "2026-12-11", offType: "PTO" }],
      shifts: [
        shift({ id: "late", workerId: "", workDate: "2026-12-20", status: "open" }),
        shift({ id: "pto", workerId: "w1", workDate: "2026-12-11", status: "confirmed" }),
      ],
    });
    expect(items.map((item) => item.id)).toEqual(["conflict:pto"]);
    expect(items[0]?.reason).toBe("On approved PTO");
  });
});

describe("rankWorkersForShift", () => {
  it("ranks free role-matched workers above conflicts and time-off workers", () => {
    const target = shift({ id: "open-1", workDate: "2026-12-10", startTime: "08:00", endTime: "16:00", title: "Registered Nurse" });
    const employees = [
      { id: "w1", name: "Alice RN", jobRole: "Registered Nurse", jobId: null },
      { id: "w2", name: "Bob RN", jobRole: "Registered Nurse", jobId: null },
      { id: "w3", name: "Cara CNA", jobRole: "Certified Nursing Assistant", jobId: null },
    ];
    const existing = [
      target,
      shift({ id: "busy", workerId: "w2", workDate: "2026-12-10", startTime: "07:00", endTime: "15:00" }),
    ];
    const ranked = rankWorkersForShift({
      shift: target,
      employees,
      shifts: existing,
      offRecords: [],
    });
    expect(ranked.map((r) => r.employee.id)).toEqual(["w1", "w2"]);
    expect(ranked[0].blocked).toBe(false);
    expect(ranked[1].blocked).toBe(true);
  });

  it("excludes the worker who called out from replacement suggestions", () => {
    const calloutShift = shift({ id: "open-2", workDate: "2026-12-10", startTime: "08:00", endTime: "16:00", status: "callout", calloutBy: "w1" });
    const ranked = rankWorkersForShift({
      shift: calloutShift,
      employees: [
        { id: "w1", name: "Alice RN", jobRole: "Registered Nurse", jobId: null },
        { id: "w2", name: "Bob RN", jobRole: "Registered Nurse", jobId: null },
      ],
      shifts: [calloutShift],
      offRecords: [],
    });
    expect(ranked.map((r) => r.employee.id)).toEqual(["w2"]);
  });

  it("scores a Staffing match with the FSD reliability, distance and overtime weights", () => {
    const target = shift({
      id: "score-1",
      workDate: "2026-12-10",
      startTime: "07:00",
      endTime: "15:00",
      title: "Registered Nurse",
    });
    const ranked = rankWorkersForShift({
      shift: target,
      employees: [
        {
          id: "w1",
          name: "Keisha Brooks",
          jobRole: "Registered Nurse",
          jobId: null,
          reliabilityScore: 97,
        },
      ],
      shifts: [
        target,
        shift({ id: "h1", workerId: "w1", workDate: "2026-12-08", startTime: "07:00", endTime: "15:00" }),
        shift({ id: "h2", workerId: "w1", workDate: "2026-12-09", startTime: "07:00", endTime: "15:00" }),
        shift({ id: "h3", workerId: "w1", workDate: "2026-12-11", startTime: "07:00", endTime: "15:00" }),
      ],
      offRecords: [],
      isSmb: false,
      distanceMilesByWorkerId: { w1: 6 },
    });
    expect(ranked[0]?.projectedHours).toBe(32);
    expect(ranked[0]?.score).toBe(95);
    expect(ranked[0]?.blocked).toBe(false);
  });

  it("lowers a partially available worker by the 0.6 availability factor", () => {
    const target = shift({
      id: "partial-1",
      workDate: "2026-12-18",
      startTime: "14:00",
      endTime: "22:00",
      title: "Registered Nurse",
    });
    const employee = {
      id: "w1",
      name: "Keisha Brooks",
      jobRole: "Registered Nurse",
      jobId: null,
      reliabilityScore: 97,
    };
    const full = rankWorkersForShift({
      shift: target,
      employees: [employee],
      shifts: [target],
      offRecords: [],
      isSmb: false,
      distanceMilesByWorkerId: { w1: 6 },
    });
    const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      morning: true,
      afternoon: weekday !== 5,
      evening: true,
      overnight: true,
    }));
    const partial = rankWorkersForShift({
      shift: target,
      employees: [employee],
      shifts: [target],
      offRecords: [],
      isSmb: false,
      distanceMilesByWorkerId: { w1: 6 },
      availability: [{ workerId: "w1", maxHoursPerWeek: 40, days, unavailableDates: [] }],
    });
    expect(partial[0]?.blocked).toBe(false);
    expect(partial[0]?.eligibleToNotify).toBe(false);
    expect(partial[0]?.score).toBe(Math.round((full[0]?.score ?? 0) * 0.6));
    expect(partial[0]?.summaryLine).toMatch(/Unavailable Fri/);
  });
});

describe("availability conflict attention", () => {
  it("adds an availability conflict for a published assigned shift and hides it after keep assigned", () => {
    const assigned = shift({
      id: "av1",
      workerId: "w1",
      workDate: "2026-12-11",
      startTime: "14:00",
      endTime: "22:00",
      status: "confirmed",
      isPublished: true,
    });
    const days = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      morning: true,
      afternoon: weekday !== 5,
      evening: true,
      overnight: true,
    }));
    const items = computeScheduleAttentionItems({
      referenceNow: new Date("2026-12-10T12:00:00Z"),
      employees: [{ id: "w1", name: "Alice RN" }],
      shifts: [assigned],
      availability: [{ workerId: "w1", maxHoursPerWeek: 40, days, unavailableDates: [] }],
    });
    expect(items[0]?.category).toBe("availability_conflict");
    expect(items[0]?.primaryLabel).toBe("Find replacement");
    const kept = computeScheduleAttentionItems({
      referenceNow: new Date("2026-12-10T12:00:00Z"),
      employees: [{ id: "w1", name: "Alice RN" }],
      shifts: [assigned],
      availability: [{ workerId: "w1", maxHoursPerWeek: 40, days, unavailableDates: [] }],
      availabilityKeeps: [{ shiftId: "av1", workerId: "w1", workDate: "2026-12-11", startTime: "14:00", endTime: "22:00" }],
    });
    expect(kept).toEqual([]);
  });
});
