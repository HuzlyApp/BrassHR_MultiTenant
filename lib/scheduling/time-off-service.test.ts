import { describe, expect, it } from "vitest";
import { timeOffOverlapsShift } from "./employee-schedule";
import { createAdminTimeOff, loadScheduledTimeOff, offTypeFromShiftTitle } from "./time-off-service";

describe("scheduled time off", () => {
  it("recognizes exact leave entries without treating normal coverage shifts as leave", () => {
    expect(offTypeFromShiftTitle("Vacation")).toBe("Vacation");
    expect(offTypeFromShiftTitle("Vacation (PTO)")).toBe("Vacation");
    expect(offTypeFromShiftTitle("Paid Time Off")).toBe("Vacation");
    expect(offTypeFromShiftTitle("Sick")).toBe("Sick Leave");
    expect(offTypeFromShiftTitle("Personal")).toBe("Personal Leave");
    expect(offTypeFromShiftTitle("Unpaid Leave")).toBe("Unpaid");
    expect(offTypeFromShiftTitle("PTO")).toBe("Personal Leave");
    expect(offTypeFromShiftTitle("Vacation Coverage Nurse")).toBeNull();
  });
  it("includes the scheduled Vacation day with the candidate profile identity and tenant filters", async () => {
    const filters: Array<[string, unknown]> = [];
    const query = { select: () => query, eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
      gte: () => query, lte: () => query, limit: () => query,
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null, data: [
        { id: "leave-shift", worker_id: "employment-a", work_date: "2026-11-20", title: "Vacation", facility_id: null,
          worker: { first_name: "Carter", last_name: "Worker", job_role: "Nurse", candidate_id: "candidate-a" }, facility: null },
        { id: "work-shift", title: "Nurse shift", work_date: "2026-11-20" },
      ] }).then(resolve) };
    const result = await loadScheduledTimeOff({ from: () => query } as never, "tenant-a", "2026-11-15", "2026-11-21");
    expect(filters).toContainEqual(["tenant_id", "tenant-a"]);
    expect(filters).toContainEqual(["worker.tenant_id", "tenant-a"]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ worker_id: "candidate-a", off_type: "Vacation", start_date: "2026-11-20", end_date: "2026-11-20", days: 1 });
  });

  it("checks partial-day time-off overlap against shift times (AC-TOR-2)", () => {
    const partialOff = { startDate: "2026-12-11", endDate: "2026-12-11", allDay: false, startTime: "13:00", endTime: "17:00" };
    expect(timeOffOverlapsShift(partialOff, { workDate: "2026-12-11", startTime: "14:00", endTime: "22:00" })).toBe(true);
    expect(timeOffOverlapsShift(partialOff, { workDate: "2026-12-11", startTime: "06:00", endTime: "12:00" })).toBe(false);
    expect(timeOffOverlapsShift(partialOff, { workDate: "2026-12-11", startTime: "22:00", endTime: "06:00" })).toBe(false);
  });

  it("creates time off, releases overlapping shifts to open, and logs one unpublished change (AC-TOR-1)", async () => {
    const operations: Array<{ table: string; op: string; payload?: unknown }> = [];
    const shiftRows = [
      { id: "sh-overlap", work_date: "2026-12-11", start_time: "14:00:00", end_time: "22:00:00", title: "RN", facility_id: "fac-1", department_id: null, status: "confirmed" },
      { id: "sh-safe", work_date: "2026-12-11", start_time: "06:00:00", end_time: "12:00:00", title: "RN", facility_id: "fac-1", department_id: null, status: "confirmed" },
    ];
    const supabase = {
      from: (table: string) => {
        let mode: "select" | "insert" | "update" = "select";
        let payload: unknown;
        const chain: Record<string, unknown> = {
          select: () => chain,
          insert: (data: unknown) => {
            mode = "insert";
            payload = data;
            operations.push({ table, op: "insert", payload: data });
            return chain;
          },
          update: (data: unknown) => {
            mode = "update";
            payload = data;
            operations.push({ table, op: "update", payload: data });
            return chain;
          },
          eq: () => chain,
          or: () => chain,
          gte: () => chain,
          lte: () => chain,
          in: () => chain,
          limit: () => chain,
          maybeSingle: () =>
            Promise.resolve({
              data: table === "workers" ? { id: "emp-1", candidate_id: "cand-1", first_name: "Keisha", last_name: "Brooks" } : null,
              error: null,
            }),
          single: () =>
            Promise.resolve({
              data:
                table === "worker_time_off"
                  ? {
                      id: "to-1",
                      worker_id: "cand-1",
                      off_type: (payload as { off_type?: string })?.off_type ?? "Vacation",
                      start_date: "2026-12-11",
                      end_date: "2026-12-11",
                      all_day: false,
                      start_time: "13:00:00",
                      end_time: "17:00:00",
                      notes: "Family trip",
                    }
                  : null,
              error: null,
            }),
          then: (resolve: (value: unknown) => unknown) => {
            if (table === "employee_schedule_shifts" && mode === "select") {
              return Promise.resolve({ data: shiftRows, error: null }).then(resolve);
            }
            return Promise.resolve({ data: null, error: null }).then(resolve);
          },
        };
        return chain;
      },
    };

    const result = await createAdminTimeOff(supabase as never, "tenant-a", "actor-1", {
      workerId: "emp-1",
      offType: "Vacation",
      startDate: "2026-12-11",
      endDate: "2026-12-11",
      allDay: false,
      startTime: "13:00",
      endTime: "17:00",
      notes: "Family trip",
    });

    expect(result.workerName).toBe("Keisha Brooks");
    expect(result.releasedCount).toBe(1);
    expect(result.releasedShiftIds).toEqual(["sh-overlap"]);
    expect(operations).toContainEqual(
      expect.objectContaining({
        table: "worker_time_off",
        op: "insert",
        payload: expect.objectContaining({
          tenant_id: "tenant-a",
          worker_id: "cand-1",
          all_day: false,
          start_time: "13:00",
          end_time: "17:00",
        }),
      }),
    );
    expect(operations).toContainEqual(
      expect.objectContaining({
        table: "employee_schedule_shifts",
        op: "update",
        payload: expect.objectContaining({ worker_id: null, status: "open", is_dirty: true, is_published: false }),
      }),
    );
    expect(operations).toContainEqual(
      expect.objectContaining({
        table: "schedule_changes",
        op: "insert",
        payload: expect.objectContaining({
          change_type: "unassigned",
          summary: "Unassigned Keisha Brooks from 1 shift (time off)",
        }),
      }),
    );
  });
});
