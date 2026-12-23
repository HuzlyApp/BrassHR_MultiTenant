import { describe, expect, it } from "vitest";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import {
  calmWeekCellLines,
  cellHasUnpublishedChange,
  compactCellName,
  coverageCellSummary,
  openShiftDotForCell,
} from "./calm-week-cell";

function shift(partial: Partial<EmployeeScheduleShift> & { id: string }): EmployeeScheduleShift {
  return {
    workerId: "",
    workDate: "2026-12-10",
    startTime: "06:00",
    endTime: "14:00",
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

const names = new Map([
  ["w1", "Maria"],
  ["w2", "James"],
  ["w3", "Ana"],
  ["w4", "Luis"],
]);

describe("calm week cell helpers", () => {
  it("groups same-time open slots and keeps assigned lines", () => {
    const lines = calmWeekCellLines(
      [
        shift({ id: "a", workerId: "w1", startTime: "06:00", endTime: "14:00" }),
        shift({ id: "b", startTime: "14:00", endTime: "22:00" }),
        shift({ id: "c", startTime: "14:00", endTime: "22:00" }),
      ],
      names,
    );
    expect(lines.map((line) => `${line.label} ${line.time}`)).toEqual([
      "Maria 6a–2p",
      "2 open 2p–10p",
    ]);
  });

  it("chooses the most important open-shift state for the cell dot", () => {
    const claimed = openShiftDotForCell([
      shift({
        id: "posted",
        openShift: {
          id: "os-1",
          shiftId: "posted",
          groupId: null,
          pickupRule: "approval",
          incentiveAmount: null,
          incentiveLabel: null,
          claimDeadline: null,
          state: "posted",
          notifiedWorkerIds: [],
          notifiedAt: null,
          postedAt: null,
          closedAt: null,
          notes: null,
        },
      }),
      shift({
        id: "claimed",
        pendingClaims: [
          {
            id: "c1",
            openShiftId: "os-2",
            shiftId: "claimed",
            workerId: "w1",
            workerName: "Maria Lopez",
            status: "pending",
            note: null,
            decisionNote: null,
            decidedAt: null,
            createdAt: "2026-12-10T12:00:00Z",
          },
        ],
        openShift: {
          id: "os-2",
          shiftId: "claimed",
          groupId: null,
          pickupRule: "approval",
          incentiveAmount: null,
          incentiveLabel: null,
          claimDeadline: null,
          state: "notified",
          notifiedWorkerIds: ["w1"],
          notifiedAt: null,
          postedAt: null,
          closedAt: null,
          notes: null,
        },
      }),
    ]);
    expect(claimed?.state).toBe("claimed");
    expect(claimed?.title).toMatch(/claim/);
  });

  it("treats unpublished live flags from the week payload", () => {
    expect(cellHasUnpublishedChange([shift({ id: "a", isDirty: true, isPublished: false })])).toBe(true);
    expect(cellHasUnpublishedChange([shift({ id: "b", isDirty: false, isPublished: true })])).toBe(false);
  });

  it("builds the compact 2-week name and the cell tooltip counts", () => {
    expect(compactCellName([shift({ id: "a", workerId: "w1" }), shift({ id: "b", workerId: "w2" })], names)).toBe(
      "Maria +1",
    );
    expect(
      coverageCellSummary({
        position: "Registered Nurse",
        locationName: "Raleigh Main Campus",
        dayLabel: "Thu, Dec 10",
        shifts: [
          shift({ id: "a", workerId: "w1", status: "unconfirmed" }),
          shift({
            id: "b",
            openShift: {
              id: "os-1",
              shiftId: "b",
              groupId: null,
              pickupRule: "approval",
              incentiveAmount: null,
              incentiveLabel: null,
              claimDeadline: null,
              state: "notified",
              notifiedWorkerIds: ["w2", "w3"],
              notifiedAt: null,
              postedAt: null,
              closedAt: null,
              notes: null,
            },
          }),
        ],
      }),
    ).toContain("1 of 2 filled");
  });
});
