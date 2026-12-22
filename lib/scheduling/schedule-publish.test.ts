import { describe, expect, it } from "vitest";
import {
  changeMatchesScope,
  formatPublishDay,
  formatPublishRange,
  notifyWorkerIdsForChange,
  tallyPublishChanges,
} from "./schedule-publish-shared";

describe("schedule publish review", () => {
  it("formats the mockup day and compact time range", () => {
    expect(formatPublishDay("2026-12-11")).toBe("Fri Dec 11");
    expect(formatPublishRange("07:00:00", "15:00:00")).toBe("7a–3p");
  });

  it("notifies assigned workers and skips call-outs", () => {
    expect(
      notifyWorkerIdsForChange({ changeType: "assigned", workerId: "w1", previousWorkerId: "w0" })
    ).toEqual(["w1", "w0"]);
    expect(notifyWorkerIdsForChange({ changeType: "unassigned", previousWorkerId: "w0" })).toEqual(["w0"]);
    expect(notifyWorkerIdsForChange({ changeType: "call_out", previousWorkerId: "w0" })).toEqual([]);
    expect(notifyWorkerIdsForChange({ changeType: "added", shiftWorkerId: null })).toEqual([]);
  });

  it("filters by location, department, and day", () => {
    const change = { facilityId: "loc-1", departmentId: "dep-1", workDate: "2026-12-11" };
    expect(changeMatchesScope(change, "all", null)).toBe(true);
    expect(changeMatchesScope(change, "location", "loc-1")).toBe(true);
    expect(changeMatchesScope(change, "location", "loc-2")).toBe(false);
    expect(changeMatchesScope(change, "department", "dep-1")).toBe(true);
    expect(changeMatchesScope(change, "day", "2026-12-11")).toBe(true);
    expect(changeMatchesScope(change, "day", "2026-12-12")).toBe(false);
  });

  it("tallies selected change types for the review chips", () => {
    expect(
      tallyPublishChanges([
        { changeType: "added" },
        { changeType: "assigned" },
        { changeType: "assigned" },
        { changeType: "call_out" },
        { changeType: "edited" },
      ])
    ).toEqual({ add: 1, assign: 2, remove: 1, other: 1 });
  });
});
