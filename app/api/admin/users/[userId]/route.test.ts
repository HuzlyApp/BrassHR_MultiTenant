import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const requireStaffApiSession = vi.fn();
const requireUserManagement = vi.fn();
const resolveStaffTenantId = vi.fn();
const updateStaffMembership = vi.fn();
const removeStaffMembership = vi.fn();
const createServiceRoleClient = vi.fn();

vi.mock("@/lib/auth/api-session", () => ({
  requireStaffApiSession: (...args: unknown[]) => requireStaffApiSession(...args),
}));

vi.mock("@/lib/auth/user-management", () => ({
  requireUserManagement: (...args: unknown[]) => requireUserManagement(...args),
}));

vi.mock("@/lib/jobs/tenant", () => ({
  resolveStaffTenantId: (...args: unknown[]) => resolveStaffTenantId(...args),
}));

const updateStaffDisplayName = vi.fn();

vi.mock("@/lib/admin/staff-directory", () => ({
  updateStaffMembership: (...args: unknown[]) => updateStaffMembership(...args),
  updateStaffDisplayName: (...args: unknown[]) => updateStaffDisplayName(...args),
  removeStaffMembership: (...args: unknown[]) => removeStaffMembership(...args),
  staffDirectoryErrorResponse: (error: unknown) => ({
    error: error instanceof Error ? error.message : "error",
    code: "INTERNAL",
    status: 500,
  }),
}));

vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: (...args: unknown[]) => createServiceRoleClient(...args),
}));

const adminAuth = {
  userId: "admin-1",
  email: "owner@example.com",
  role: "admin",
  godAdmin: false,
  authUser: { id: "admin-1" },
};

describe("/api/admin/users/[userId]", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    createServiceRoleClient.mockReturnValue({});
    resolveStaffTenantId.mockResolvedValue("tenant-1");
    requireStaffApiSession.mockResolvedValue(adminAuth);
    requireUserManagement.mockReturnValue(null);
  });

  it("suspends a member in the caller tenant only", async () => {
    updateStaffMembership.mockResolvedValue({ id: "member:user-2", status: "suspended" });
    const { PATCH } = await import("@/app/api/admin/users/[userId]/route");
    const response = await PATCH(
      new Request("http://localhost/api/admin/users/user-2", {
        method: "PATCH",
        body: JSON.stringify({ action: "suspend" }),
      }) as never,
      { params: Promise.resolve({ userId: "user-2" }) }
    );
    expect(response.status).toBe(200);
    expect(updateStaffMembership).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tenantId: "tenant-1", userId: "user-2", action: "suspend" })
    );
  });

  it("forwards client facility access when changing a user to the client role", async () => {
    updateStaffMembership.mockResolvedValue({ id: "member:user-2", role: "client_portal" });
    const facilityAccess = {
      clientId: "11111111-1111-4111-8111-111111111111",
      facilities: [{ facilityId: "22222222-2222-4222-8222-222222222222", canManageAssignments: false }],
    };
    const { PATCH } = await import("@/app/api/admin/users/[userId]/route");
    const response = await PATCH(
      new Request("http://localhost/api/admin/users/user-2", {
        method: "PATCH",
        body: JSON.stringify({ action: "change_role", role: "client_portal", facilityAccess }),
      }) as never,
      { params: Promise.resolve({ userId: "user-2" }) }
    );
    expect(response.status).toBe(200);
    expect(updateStaffMembership).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-2",
        action: "change_role",
        role: "client_portal",
        facilityAccess,
      })
    );
  });

  it("updates first and last name only", async () => {
    updateStaffDisplayName.mockResolvedValue({
      id: "member:user-2",
      firstName: "Pat",
      lastName: "Updated",
    });
    const { PATCH } = await import("@/app/api/admin/users/[userId]/route");
    const response = await PATCH(
      new Request("http://localhost/api/admin/users/user-2", {
        method: "PATCH",
        body: JSON.stringify({
          action: "update_name",
          firstName: "Pat",
          lastName: "Updated",
          email: "should-be-ignored@example.com",
        }),
      }) as never,
      { params: Promise.resolve({ userId: "user-2" }) }
    );
    expect(response.status).toBe(200);
    expect(updateStaffDisplayName).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-2",
        firstName: "Pat",
        lastName: "Updated",
      })
    );
    expect(updateStaffMembership).not.toHaveBeenCalled();
  });

  it("rejects recruiter callers", async () => {
    requireStaffApiSession.mockResolvedValue({ ...adminAuth, role: "recruiter" });
    requireUserManagement.mockReturnValue(NextResponse.json({ error: "Forbidden" }, { status: 403 }));
    const { PATCH } = await import("@/app/api/admin/users/[userId]/route");
    const response = await PATCH(
      new Request("http://localhost/api/admin/users/user-2", {
        method: "PATCH",
        body: JSON.stringify({ action: "suspend" }),
      }) as never,
      { params: Promise.resolve({ userId: "user-2" }) }
    );
    expect(response.status).toBe(403);
    expect(updateStaffMembership).not.toHaveBeenCalled();
  });

  it("removes membership without deleting the auth identity", async () => {
    removeStaffMembership.mockResolvedValue(undefined);
    const { DELETE } = await import("@/app/api/admin/users/[userId]/route");
    const response = await DELETE(
      new Request("http://localhost/api/admin/users/user-2", { method: "DELETE" }) as never,
      { params: Promise.resolve({ userId: "user-2" }) }
    );
    expect(response.status).toBe(200);
    expect(removeStaffMembership).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tenantId: "tenant-1", userId: "user-2" })
    );
  });
});
