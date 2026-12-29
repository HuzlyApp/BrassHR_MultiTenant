import { NextRequest, NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireApprovedApplicant: vi.fn(),
  resolveEmploymentWorkerId: vi.fn(),
  transitionEmployeeScheduleShiftStatus: vi.fn(),
}));

vi.mock("@/lib/applicant-portal/request", () => ({
  requireApprovedApplicant: mocks.requireApprovedApplicant,
}));
vi.mock("@/lib/applicant-portal/employment-worker", () => ({
  resolveEmploymentWorkerId: mocks.resolveEmploymentWorkerId,
}));
vi.mock("@/lib/scheduling/employee-schedule-service", () => ({
  transitionEmployeeScheduleShiftStatus: mocks.transitionEmployeeScheduleShiftStatus,
}));

import { POST } from "./route";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const SHIFT_ID = "22222222-2222-4222-8222-222222222222";
const WORKER_ID = "33333333-3333-4333-8333-333333333333";

function mockCtx(shiftRow: Record<string, unknown> | null) {
  return {
    applicant: { id: "cand-1", tenant_id: TENANT_ID },
    user: { id: "user-1" },
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: shiftRow, error: null }),
            }),
          }),
        }),
      }),
    },
  };
}

describe("POST /api/applicant-portal/schedule/shifts/[id]/callout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.resolveEmploymentWorkerId.mockResolvedValue(WORKER_ID);
  });

  it("passes auth failure response through", async () => {
    mocks.requireApprovedApplicant.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    const req = new NextRequest("http://localhost/api/applicant-portal/schedule/shifts/123/callout", { method: "POST" });
    const res = await POST(req, { params: Promise.resolve({ id: SHIFT_ID }) });
    expect(res.status).toBe(401);
  });

  it("rejects calling out of someone else's shift", async () => {
    mocks.requireApprovedApplicant.mockResolvedValue(
      mockCtx({ id: SHIFT_ID, worker_id: "44444444-4444-4444-8444-444444444444", status: "confirmed", is_published: true }),
    );
    const req = new NextRequest(`http://localhost/api/applicant-portal/schedule/shifts/${SHIFT_ID}/callout`, {
      method: "POST",
      body: JSON.stringify({ reason: "Sick" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: SHIFT_ID }) });
    expect(res.status).toBe(403);
  });

  it("records a callout via transitionEmployeeScheduleShiftStatus for the worker's own shift", async () => {
    mocks.requireApprovedApplicant.mockResolvedValue(
      mockCtx({ id: SHIFT_ID, worker_id: WORKER_ID, status: "confirmed", is_published: true }),
    );
    mocks.transitionEmployeeScheduleShiftStatus.mockResolvedValue({
      id: SHIFT_ID,
      status: "callout",
      calloutReason: "Sick: Fever",
    });
    const req = new NextRequest(`http://localhost/api/applicant-portal/schedule/shifts/${SHIFT_ID}/callout`, {
      method: "POST",
      body: JSON.stringify({ reason: "Sick", note: "Fever" }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: SHIFT_ID }) });
    expect(res.status).toBe(200);
    expect(mocks.transitionEmployeeScheduleShiftStatus).toHaveBeenCalledWith(
      expect.anything(),
      TENANT_ID,
      SHIFT_ID,
      "callout",
      "Sick: Fever",
    );
    const json = (await res.json()) as { shift?: { status?: string } };
    expect(json.shift?.status).toBe("callout");
  });
});
