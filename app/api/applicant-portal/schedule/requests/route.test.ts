import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApprovedApplicant: vi.fn(),
  resolveEmploymentWorkerId: vi.fn(),
  previewTimeOffShiftConflicts: vi.fn(),
}));

vi.mock("@/lib/applicant-portal/request", () => ({
  requireApprovedApplicant: mocks.requireApprovedApplicant,
}));
vi.mock("@/lib/applicant-portal/employment-worker", () => ({
  resolveEmploymentWorkerId: mocks.resolveEmploymentWorkerId,
}));
vi.mock("@/lib/scheduling/time-off-service", () => ({
  previewTimeOffShiftConflicts: mocks.previewTimeOffShiftConflicts,
}));

import { POST } from "./route";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const WORKER_ID = "22222222-2222-4222-8222-222222222222";
const PEER_ID = "33333333-3333-4333-8333-333333333333";
const SHIFT_A = "44444444-4444-4444-8444-444444444444";
const SHIFT_B = "55555555-5555-4555-8555-555555555555";

describe("POST /api/applicant-portal/schedule/requests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveEmploymentWorkerId.mockResolvedValue(WORKER_ID);
  });

  it("submits a drop request for the worker's published shift", async () => {
    const insertedPayloads: Array<Record<string, unknown>> = [];
    mocks.requireApprovedApplicant.mockResolvedValue({
      applicant: { id: "cand-1", tenant_id: TENANT_ID },
      user: { id: "user-1" },
      supabase: {
        from: (table: string) => {
          if (table === "employee_schedule_shifts") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { id: SHIFT_A, worker_id: WORKER_ID, status: "confirmed", is_published: true },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "schedule_drop_requests") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      eq: () => ({
                        maybeSingle: async () => ({ data: null, error: null }),
                      }),
                    }),
                  }),
                }),
              }),
              insert: (row: Record<string, unknown>) => {
                insertedPayloads.push(row);
                return {
                  select: () => ({
                    single: async () => ({
                      data: { id: "drop-1", shift_id: SHIFT_A, reason: row.reason, status: "pending", created_at: "2026-12-29T00:00:00Z" },
                      error: null,
                    }),
                  }),
                };
              },
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      },
    });

    const req = new NextRequest("http://localhost/api/applicant-portal/schedule/requests", {
      method: "POST",
      body: JSON.stringify({ kind: "drop", shiftId: SHIFT_A, reason: "Family conflict" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(insertedPayloads[0]).toMatchObject({
      tenant_id: TENANT_ID,
      worker_id: WORKER_ID,
      shift_id: SHIFT_A,
      reason: "Family conflict",
    });
  });

  it("submits a swap request across two published shifts", async () => {
    const insertedPayloads: Array<Record<string, unknown>> = [];
    mocks.requireApprovedApplicant.mockResolvedValue({
      applicant: { id: "cand-1", tenant_id: TENANT_ID },
      user: { id: "user-1" },
      supabase: {
        from: (table: string) => {
          if (table === "employee_schedule_shifts") {
            return {
              select: () => ({
                eq: () => ({
                  in: async () => ({
                    data: [
                      { id: SHIFT_A, worker_id: WORKER_ID, status: "confirmed", is_published: true },
                      { id: SHIFT_B, worker_id: PEER_ID, status: "confirmed", is_published: true },
                    ],
                    error: null,
                  }),
                }),
              }),
            };
          }
          if (table === "schedule_swap_requests") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      eq: () => ({
                        maybeSingle: async () => ({ data: null, error: null }),
                      }),
                    }),
                  }),
                }),
              }),
              insert: (row: Record<string, unknown>) => {
                insertedPayloads.push(row);
                return {
                  select: () => ({
                    single: async () => ({
                      data: { id: "swap-1", ...row, status: "pending", created_at: "2026-12-29T00:00:00Z" },
                      error: null,
                    }),
                  }),
                };
              },
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      },
    });

    const req = new NextRequest("http://localhost/api/applicant-portal/schedule/requests", {
      method: "POST",
      body: JSON.stringify({
        kind: "swap",
        shiftId: SHIFT_A,
        targetWorkerId: PEER_ID,
        targetShiftId: SHIFT_B,
        reason: "Trading morning for afternoon",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(insertedPayloads[0]).toMatchObject({
      requester_worker_id: WORKER_ID,
      target_worker_id: PEER_ID,
      requester_shift_id: SHIFT_A,
      target_shift_id: SHIFT_B,
    });
  });

  it("falls back smoothly when worker_requests lacks partial-day columns in DB", async () => {
    const insertCalls: Array<Record<string, unknown>> = [];
    mocks.requireApprovedApplicant.mockResolvedValue({
      applicant: { id: "cand-1", tenant_id: TENANT_ID },
      user: { id: "user-1" },
      supabase: {
        from: () => ({
          insert: (row: Record<string, unknown>) => {
            insertCalls.push(row);
            return {
              select: () => ({
                single: async () =>
                  insertCalls.length === 1
                    ? { data: null, error: { message: 'column "all_day" of relation "worker_requests" does not exist' } }
                    : { data: { id: "req-1", status: "pending", off_type: "Vacation", start_date: "2026-12-30", end_date: "2026-12-30" }, error: null },
              }),
            };
          },
        }),
      },
    });

    const req = new NextRequest("http://localhost/api/applicant-portal/schedule/requests", {
      method: "POST",
      body: JSON.stringify({
        kind: "time_off",
        offType: "Vacation",
        startDate: "2026-12-30",
        endDate: "2026-12-30",
        allDay: false,
        startTime: "09:00",
        endTime: "12:00",
        note: "Dentist appointment",
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(insertCalls).toHaveLength(2);
    expect(insertCalls[0]).toHaveProperty("all_day", false);
    expect(insertCalls[1]).not.toHaveProperty("all_day");
    expect(String(insertCalls[1].notes)).toContain("Partial day: 09:00–12:00");
  });
});
