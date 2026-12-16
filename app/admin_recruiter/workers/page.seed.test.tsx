import { beforeEach, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
const m = vi.hoisted(() => ({ auth: vi.fn(), load: vi.fn(), db: {} }));
vi.mock("@/lib/auth/cached-staff-auth", () => ({ getCachedStaffApiSession: m.auth }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => m.db }));
vi.mock("@/lib/admin/load-employment-worker-directory", () => ({ loadEmploymentWorkerDirectory: m.load }));
vi.mock("./WorkersPageClient", () => ({ default: () => null }));
import Page from "./page";
beforeEach(() => { vi.clearAllMocks(); m.auth.mockResolvedValue({ userId: "staff", authUser: { id: "staff" } }); m.load.mockResolvedValue(NextResponse.json({ workers: [{ id: "worker" }] })); });
it("uses the shared directory with server-only external-user restrictions", async () => {
  expect((await Page()).props.initialWorkers).toEqual([{ id: "worker" }]);
  const [req, auth, db, seedOnly] = m.load.mock.calls[0];
  expect(req.nextUrl.searchParams.toString()).toBe("directoryRole=worker&tab=all");
  expect(auth.userId).toBe("staff"); expect(db).toBe(m.db); expect(seedOnly).toBe(true);
});
it("does not load a denied session", async () => {
  m.auth.mockResolvedValue(NextResponse.json({}, { status: 403 }));
  expect((await Page()).props.initialWorkers).toBeNull(); expect(m.load).not.toHaveBeenCalled();
});
it("falls back for external users or an unavailable tenant", async () => {
  m.load.mockResolvedValue(NextResponse.json({}, { status: 403 })); expect((await Page()).props.initialWorkers).toBeNull();
  m.load.mockResolvedValue(NextResponse.json({}, { status: 400 })); expect((await Page()).props.initialWorkers).toBeNull();
});
