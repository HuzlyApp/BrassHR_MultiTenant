import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
const mocks = vi.hoisted(() => ({auth: vi.fn(), link: vi.fn(), row: {data: null as null | {id: string; status: string; job_requisitions?: {status: string; public_job_token: string}}, error: null}, eq: vi.fn()}));
vi.mock("@/lib/applicant-portal/request", () => ({requireApprovedApplicant: mocks.auth, readApplicantPortalTenantSlugFromRequest: () => "zippy"}));
vi.mock("@/lib/onboarding/applicant-continuation-link", () => ({createApplicantContinuationLink: mocks.link}));
const id = "11111111-1111-4111-8111-111111111111";
beforeEach(() => {
  vi.resetAllMocks(); mocks.row.data = {id, status: "new", job_requisitions: {status: "open", public_job_token: "job-token"}};
  const query = {select: () => query, eq: mocks.eq, maybeSingle: async () => mocks.row}; mocks.eq.mockReturnValue(query);
  mocks.auth.mockResolvedValue({supabase: {from: () => query}, applicant: {id: "worker-a", tenant_id: "tenant-a"}});
  mocks.link.mockResolvedValue({url: "https://qa.invalid/application/continue?token=mock"});
});
const request = () => POST(new NextRequest("https://qa.invalid/api/applicant-portal/applications/test/continue", {method: "POST"}), {params: Promise.resolve({id})});
it("opens only the signed-in candidate's selected tenant application without sending email", async () => {
  const response = await request(); expect(response.status).toBe(200);
  expect(mocks.eq.mock.calls).toEqual([["id", id], ["worker_id", "worker-a"], ["tenant_id", "tenant-a"]]);
  expect(mocks.link).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({workerId: "worker-a", tenantId: "tenant-a", applicationId: id, markSent: false}));
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});
it("BUG-348 navigates directly to the resolved application step URL instead of /application/continue", async () => {
  mocks.link.mockResolvedValueOnce({
    url: "https://qa.invalid/application/continue?token=mock",
    target: {
      path: `/application/authorizations-documents?tenant=zippy&applicationId=${id}&job_token=job-tok&resume=1`,
      stepKey: "authorizations_2",
      stepType: "document_upload",
    },
  });
  const response = await request();
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({
    url: `https://qa.invalid/application/authorizations-documents?tenant=zippy&applicationId=${id}&job_token=job-tok&resume=1`,
  });
});
it("does not generate a continuation link for another candidate's application", async () => {
  mocks.row.data = null; expect((await request()).status).toBe(404); expect(mocks.link).not.toHaveBeenCalled();
});
it.each(["archived", "rejected", "withdrawn", "closed"])("does not resume a %s application", async status => {
  mocks.row.data = {id, status}; expect((await request()).status).toBe(409); expect(mocks.link).not.toHaveBeenCalled();
});

it.each(["closed", "draft", "archived", "paused"])("BUG-569/582 blocks tasks for a %s job before generating any continuation link", async status => {
 mocks.row.data = {id, status: "new", job_requisitions: {status, public_job_token: "job-token"}};
 const response = await request(); expect(response.status).toBe(409); expect((await response.json()).error).toContain("Contact the hiring team"); expect(mocks.link).not.toHaveBeenCalled();
});
