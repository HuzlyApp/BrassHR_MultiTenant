import { describe, expect, it, vi } from "vitest";
import { loadEmployeeTimesheets } from "./employee-timesheets";

function database(sheets: unknown[] = [{ id: "sheet-1", worker_id: "employee-1", status: "submitted" }], error: unknown = null, approvalGate = Promise.resolve(), entryCount = 1, workerCount = 101, beforeRead?: (table: string) => Promise<void>) {
  const calls: Array<[string, string, ...unknown[]]> = [];
  const records: Record<string, unknown[]> = {
    employee_timesheet_entries: [{ id: "entry", worker_id: "employee-1", facility_id: "facility", department_id: "department", work_date: "2026-11-16", regular_minutes: 480, overtime_minutes: 0, break_minutes: 30, clock_in: "08:00", clock_out: "16:30" }],
    workers: [{ id: "employee-1", first_name: "Test", last_name: "Worker", job_role: "RN" }],
    facility: [{ id: "facility", name: "Clinic" }],
    departments: [{ id: "department", name: "Nursing" }],
    timesheets: sheets,
  };
  records.employee_timesheet_entries = Array.from({ length: entryCount }, (_, index) => ({
    ...(records.employee_timesheet_entries[0] as object), id: `entry-${index}`, worker_id: `employee-${index % workerCount + 1}`,
  }));
  const supabase = { from(table: string) {
    const result = { data: records[table] ?? [], error: table === "timesheets" ? error : null };
    const chain: object = new Proxy({}, { get: (_, method: string) => method === "then"
      ? async (resolve: (value: unknown) => unknown) => { if (table === "timesheets") await approvalGate; await beforeRead?.(table); return resolve(result); }
      : (...args: unknown[]) => {
        calls.push([table, method, ...args]);
        if (method === "range") result.data = (records[table] ?? []).slice(args[0] as number, (args[1] as number) + 1);
        return chain;
      } });
    return chain;
  } };
  return { supabase: supabase as never, calls };
}

describe("weekly timesheet approval identity", () => {
  it("overlaps two lookup chunks without starting an unbounded number of requests", async () => {
    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    const first = new Promise<void>(resolve => { releaseFirst = resolve; });
    const second = new Promise<void>(resolve => { releaseSecond = resolve; });
    let workerReads = 0;
    const { supabase, calls } = database([], null, undefined, 401, 301, async table => {
      if (table !== "workers") return;
      workerReads++;
      if (workerReads === 1) await first;
      if (workerReads === 2) await second;
    });
    const loading = loadEmployeeTimesheets(supabase, "tenant-a", "2026-11-16", "2026-11-22", { page: 1, limit: 5 });
    try {
      await vi.waitFor(() => expect(workerReads).toBe(2));
      expect(calls.filter(call => call[0] === "workers" && call[1] === "in")).toHaveLength(2);
    } finally {
      releaseFirst(); releaseSecond();
    }
    const result = await loading;
    expect(workerReads).toBe(4);
    expect(result.metrics.totalHours).toBe("3208h");
    expect(result.total).toBe(301);
    expect(calls.filter(call => call[0] === "workers" && call[1] === "in").map(call => (call[3] as string[]).length)).toEqual([100, 100, 100, 1]);
    const signals = calls.filter(call => call[1] === "abortSignal").map(call => call[2]);
    expect(new Set(signals).size).toBe(1);
  });
  it("loads a full large week with bounded ID lists and a shared request deadline", async () => {
    const { supabase, calls } = database([], null, undefined, 501);
    const result = await loadEmployeeTimesheets(supabase, "tenant-a", "2026-11-16", "2026-11-22", { page: 1, limit: 5 });
    expect(result.metrics.totalHours).toBe("4008h");
    expect(calls).toContainEqual(["employee_timesheet_entries", "range", 500, 999]);
    expect(calls.filter(call => call[1] === "in").every(call => (call[3] as string[]).length <= 100)).toBe(true);
    expect(calls.filter(call => call[1] === "abortSignal").length).toBeGreaterThan(4);
  });
  it("starts the independent employee lookup while approval status is still pending", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const { supabase, calls } = database(undefined, null, pending);
    const loading = loadEmployeeTimesheets(supabase, "tenant-a", "2026-11-16", "2026-11-22", { page: 1, limit: 5 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const overlapped = calls.some(([table, method]) => table === "workers" && method === "select");
    release();
    await loading;
    expect(overlapped).toBe(true);
  });
  it("returns the weekly sheet ID separately from the employee and scopes every lookup", async () => {
    const { supabase, calls } = database();
    const result = await loadEmployeeTimesheets(supabase, "tenant-a", "2026-11-16", "2026-11-22", { page: 1, limit: 5 });
    expect(result.timesheets[0]).toMatchObject({ id: "employee-1", workerId: "employee-1", timesheetId: "sheet-1", approvalStatus: "submitted", totalHours: "8h" });
    for (const table of ["employee_timesheet_entries", "workers", "facility", "departments", "timesheets"]) {
      expect(calls).toContainEqual([table, "eq", "tenant_id", "tenant-a"]);
    }
    expect(calls).toContainEqual(["timesheets", "eq", "period_start", "2026-11-16"]);
    expect(calls).toContainEqual(["timesheets", "eq", "period_end", "2026-11-22"]);
    expect(calls).toContainEqual(["timesheets", "in", "worker_id", ["employee-1"]]);
  });
  it("never substitutes the employee ID when a period sheet is missing", async () => {
    const { supabase } = database([]);
    const result = await loadEmployeeTimesheets(supabase, "tenant-a", "2026-11-16", "2026-11-22", { page: 1, limit: 5 });
    expect(result.timesheets[0]).toMatchObject({ timesheetId: null, approvalStatus: null });
  });
  it("propagates a failed approval-status lookup rather than guessing", async () => {
    const { supabase } = database([], new Error("Database unavailable"));
    await expect(loadEmployeeTimesheets(supabase, "tenant-a", "2026-11-16", "2026-11-22", { page: 1, limit: 5 })).rejects.toThrow("Database unavailable");
  });
});
