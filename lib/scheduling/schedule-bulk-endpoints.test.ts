import { describe, expect, it, vi } from "vitest";
import { assertWorkerWeeklyHoursLimit } from "@/lib/scheduling/employee-schedule-service";
import { clearScheduleRange, copyPreviousWeekSchedule } from "@/lib/scheduling/schedule-admin-service";
import { EmployeeScheduleConflictError } from "@/lib/scheduling/employee-schedule";

describe("assertWorkerWeeklyHoursLimit (API-16)", () => {
  it("throws HOURS_LIMIT_WARNING unless hoursOverride is set, then logs audit override", async () => {
    const auditLogs: Array<Record<string, unknown>> = [];

    const sb = {
      from(table: string) {
        if (table === "workers") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { first_name: "Maya", max_hours_per_week: 40 },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "employee_schedule_shifts") {
          return {
            select: () => {
              const chain: Record<string, unknown> = {
                eq: () => chain,
                gte: () => chain,
                lte: () => chain,
                is: async () => ({
                  data: [
                    { id: "s1", work_date: "2026-12-14", start_time: "08:00:00", end_time: "18:00:00", unpaid_break_minutes: 0 },
                    { id: "s2", work_date: "2026-12-15", start_time: "08:00:00", end_time: "18:00:00", unpaid_break_minutes: 0 },
                    { id: "s3", work_date: "2026-12-16", start_time: "08:00:00", end_time: "18:00:00", unpaid_break_minutes: 0 },
                    { id: "s4", work_date: "2026-12-17", start_time: "08:00:00", end_time: "16:00:00", unpaid_break_minutes: 0 },
                  ],
                  error: null,
                }),
              };
              return chain;
            },
          };
        }
        if (table === "analytics_audit_logs") {
          return {
            insert: async (row: Record<string, unknown>) => {
              auditLogs.push(row);
              return { error: null };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    await expect(
      assertWorkerWeeklyHoursLimit(sb as never, "tenant-1", {
        workerId: "w1",
        workDate: "2026-12-18",
        startTime: "08:00",
        endTime: "16:00",
        unpaidBreakMinutes: 0,
      }),
    ).rejects.toThrow(EmployeeScheduleConflictError);

    await assertWorkerWeeklyHoursLimit(sb as never, "tenant-1", {
      workerId: "w1",
      workDate: "2026-12-18",
      startTime: "08:00",
      endTime: "16:00",
      unpaidBreakMinutes: 0,
      hoursOverride: true,
      actorUserId: "admin-1",
    });

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toMatchObject({
      action: "hours_limit.override",
      tenant_id: "tenant-1",
    });
  });
});

describe("copyPreviousWeekSchedule & clearScheduleRange (API-09 / API-10)", () => {
  it("copies eligible previous-week assignments and skips over-hours / conflicting ones", async () => {
    const updatedCalls: Array<{ id: string; payload: Record<string, unknown> }> = [];
    const changes: Array<Record<string, unknown>> = [];

    const sb = {
      from(table: string) {
        if (table === "employee_schedule_shifts") {
          return {
            select: () => {
              const chain: Record<string, unknown> = {
                eq: () => chain,
                gte: () => chain,
                lte: async () => ({
                  data: [
                    // previous week: Mon Dec 7 (assigned to w1)
                    {
                      id: "prev-1",
                      worker_id: "w1",
                      facility_id: "fac-1",
                      department_id: "dep-1",
                      work_date: "2026-12-07",
                      start_time: "08:00:00",
                      end_time: "16:00:00",
                      title: "RN",
                      status: "confirmed",
                      unpaid_break_minutes: 0,
                    },
                    // current week: Mon Dec 14 (open)
                    {
                      id: "cur-1",
                      worker_id: null,
                      facility_id: "fac-1",
                      department_id: "dep-1",
                      work_date: "2026-12-14",
                      start_time: "08:00:00",
                      end_time: "16:00:00",
                      title: "RN",
                      status: "open",
                      unpaid_break_minutes: 0,
                    },
                  ],
                  error: null,
                }),
              };
              return chain;
            },
            update: (payload: Record<string, unknown>) => ({
              eq: () => ({
                eq: async (_col: string, id: string) => {
                  updatedCalls.push({ id, payload });
                  return { error: null };
                },
              }),
            }),
          };
        }
        if (table === "workers") {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            in: async () => ({ data: [{ id: "w1", max_hours_per_week: 40, candidate_id: null }], error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: [{ id: "w1", candidate_id: null }], error: null }),
          };
          return chain;
        }
        if (table === "facility") {
          return {
            select: () => ({
              eq: async () => ({ data: [{ id: "fac-1", client_id: null }], error: null }),
            }),
          };
        }
        if (table === "worker_weekly_availability" || table === "worker_unavailable_dates" || table === "worker_time_off") {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            in: () => chain,
            lte: () => chain,
            gte: () => chain,
            then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
          };
          return chain;
        }
        if (table === "worker_qualifications" || table === "position_required_credentials" || table === "worker_credentials") {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            order: async () => ({ data: [], error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
          };
          return chain;
        }
        if (table === "schedule_changes") {
          return {
            insert: vi.fn(async (row: Record<string, unknown>) => {
              changes.push(row);
              return { error: null };
            }),
          };
        }
        return {
          select: () => ({ eq: async () => ({ data: [], error: null }) }),
        };
      },
    };

    const res = await copyPreviousWeekSchedule(sb as never, "tenant-1", {
      start: "2026-12-14",
      end: "2026-12-20",
    });

    expect(res.copiedCount).toBe(1);
    expect(res.updatedShiftIds).toEqual(["cur-1"]);
    expect(res.beforeShifts[0]).toMatchObject({ id: "cur-1", workerId: null, status: "open" });
    expect(updatedCalls[0].payload).toMatchObject({ worker_id: "w1", status: "unconfirmed" });
    expect(changes[0]).toMatchObject({ change_type: "copied", worker_id: "w1" });
  });

  it("clears non-confirmed shifts while keeping confirmed shifts when keepConfirmed=true", async () => {
    const clearedPayloads: Array<Record<string, unknown>> = [];
    const clearedIdsArgs: string[][] = [];
    const changes: Array<Record<string, unknown>> = [];

    const sb = {
      from(table: string) {
        if (table === "employee_schedule_shifts") {
          return {
            select: () => {
              const chain: Record<string, unknown> = {
                eq: () => chain,
                gte: () => chain,
                lte: async () => ({
                  data: [
                    {
                      id: "s-conf",
                      worker_id: "w1",
                      facility_id: "fac-1",
                      department_id: "dep-1",
                      work_date: "2026-12-14",
                      start_time: "08:00:00",
                      end_time: "16:00:00",
                      title: "RN",
                      status: "confirmed",
                    },
                    {
                      id: "s-unconf",
                      worker_id: "w2",
                      facility_id: "fac-1",
                      department_id: "dep-1",
                      work_date: "2026-12-15",
                      start_time: "08:00:00",
                      end_time: "16:00:00",
                      title: "RN",
                      status: "unconfirmed",
                    },
                  ],
                  error: null,
                }),
              };
              return chain;
            },
            update: (payload: Record<string, unknown>) => {
              clearedPayloads.push(payload);
              return {
                eq: () => ({
                  in: async (_col: string, ids: string[]) => {
                    clearedIdsArgs.push(ids);
                    return { error: null };
                  },
                }),
              };
            },
          };
        }
        if (table === "schedule_changes") {
          return {
            insert: vi.fn(async (row: Record<string, unknown>) => {
              changes.push(row);
              return { error: null };
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const res = await clearScheduleRange(sb as never, "tenant-1", {
      start: "2026-12-14",
      end: "2026-12-20",
      keepConfirmed: true,
    });

    expect(res.clearedCount).toBe(1);
    expect(res.clearedShiftIds).toEqual(["s-unconf"]);
    expect(res.beforeShifts[0]).toMatchObject({ id: "s-unconf", workerId: "w2", status: "unconfirmed" });
    expect(clearedIdsArgs[0]).toEqual(["s-unconf"]);
    expect(clearedPayloads[0]).toMatchObject({ worker_id: null, status: "open" });
    expect(changes[0]).toMatchObject({ change_type: "cleared", previous_worker_id: "w2" });
  });
});
