// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminConsolePanel from "@/app/admin_recruiter/settings/AdminConsolePanel";
import type { StaffDirectoryRow } from "@/lib/admin/staff-directory-types";

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

const pendingRecruiter: StaffDirectoryRow = {
  id: "invitation:inv-recruiter",
  kind: "invitation",
  userId: null,
  invitationId: "inv-recruiter",
  firstName: "Ada",
  lastName: "Lovelace",
  name: "Ada Lovelace",
  email: "ada@example.com",
  role: "recruiter",
  roleLabel: "Recruiter",
  status: "pending",
  statusLabel: "Invitation Pending",
  invitationDate: "2026-08-28T00:00:00.000Z",
  lastLogin: null,
  createdByUserId: "admin-1",
  createdByName: "Owner",
  canResend: true,
  canEditName: true,
  canChangeRole: false,
  canSuspend: false,
  canReactivate: false,
  canRemove: true,
};

const pendingAdmin: StaffDirectoryRow = {
  ...pendingRecruiter,
  id: "invitation:inv-admin",
  invitationId: "inv-admin",
  firstName: "Grace",
  lastName: "Hopper",
  name: "Grace Hopper",
  email: "grace@example.com",
  role: "admin",
  roleLabel: "Admin",
};

const activeMember: StaffDirectoryRow = {
  id: "member:user-1",
  kind: "member",
  userId: "user-1",
  invitationId: null,
  firstName: "Pat",
  lastName: "Lee",
  name: "Pat Lee",
  email: "pat@example.com",
  role: "recruiter",
  roleLabel: "Recruiter",
  status: "active",
  statusLabel: "Active",
  invitationDate: "2026-08-01T00:00:00.000Z",
  lastLogin: "2026-08-20T00:00:00.000Z",
  createdByUserId: "admin-1",
  createdByName: "Owner",
  canResend: false,
  canEditName: true,
  canChangeRole: true,
  canSuspend: true,
  canReactivate: false,
  canRemove: true,
};

