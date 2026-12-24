import { describe, expect, it } from "vitest";
import { availabilityFitForShift, bandsForShift, defaultAvailabilityDays } from "./schedule-availability";

describe("schedule availability", () => {
  it("maps afternoon shifts onto the afternoon band", () => {
    expect(bandsForShift({ startTime: "14:00", endTime: "18:00" })).toEqual(["afternoon"]);
  });

  it("treats a fully cleared Friday as unavailable", () => {
    const days = defaultAvailabilityDays().map((day) =>
      day.weekday === 5 ? { ...day, morning: false, afternoon: false, evening: false, overnight: false } : day
    );
    const fit = availabilityFitForShift(
      { workerId: "w1", maxHoursPerWeek: 40, days, unavailableDates: [] },
      { workDate: "2026-12-18", startTime: "08:00", endTime: "16:00" }
    );
    expect(fit.fit).toBe("unavailable");
    expect(fit.reason).toContain("set by worker");
  });

  it("marks a Friday afternoon shift partial when afternoon is closed", () => {
    const days = defaultAvailabilityDays().map((day) => (day.weekday === 5 ? { ...day, afternoon: false } : day));
    const fit = availabilityFitForShift(
      { workerId: "w1", maxHoursPerWeek: 40, days, unavailableDates: [] },
      { workDate: "2026-12-18", startTime: "14:00", endTime: "22:00" },
    );
    expect(fit.fit).toBe("partial");
    expect(fit.reason).toMatch(/Unavailable Fri/);
  });
});
