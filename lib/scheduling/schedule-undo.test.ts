import { describe, expect, it, vi } from "vitest";
import { executeScheduleUndo, snapshotShiftForUndo } from "@/lib/scheduling/schedule-undo";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";

function sampleShift(partial?: Partial<EmployeeScheduleShift>): EmployeeScheduleShift {
  return {
    id: "shift-1",
    workerId: "worker-1",
    workDate: "2026-12-14",
    startTime: "08:00:00",
    endTime: "16:00:00",
    title: "RN",
    facilityId: "fac-1",
    facility: "Raleigh Memorial",
    departmentId: "dep-1",
    department: "ICU",
    ratePerHour: 45,
    billRatePerHour: 70,
    notes: "Charge nurse",
    status: "confirmed",
    unpaidBreakMinutes: 30,
    repeatRule: null,
    repeatDays: [],
    repeatWeeks: null,
    seriesId: null,
    groupId: null,
    tags: ["Weekend premium"],
    tasks: ["Check crash cart"],
    color: "#155dfc",
    ...partial,
  };
}

describe("schedule-undo", () => {
  it("snapshots a shift and executes delete, restore, and recreate operations cleanly", async () => {
    const shift = sampleShift();
    const snap = snapshotShiftForUndo(shift);
    const { id: _omitted, ...recreate } = snap;
    void _omitted;

    const fetcher = vi.fn(async () => ({
      ok: true,
      json: async () => ({}),
    })) as unknown as (input: string, init: RequestInit) => Promise<Response>;

    const result = await executeScheduleUndo(
      {
        id: "u1",
        label: "Undo batch",
        expiresAt: Date.now() + 10_000,
        createdShiftIds: ["created-1"],
        restoredShifts: [snap],
        recreatedShifts: [recreate],
      },
      fetcher,
    );

    expect(result).toEqual({ deleted: 1, restored: 1, recreated: 1 });
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      "/api/admin/scheduling/week",
      expect.objectContaining({
        method: "DELETE",
        body: JSON.stringify({ id: "created-1" }),
      }),
    );
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      "/api/admin/scheduling/week",
      expect.objectContaining({
        method: "PATCH",
      }),
    );
    const patchBody = JSON.parse(String(vi.mocked(fetcher).mock.calls[1][1].body));
    expect(patchBody).toMatchObject({
      id: "shift-1",
      workerId: "worker-1",
      startTime: "08:00",
      endTime: "16:00",
      availabilityOverride: true,
    });
    expect(patchBody.credentialOverride).toBeUndefined();
    expect(fetcher).toHaveBeenNthCalledWith(
      3,
      "/api/admin/scheduling/week",
      expect.objectContaining({
        method: "POST",
      }),
    );
    const postBody = JSON.parse(String(vi.mocked(fetcher).mock.calls[2][1].body));
    expect(postBody).toMatchObject({
      title: "RN",
      confirmPastDate: true,
      availabilityOverride: true,
    });
  });
});
