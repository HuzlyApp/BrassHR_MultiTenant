import { expect, it, vi } from "vitest";
import { isApplicationDocumentAccessLocked } from "./application-document-access";
it.each(["archived", "closed", "rejected", "withdrawn"])("locks document links for %s applications", async status => {
  const query = {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: async () => ({data: {status}, error: null})};
  expect(await isApplicationDocumentAccessLocked({from: () => query} as never, {tenantId: "tenant-a", applicationId: "app-a", workerId: "worker-a"})).toBe(true);
});
it("fails closed when a supplied application does not belong to the selected worker and tenant", async () => {
  const query = {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: async () => ({data: null, error: null})};
  expect(await isApplicationDocumentAccessLocked({from: () => query} as never, {tenantId: "tenant-a", applicationId: "other-app", workerId: "worker-a"})).toBe(true);
  expect(query.eq.mock.calls).toEqual([["id", "other-app"], ["tenant_id", "tenant-a"], ["worker_id", "worker-a"]]);
});
it("allows document links for an owned active application", async () => {
  const query = {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: async () => ({data: {status: "new"}, error: null})};
  expect(await isApplicationDocumentAccessLocked({from: () => query} as never, {tenantId: "tenant-a", applicationId: "app-a", workerId: "worker-a"})).toBe(false);
});
it.each(["closed", "archived"])("locks documents when the parent job is %s even if the application is still new", async status => {
  const query = {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: async () => ({data: {status: "new", job_requisitions: {status}}, error: null})};
  expect(await isApplicationDocumentAccessLocked({from: () => query} as never, {tenantId: "tenant-a", applicationId: "app-a", workerId: "worker-a"})).toBe(true);
});
