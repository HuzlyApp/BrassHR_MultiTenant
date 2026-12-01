import { expect, it, vi } from "vitest";
import { findExistingPublicJobApplication } from "./public-apply-existing-application";
it("recognizes an existing application through its authenticated applicant even without a legacy profile", async () => {
  const eq = vi.fn(); const q = {select: () => q, eq, not: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({data: {id: "app-a", submitted_at: "submitted"}, error: null})}; eq.mockReturnValue(q);
  const from = vi.fn(() => q);
  expect(await findExistingPublicJobApplication({from} as never, {tenantId: "tenant-a", jobRequisitionId: "job-a", authUserId: "user-a"})).toEqual({applicationId: "app-a", submittedAt: "submitted"});
  expect(eq.mock.calls).toEqual([["tenant_id", "tenant-a"], ["job_requisition_id", "job-a"], ["applicant_auth_user_id", "user-a"]]);
  expect(from).not.toHaveBeenCalledWith("applicant_profiles");
});
it("still supports legacy profile-bound applications without matching another applicant", async () => {
  const tables: string[] = []; const filters: unknown[][] = []; let table = ""; let applicationReads = 0;
  const q = {select: () => q, eq: (...args: unknown[]) => {filters.push(args);return q;}, not: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({data: table === "applicant_profiles" ? {id: "profile-a"} : ++applicationReads === 1 ? null : {id: "legacy-app"}, error: null})};
  const from = (name: string) => {table = name; tables.push(name); return q;};
  expect(await findExistingPublicJobApplication({from} as never, {tenantId: "tenant-a", jobRequisitionId: "job-a", authUserId: "user-a"})).toMatchObject({applicationId: "legacy-app"});
  expect(filters).toContainEqual(["auth_user_id", "user-a"]); expect(filters).toContainEqual(["applicant_profile_id", "profile-a"]);
});
