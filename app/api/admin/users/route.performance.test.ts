import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), permission: vi.fn(), directory: vi.fn(), client: vi.fn() }));
vi.mock("@/lib/auth/api-session", () => ({ requireStaffApiSession: mocks.auth }));
vi.mock("@/lib/auth/user-management", () => ({ requireUserManagement: mocks.permission }));
vi.mock("@/lib/admin/staff-directory", () => ({ listStaffDirectory: mocks.directory, inviteStaff: vi.fn(), staffDirectoryErrorResponse: () => ({ error: "Directory unavailable", status: 500 }) }));
vi.mock("@/lib/jobs/tenant", () => ({ resolveStaffTenantId: async () => "tenant-a" }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: mocks.client }));
import { GET } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "staff-a" });
  mocks.permission.mockResolvedValue(null);
});

it("loads role options while the staff directory is pending", async () => {
  let release!: (value: unknown) => void;
  mocks.directory.mockReturnValue(new Promise(resolve => { release = resolve; }));
  const eq = vi.fn().mockReturnThis();
  const order = vi.fn(async () => ({ data: [{ role_key: "hr", label: "HR", is_admin: false }], error: null }));
  const query = { select: vi.fn().mockReturnThis(), eq, order };
  const sb = { from: vi.fn(() => query) };
  mocks.client.mockReturnValue(sb);
  const loading = GET();
  try { await vi.waitFor(() => expect(order).toHaveBeenCalled()); }
  finally { release([{ id: "user-a" }]); }
  const response = await loading;
  expect(await response.json()).toMatchObject({ users: [{ id: "user-a" }], roles: [{ key: "hr", label: "HR", isAdmin: false }], canManage: true });
  expect(eq).toHaveBeenCalledWith("tenant_id", "tenant-a");
  expect(mocks.directory).toHaveBeenCalledWith(sb, { tenantId: "tenant-a", actorUserId: "staff-a" });
});

it("retains the user list when optional role metadata fails", async () => {
  mocks.directory.mockResolvedValue([{ id: "user-a" }]);
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn(async () => ({ data: null, error: new Error("Role lookup unavailable") })) };
  mocks.client.mockReturnValue({ from: () => query });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ users: [{ id: "user-a" }], roles: [] });
});

it("does not start directory or role reads without permission", async () => {
  const { NextResponse } = await import("next/server");
  mocks.permission.mockResolvedValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
  const response = await GET();
  expect(response.status).toBe(403);
  expect(mocks.directory).not.toHaveBeenCalled();
  expect(mocks.client).not.toHaveBeenCalled();
});
