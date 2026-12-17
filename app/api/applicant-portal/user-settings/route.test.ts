import { expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { requireApprovedApplicant } = vi.hoisted(() => ({ requireApprovedApplicant: vi.fn() }));
vi.mock("@/lib/applicant-portal/request", () => ({ requireApprovedApplicant }));
import { PATCH } from "./route";

it.each(["<b>Carl</b>", "<img src=x onerror=alert(1)>"])("rejects markup in preferred name before any profile write: %s", async (preferredName) => {
  const update = vi.fn();
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: "worker-a" }, error: null }), update };
  requireApprovedApplicant.mockResolvedValue({ applicant: { id: "worker-a", tenant_id: "tenant-a" }, user: { id: "user-a" }, supabase: { from: vi.fn().mockReturnValue(query) } });
  const response = await PATCH(new NextRequest("http://localhost/api/applicant-portal/user-settings", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ firstName: "Carl", lastName: "Jones", preferredName, phone: "5125550114" }),
  }));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fieldErrors: { preferredName: "Preferred name must be plain text without HTML tags." } });
  expect(update).not.toHaveBeenCalled();
});

it("rejects an Address line 2 longer than 200 characters", async () => {
  const update = vi.fn();
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: "worker-a" }, error: null }), update };
  requireApprovedApplicant.mockResolvedValue({ applicant: { id: "worker-a", tenant_id: "tenant-a" }, user: { id: "user-a" }, supabase: { from: vi.fn().mockReturnValue(query) } });
  const response = await PATCH(new NextRequest("http://localhost/api/applicant-portal/user-settings", {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ firstName: "Carl", lastName: "Jones", phone: "5125550114", address2: "x".repeat(201) }),
  }));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fieldErrors: { address2: "Address line 2 must be 200 characters or fewer." } });
  expect(update).not.toHaveBeenCalled();
});
