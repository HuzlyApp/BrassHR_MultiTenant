import { expect, it } from "vitest";
import { resolveClockAssignment } from "./clock-assignment";

const slot = { facility_id: "north", department_id: null, start_time: "08:00:00", end_time: "16:00:00" };
const assigned = { shift_id: "staffing", facility_id: "north", shifts: { facility_id: "north", department_id: "ward" } };

it("links the current facility and its confirmed staffing assignment", () => {
  expect(resolveClockAssignment([{ ...slot, facility_id: "south", end_time: "09:00:00" }, slot], [assigned], "10:00:00"))
    .toEqual({ facility_id: "north", department_id: "ward", shift_id: "staffing" });
});
it("does not invent a shift for an unmatched or ambiguous assignment", () => {
  expect(resolveClockAssignment([slot], [assigned, { ...assigned, shift_id: "second" }], "10:00:00").shift_id).toBeNull();
  expect(resolveClockAssignment([{ ...slot, facility_id: "south" }], [assigned], "10:00:00").shift_id).toBeNull();
});
