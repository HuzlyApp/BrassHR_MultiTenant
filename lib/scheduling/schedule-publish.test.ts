import { describe, expect, it } from "vitest";
import {
  changeMatchesScope,
  collapsePublishNotifications,
  formatPublishDay,
  formatPublishRange,
  isLiveScheduleAction,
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

  it("does not notify a worker assigned and unassigned in the same unpublished batch", () => {
    const notified = collapsePublishNotifications(
      [
        { shiftId: "s1", changeType: "assigned", notifyWorkerIds: ["w1"] },
        { shiftId: "s1", changeType: "unassigned", notifyWorkerIds: ["w1"] },
      ],
      new Map([["s1", null]]),
      new Map([["s1", null]])
    );
    expect(notified).toEqual([]);
  });

  it("treats open-shift alerts and confirmation requests as live actions", () => {
    expect(isLiveScheduleAction("Notified 3 eligible workers for open RN shift")).toBe(true);
    expect(isLiveScheduleAction("Posted RN open shift (auto-confirm)")).toBe(true);
    expect(isLiveScheduleAction("Confirmation requested for RN")).toBe(true);
    expect(isLiveScheduleAction("Assigned a worker to RN")).toBe(false);
  });
});
