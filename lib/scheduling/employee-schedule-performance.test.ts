import { describe, expect, it } from "vitest";
import { loadEmployeeScheduleWeek } from "./employee-schedule-service";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("schedule week read performance", () => {
  it("starts tenant-scoped workers and shifts together, retaining date/facility filters", async () => {
    const workers = deferred<{ data: never[]; error: null }>();
    const started: string[] = [];
    const filters: unknown[][] = [];
    const client = { from: (table: string) => {
      const query = {
        select: () => query, order: () => query, limit: () => query, range: () => query,
        in: (...args: unknown[]) => { filters.push([table, "in", ...args]); return query; },
        is: (...args: unknown[]) => { filters.push([table, "is", ...args]); return query; },
        eq: (...args: unknown[]) => { filters.push([table, ...args]); return query; },
        gte: (...args: unknown[]) => { filters.push([table, "gte", ...args]); return query; },
        lte: (...args: unknown[]) => { filters.push([table, "lte", ...args]); return query; },
        then: (resolve: (value: unknown) => unknown) => {
          started.push(table);
          return (table === "workers" ? workers.promise : Promise.resolve({ data: [], error: null })).then(resolve);
        },
      };
      return query;
    } };
    const result = loadEmployeeScheduleWeek(client as never, "tenant-a", "2026-11-23", "2026-11-29", "facility-a");
    await Promise.resolve(); await Promise.resolve();
    const startedBeforeWorkersFinished = [...started];
    workers.resolve({ data: [], error: null });
    expect(await result).toMatchObject({ employees: [], shifts: [] });
    expect(startedBeforeWorkersFinished).toEqual(expect.arrayContaining(["workers", "employee_schedule_shifts"]));
    expect(startedBeforeWorkersFinished).toHaveLength(2);
    expect(filters).toContainEqual(["workers", "tenant_id", "tenant-a"]);
    expect(filters).toContainEqual(["employee_schedule_shifts", "tenant_id", "tenant-a"]);
    expect(filters).toContainEqual(["employee_schedule_shifts", "facility_id", "facility-a"]);
    expect(filters).toContainEqual(["employee_schedule_shifts", "gte", "work_date", "2026-11-23"]);
    expect(filters).toContainEqual(["employee_schedule_shifts", "lte", "work_date", "2026-11-29"]);
  });

  it("loads the coverage grid from shifts and assigned worker names before the full worker directory", async () => {
    const started: string[] = [];
    const selects: string[] = [];
    const client = { from: (table: string) => {
      const query = {
        select: (columns: string) => { selects.push(`${table}:${columns}`); return query; },
        order: () => query, limit: () => query, range: () => query,
        in: () => query, is: () => query, eq: () => query, gte: () => query, lte: () => query,
        then: (resolve: (value: unknown) => unknown) => {
          started.push(table);
          const data = table === "employee_schedule_shifts"
            ? [{ id: "shift-a", worker_id: "worker-a", facility_id: "facility-a", department_id: null, work_date: "2026-11-23", start_time: "08:00", end_time: "17:00", title: "Nurse", rate_per_hour: null, notes: null }]
            : table === "workers"
              ? [{ id: "worker-a", candidate_id: "candidate-a", first_name: "Ann", last_name: "Lee", job_role: "Nurse", primary_position: "Nurse" }]
              : table === "facility"
                ? [{ id: "facility-a", name: "North" }]
                : [];
          return Promise.resolve({ data, error: null }).then(resolve);
        },
      };
      return query;
    } };
    const result = await loadEmployeeScheduleWeek(client as never, "tenant-a", "2026-11-23", "2026-11-29", "facility-a", "grid");
    expect(started[0]).toBe("employee_schedule_shifts");
    expect(started).not.toContain("job_applications");
    expect(started).not.toContain("worker_weekly_availability");
    expect(selects.some((entry) => entry.startsWith("workers:") && entry.includes("source_job_application_id"))).toBe(false);
    expect(result.meta.scope).toBe("grid");
    expect(result.shifts).toHaveLength(1);
    expect(result.employees[0]).toMatchObject({ id: "worker-a", name: "Ann Lee" });
    expect(result.availability).toEqual([]);
  });

  it("queries workers once and chunks availability filters in workers scope", async () => {
    const workerQueries: string[] = [];
    const inCalls: Array<{ table: string; column: string; size: number }> = [];
    const manyWorkers = Array.from({ length: 95 }, (_, index) => ({
      id: `worker-${index + 1}`,
      candidate_id: `cand-${index + 1}`,
      first_name: "Worker",
      last_name: String(index + 1),
      job_role: "Nurse",
      location: null,
      status: "active",
      source_job_application_id: null,
      application_snapshot: { jobRequisitionId: "job-1" },
      max_hours_per_week: 36,
      reliability_score: 90,
      attendance_score: 95,
      primary_position: "Nurse",
    }));

    const client = {
      from: (table: string) => {
        const query = {
          select: (columns: string) => {
            if (table === "workers") workerQueries.push(columns);
            return query;
          },
          order: () => query,
          limit: () => query,
          range: () => query,
          not: () => query,
          is: () => query,
          eq: () => query,
          gte: () => query,
          lte: () => query,
          in: (column: string, values: unknown[]) => {
            inCalls.push({ table, column, size: values.length });
            return query;
          },
          then: (resolve: (value: unknown) => unknown) => {
            const data = table === "workers" ? manyWorkers : [];
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return query;
      },
    };

    const result = await loadEmployeeScheduleWeek(
      client as never,
      "tenant-a",
      "2026-11-23",
      "2026-11-29",
      null,
      "workers",
    );

    expect(result.meta.scope).toBe("workers");
    expect(result.employees).toHaveLength(95);
    expect(result.availability).toHaveLength(95);
    expect(result.availability[0]?.maxHoursPerWeek).toBe(36);
    expect(workerQueries).toHaveLength(1);
    expect(inCalls.filter((entry) => entry.table === "worker_weekly_availability").every((entry) => entry.size <= 80)).toBe(true);
    expect(inCalls.filter((entry) => entry.table === "worker_unavailable_dates").every((entry) => entry.size <= 80)).toBe(true);
  });
});
