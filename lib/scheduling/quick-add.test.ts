import { describe, expect, it } from "vitest";
import { parseQuickAddBatchInput, quickAddDurationMinutes } from "./quick-add";

describe("quick add batch input", () => {
  it("accepts overnight open shifts and rejects more than 20 slots", () => {
    expect(quickAddDurationMinutes("23:00", "07:00")).toBe(8 * 60);
    const parsed = parseQuickAddBatchInput({
      workDates: ["2026-12-22", "2026-12-21", "2026-12-22"],
      slots: 2,
      title: "Registered Nurse",
      facilityId: "fac-1",
      startTime: "23:00",
      endTime: "07:00",
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.workDates).toEqual(["2026-12-21", "2026-12-22"]);
      expect(parsed.value.slots).toBe(2);
    }
    const tooMany = parseQuickAddBatchInput({
      workDates: ["2026-12-22"],
      slots: 21,
      title: "Registered Nurse",
      facilityId: "fac-1",
      startTime: "07:00",
      endTime: "15:00",
    });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.code).toBe("too_many_slots");
  });
});
