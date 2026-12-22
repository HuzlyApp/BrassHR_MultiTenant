import { describe, expect, it } from "vitest";
import {
  addIsoDays,
  deriveAssignmentDisplayStatus,
  diffIsoDays,
  formatAssignmentDateRange,
} from "./status";
import { createAssignmentSchema, updateAssignmentSchema } from "./validation";

describe("assignment status helpers", () => {
  const today = "2026-12-22";

  it("derives Ended when raw status is ended/cancelled or endDate is in the past", () => {
    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "ended",
        startDate: "2026-10-01",
        endDate: "2027-02-01",
        todayIso: today,
      })
    ).toBe("Ended");

    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "cancelled",
        startDate: "2026-10-01",
        endDate: null,
        todayIso: today,
      })
    ).toBe("Ended");

    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "confirmed",
        startDate: "2026-09-01",
        endDate: "2026-12-21",
        todayIso: today,
      })
    ).toBe("Ended");
  });

  it("derives Starting soon when startDate is after today", () => {
    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "confirmed",
        startDate: "2026-12-29",
        endDate: "2027-03-30",
        todayIso: today,
      })
    ).toBe("Starting soon");
  });

  it("derives Ending soon within 30 days and Active beyond 30 days or ongoing", () => {
    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "confirmed",
        startDate: "2026-10-01",
        endDate: "2027-01-10",
        todayIso: today,
      })
    ).toBe("Ending soon");

    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "confirmed",
        startDate: "2026-10-01",
        endDate: "2027-04-01",
        todayIso: today,
      })
    ).toBe("Active");

    expect(
      deriveAssignmentDisplayStatus({
        rawStatus: "confirmed",
        startDate: null,
        endDate: null,
        todayIso: today,
      })
    ).toBe("Active");
  });

  it("computes date deltas and formats ranges cleanly", () => {
    expect(diffIsoDays("2026-12-22", "2026-12-30")).toBe(8);
    expect(addIsoDays("2026-12-22", 10)).toBe("2027-01-01");
    expect(formatAssignmentDateRange(null, null)).toBe("Ongoing");
    expect(formatAssignmentDateRange("2026-03-07", "2027-08-26")).toContain("2027");
  });
});

describe("assignment validation schemas", () => {
  const validWorker = "11111111-1111-4111-8111-111111111111";
  const validLocation = "22222222-2222-4222-8222-222222222222";

  it("validates createAssignmentSchema and rejects endDate before startDate", () => {
    const ok = createAssignmentSchema.safeParse({
      workerId: validWorker,
      facilityId: validLocation,
      position: "RN",
      startDate: "2026-12-22",
      endDate: "2027-03-22",
      payRate: "45.5",
    });
    expect(ok.success).toBe(true);

    const badDates = createAssignmentSchema.safeParse({
      workerId: validWorker,
      facilityId: validLocation,
      position: "RN",
      startDate: "2026-12-22",
      endDate: "2026-12-01",
    });
    expect(badDates.success).toBe(false);
  });

  it("validates updateAssignmentSchema actions", () => {
    expect(updateAssignmentSchema.safeParse({ action: "end_today" }).success).toBe(true);
    expect(updateAssignmentSchema.safeParse({ action: "extend", endDate: "2027-06-01" }).success).toBe(true);
    expect(
      updateAssignmentSchema.safeParse({
        action: "update",
        startDate: "2026-12-25",
        endDate: "2026-12-20",
      }).success
    ).toBe(false);
  });
});
