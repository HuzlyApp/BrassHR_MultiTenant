import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const m = vi.hoisted(() => ({ external: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/staff-tenant-scope", () => ({ resolveStaffTenantScope: async () => ({ mode: "scoped", tenantId: "verified" }) }));
vi.mock("@/lib/auth/external-users", () => ({ resolveExternalUserAccess: m.external, matchesExternalWorkerScope: () => true, recordExternalUserAudit: vi.fn() }));
import { loadEmploymentWorkerDirectory } from "./load-employment-worker-directory";
const auth = { userId: "staff", authUser: { id: "staff" } };
beforeEach(() => { vi.clearAllMocks(); });
it("does not query unrestricted worker rows for external server seeds", async () => {
  m.external.mockResolvedValue({ isExternal: true });
  const response = await loadEmploymentWorkerDirectory(new NextRequest("https://internal.invalid/api/admin/employment-workers"), auth as never, { from: m.from } as never, true);
  expect(response.status).toBe(403); expect(m.from).not.toHaveBeenCalled(); expect(m.external).toHaveBeenCalledWith(expect.anything(), "verified", "staff");
});
it("fails closed before reading worker rows if external classification is unavailable", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {}); m.external.mockRejectedValue(Error("offline"));
  const response = await loadEmploymentWorkerDirectory(new NextRequest("https://internal.invalid/api/admin/employment-workers"), auth as never, { from: m.from } as never, true);
  expect(response.status).toBe(500); expect(m.from).not.toHaveBeenCalled(); log.mockRestore();
});