describe("AdminConsolePanel resend invitation", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.endsWith("/api/admin/users") && method === "GET") {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [pendingRecruiter, pendingAdmin, activeMember],
              roles: [
                { key: "admin", label: "Admin", isAdmin: true },
                { key: "recruiter", label: "Recruiter", isAdmin: false },
              ],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        };
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("BUG-576 measures tall action menus and keeps every action reachable inside a small viewport", async () => {
    vi.stubGlobal("innerHeight", 400); vi.stubGlobal("innerWidth", 320);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({top: 300, bottom: 324, left: 280, right: 304, width: 24, height: 24, x: 280, y: 300, toJSON() { return {}; }});
    render(<AdminConsolePanel />);
    fireEvent.click(await screen.findByRole("button", {name: "Actions for Grace Hopper"}));
    const menu = await screen.findByRole("menu");
    await waitFor(() => expect(menu.style.top).toBe("8px"));
    expect(menu.style.maxHeight).toBe("384px"); expect(menu.style.overflowY).toBe("auto");
    expect(Number.parseFloat(menu.style.left) + Number.parseFloat(menu.style.width)).toBeLessThanOrEqual(312);
    expect(screen.getByRole("menuitem", {name: "Remove", exact: true})).toBeInTheDocument();
  });

  it.each([["facility_manager", "Facility Manager"], ["client_portal", "Client"]])("requires and submits explicit facility grants when inviting %s", async (roleKey, label) => {
    const clientId = "11111111-1111-4111-8111-111111111111";
    const facilityId = "22222222-2222-4222-8222-222222222222";
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).endsWith("facility-options")) return { ok: true, json: async () => ({ clients: [{ id: clientId, name: "Clinic Client" }], availableFacilities: [{ id: facilityId, name: "Clinic Facility", clientId }], clientId: null, facilities: [] }) } as Response;
      if (init?.method === "POST") return { ok: true, json: async () => ({ user: { status: "pending" } }) } as Response;
      return { ok: true, json: async () => ({ users: [], roles: [{ key: "recruiter", label: "Recruiter", isAdmin: false }, { key: "facility_manager", label: "Facility Manager", isAdmin: false }, { key: "client_portal", label: "Client", isAdmin: false }] }) } as Response;
    });
    render(<AdminConsolePanel />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Invite User" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Invite User" }));
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Facility" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Manager" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "facility.manager@clinic.org" } });
    fireEvent.click(screen.getByRole("button", { name: "Role", exact: true }));
    fireEvent.click(screen.getByRole("option", { name: label, exact: true }));
    const client = await screen.findByRole("combobox", { name: roleKey === "client_portal" ? "Client organization" : "Facility Manager client" });
    expect(client).toBeVisible();
    expect(screen.getByText("Client and facility access")).toBeVisible();
    const send = screen.getByRole("button", { name: "Send invitation" });
    expect(send).toBeDisabled();
    fireEvent.submit(send.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a client before sending this invitation.");
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    fireEvent.change(client, { target: { value: clientId } });
    expect(screen.queryByText("Choose a client before sending this invitation.")).not.toBeInTheDocument();
    expect(send).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Clinic Facility", exact: true }));
    if (roleKey === "client_portal") expect(screen.queryByRole("checkbox", { name: "Allow assigning and unassigning people" })).not.toBeInTheDocument();
    else expect(screen.getByRole("checkbox", { name: "Allow assigning and unassigning people" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(post[1]?.body))).toMatchObject({ role: roleKey, facilityAccess: { clientId, facilities: [{ facilityId, canManageAssignments: false }] } });
  });

  it("splits admins and recruiters and keeps resend in the row menu", async () => {
    const user = userEvent.setup();
    render(<AdminConsolePanel />);

    await waitFor(() => {
      expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    });
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Invite User" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Actions for Grace Hopper" }));
    expect(screen.getByRole("menuitem", { name: "Resend invitation" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Recruiters" }));
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Pat Lee")).toBeInTheDocument();
    expect(screen.queryByText("Grace Hopper")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Actions for Ada Lovelace" }));
    expect(screen.getByRole("menuitem", { name: "Resend invitation" })).toBeInTheDocument();
  });

  it("labels invitation and last-login timestamps with their timezone", async () => {
    render(<AdminConsolePanel />);
    await screen.findByText("Grace Hopper");
    expect(screen.getByText("8:00 PM EDT")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Recruiters" }));
    expect(screen.getAllByText("8:00 PM EDT")).toHaveLength(3);
  });

  it("disables the action trigger when a row has no available actions", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({
      users: [{ ...pendingAdmin, canResend: false, canEditName: false, canRemove: false }],
      roles: [{ key: "admin", label: "Admin", isAdmin: true }],
    }) })));
    render(<AdminConsolePanel />);
    const action = await screen.findByRole("button", { name: "Actions for Grace Hopper" });
    expect(action).toBeDisabled();
    expect(action).toHaveAttribute("title", "No available actions for this user.");
    fireEvent.click(action);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it.each(["", "not-an-email", "a@b"])("shows inline validation for invalid invite email %s", async (email) => {
    render(<AdminConsolePanel />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Invite User" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Invite User" }));
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Ada" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Lovelace" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: email } });
    fireEvent.blur(screen.getByLabelText("Email address"));
    expect(screen.getByRole("button", { name: "Send invitation" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(email ? "Enter a valid email address." : "Email address is required.");
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("explains reserved email domains before submit and defaults to recruiter access", async () => {
    render(<AdminConsolePanel />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Invite User" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Invite User" }));
    expect(screen.getByRole("button", { name: "Role", exact: true })).toHaveTextContent("Recruiter");
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "QA" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Tester" } });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "qa@example.com" } });
    expect(screen.getByRole("status")).toHaveTextContent("reserved example domain");
    fireEvent.blur(screen.getByLabelText("Email address"));
    expect(screen.getByRole("button", { name: "Send invitation" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("real inbox you control");
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("changes a pending invitation role through the invitation route", async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.endsWith("/api/admin/users") && method === "GET") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            users: [{ ...pendingRecruiter, canChangeRole: true }],
            roles: [
              { key: "admin", label: "Admin", isAdmin: true },
              { key: "recruiter", label: "Recruiter", isAdmin: false },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    });
    render(<AdminConsolePanel />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Recruiters" })).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Recruiters" }));
    await waitFor(() => expect(screen.getByText("Ada Lovelace")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Actions for Ada Lovelace" }));
    await user.click(screen.getByRole("menuitem", { name: "Change to Admin" }));
    await user.click(screen.getByRole("button", { name: "Change role" }));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/admin/users/invitations/inv-recruiter",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ action: "change_role", role: "admin" }),
        })
      );
    });
  });

  it("posts the invitation id when resend is clicked", async () => {
    const user = userEvent.setup();
    render(<AdminConsolePanel />);

    await waitFor(() => {
      expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Recruiters" }));
    await user.click(screen.getByRole("button", { name: "Actions for Ada Lovelace" }));
    await user.click(screen.getByRole("menuitem", { name: "Resend invitation" }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/admin/users/invitations/inv-recruiter",
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  it("edits first and last name without an email field", async () => {
    const user = userEvent.setup();
    render(<AdminConsolePanel />);

    await waitFor(() => {
      expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Actions for Grace Hopper" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit name" }));

    const dialog = screen.getByRole("dialog", { name: "Edit name" });
    expect(dialog).toBeInTheDocument();
    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Gracie" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Hopper-Updated" } });
    await user.click(screen.getByRole("button", { name: "Save name" }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        "/api/admin/users/invitations/inv-admin",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            action: "update_name",
            firstName: "Gracie",
            lastName: "Hopper-Updated",
          }),
        })
      );
    });
  });

  it.each(["member", "invitation"])("blocks mixed-case duplicate %s email across roles before sending", async (kind) => {
    vi.mocked(fetch).mockResolvedValue({ok: true, status: 200, json: async () => ({
      users: [{...activeMember, kind, email: "existing@clinic.org"}],
      roles: [{key: "hr", label: "HR", isAdmin: false}, {key: "manager", label: "Manager", isAdmin: false}],
    })} as Response);
    render(<AdminConsolePanel />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Invite User" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Invite User" }));
    fireEvent.change(screen.getByLabelText("First name"), {target: {value: "QA"}});
    fireEvent.change(screen.getByLabelText("Last name"), {target: {value: "Tester"}});
    fireEvent.change(screen.getByLabelText("Email address"), {target: {value: "ExIsTiNg@clinic.org"}});
    fireEvent.blur(screen.getByLabelText("Email address"));
    fireEvent.click(screen.getByRole("button", { name: "Role", exact: true }));
    fireEvent.click(screen.getByRole("option", { name: "Manager", exact: true }));
    expect(screen.getByRole("status")).toHaveTextContent(kind === "member" ? "already belongs" : "already has an invitation");
    expect(screen.getByRole("button", {name: "Send invitation"})).toBeDisabled();
    fireEvent.submit(screen.getByRole("button", {name: "Send invitation"}).closest("form")!);
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Email address"), {target: {value: "new@clinic.org"}});
    expect(screen.getByRole("button", {name: "Send invitation"})).toBeEnabled();
  });

  it("displays range-based pagination and supports page size and page navigation", async () => {
    const manyAdmins: StaffDirectoryRow[] = Array.from({ length: 12 }, (_, index) => ({
      ...activeMember,
      id: `member:admin-${index + 1}`,
      userId: `admin-${index + 1}`,
      firstName: `Admin${index + 1}`,
      lastName: "User",
      name: `Admin${index + 1} User`,
      email: `admin${index + 1}@example.com`,
      role: "admin",
      roleLabel: "Admin",
    }));

    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        users: manyAdmins,
        roles: [{ key: "admin", label: "Admin", isAdmin: true }],
      }),
    } as Response);

    render(<AdminConsolePanel />);
    expect(await screen.findByText("Admin1 User")).toBeInTheDocument();
    expect(
      screen.getByText((_, node) => node?.tagName === "P" && node.textContent === "Showing 1–10 of 12 results")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Show/ }));
    fireEvent.click(within(await screen.findByRole("option", { name: "5" })).getByRole("button"));
    expect(
      screen.getByText((_, node) => node?.tagName === "P" && node.textContent === "Showing 1–5 of 12 results")
    ).toBeInTheDocument();
    expect(screen.queryByText("Admin6 User")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Next/i }));
    expect(
      screen.getByText((_, node) => node?.tagName === "P" && node.textContent === "Showing 6–10 of 12 results")
    ).toBeInTheDocument();
    expect(screen.getByText("Admin6 User")).toBeInTheDocument();
  });
});

it("exposes the invite form as a named dialog and closes it with Escape", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        users: [activeMember],
        roles: [{ key: "admin", label: "Admin", isAdmin: true }],
      }),
    }))
  );
  try {
    render(<AdminConsolePanel />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Invite User" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Invite User" }));
    const dialog = screen.getByRole("dialog", { name: "Invite User" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Invite User" })).not.toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
