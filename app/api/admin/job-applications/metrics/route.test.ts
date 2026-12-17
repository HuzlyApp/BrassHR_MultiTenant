import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), tenant: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: mocks.auth }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: mocks.tenant }));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({ from: mocks.from, rpc: mocks.rpc }),
}));
import { GET } from "./route";
const metrics = {
  countingUnit: "unique_applicants",
  timeframes: { all_time: { total: 31000, review: 21000, shortlisted: 100, hired: 25 } },
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "staff" });
  mocks.tenant.mockResolvedValue("tenant-a");
  mocks.rpc.mockResolvedValue({ data: metrics, error: null });
});
describe("applicant metrics", () => {
  it("returns aggregates beyond the REST row limit without downloading applicants or rerunning the list", async () => {
    const response = await GET(new NextRequest("https://app.test/api/admin/job-applications/metrics?tenantId=untrusted"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(metrics);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("staff_application_metrics", {
      p_tenant_id: "tenant-a", p_job_id: null,
    });
  });
  it("preserves a validated job scope", async () => {
    const jobId = "6182a4fb-7b03-4f33-9a17-d069c1c85009";
    await GET(new NextRequest(`https://app.test/api/admin/job-applications/metrics?jobId=${jobId}`));
    expect(mocks.rpc).toHaveBeenCalledWith("staff_application_metrics", { p_tenant_id: "tenant-a", p_job_id: jobId });
  });
  it("ignores an invalid job id", async () => {
    await GET(new NextRequest("https://app.test/api/admin/job-applications/metrics?jobId=invalid"));
    expect(mocks.rpc).toHaveBeenCalledWith("staff_application_metrics", { p_tenant_id: "tenant-a", p_job_id: null });
  });
  it("does not report false zeros when the aggregate fails", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("Count unavailable") });
    expect((await GET(new NextRequest("https://app.test/api/admin/job-applications/metrics"))).status).toBe(500);
  });
  it("rejects a missing aggregate result", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    expect((await GET(new NextRequest("https://app.test/api/admin/job-applications/metrics"))).status).toBe(500);
  });
  it("requires authentication before querying", async () => {
    mocks.auth.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    expect((await GET(new NextRequest("https://app.test/api/admin/job-applications/metrics"))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("requires a server-resolved tenant", async () => {
    mocks.tenant.mockResolvedValue(null);
    expect((await GET(new NextRequest("https://app.test/api/admin/job-applications/metrics"))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
