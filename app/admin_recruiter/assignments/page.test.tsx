// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AssignmentsPage from "./page";
import AssignmentsPageClient from "./AssignmentsPageClient";
import { ResourceNotFound } from "@/app/admin_recruiter/components/ResourceNotFound";
import { createAssignmentSchema } from "@/lib/assignments/validation";

const mocks = vi.hoisted(() => ({
  authState: { role: "admin", godAdmin: false },
  fetch: vi.fn(),
  searchParams: new URLSearchParams(),
}));

vi.mock("@/lib/auth/cached-staff-auth", () => ({
  getCachedStaffApiSession: async () => mocks.authState,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.searchParams,
}));

vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({
  useModulePermission: () => ({
    canView: true,
    canEdit: true,
    canDelete: true,
    edition: "staffing",
  }),
}));

const SAMPLE_PAYLOAD = {
  edition: "staffing",
  today: "2026-12-22",
  assignments: [
    {
      id: "asg-1",
      shiftId: "shift-1",
      workerId: "w-1",
      employmentWorkerId: "ew-1",
      workerName: "Brian Wong",
      workerEmail: "brian@example.com",
      workerJobRole: "LPN",
      clientId: "cl-1",
      clientName: "Oakridge Regional Health",
      facilityId: "loc-1",
      facilityName: "Garner Care Center",
      facilityCity: "Garner, NC",
      departmentId: "dept-1",
      departmentName: "Long-Term Care",
      position: "LPN",
      startDate: "2026-03-07",
      endDate: "2027-08-26",
      shiftPattern: "Days, 7a–7p, 3 per week",
      source: "Redeployment",
      payRate: 38,
      billRate: 62,
      notes: null,
      rawStatus: "confirmed",
      displayStatus: "Active",
      daysUntilEnd: 247,
      daysUntilStart: -290,
      assignedAt: "2026-03-07T00:00:00Z",
    },
    {
      id: "asg-2",
      shiftId: "shift-2",
      workerId: "w-2",
      employmentWorkerId: "ew-2",
      workerName: "Tasha Monroe",
      workerEmail: "tasha@example.com",
      workerJobRole: "CNA",
      clientId: "cl-1",
      clientName: "Oakridge Regional Health",
      facilityId: "loc-1",
      facilityName: "Garner Care Center",
      facilityCity: "Garner, NC",
      departmentId: "dept-1",
      departmentName: "Long-Term Care",
      position: "CNA",
      startDate: "2026-08-04",
      endDate: "2027-01-05",
      shiftPattern: "Evenings, 3p–11p, 4 per week",
      source: "Placement",
      payRate: 24,
      billRate: 40,
      notes: null,
      rawStatus: "confirmed",
      displayStatus: "Ending soon",
      daysUntilEnd: 14,
      daysUntilStart: -140,
      assignedAt: "2026-08-04T00:00:00Z",
    },
  ],
  counts: {
    all: 2,
    active: 1,
    startingSoon: 0,
    endingSoon: 1,
    ended: 0,
    becomingAvailable: 1,
  },
  becomingAvailable: [
    {
      workerId: "w-2",
      employmentWorkerId: "ew-2",
      workerName: "Tasha Monroe",
      position: "CNA",
      assignmentId: "asg-2",
      clientId: "cl-1",
      clientName: "Oakridge Regional Health",
      facilityId: "loc-1",
      facilityName: "Garner Care Center",
      departmentId: "dept-1",
      departmentName: "Long-Term Care",
      endDate: "2027-01-05",
      daysRemaining: 14,
    },
  ],
  metadata: {
    clients: [{ id: "cl-1", name: "Oakridge Regional Health", locationCount: 1 }],
    locations: [
      {
        id: "loc-1",
        name: "Garner Care Center",
        clientId: "cl-1",
        clientName: "Oakridge Regional Health",
        address: "100 Main St, Garner, NC",
        status: "active",
        departments: [
          { departmentId: "dept-1", name: "Long-Term Care", positions: ["LPN", "CNA"] },
        ],
      },
    ],
    departments: [{ id: "dept-1", name: "Long-Term Care" }],
    positions: ["CNA", "LPN"],
    workers: [
      {
        workerId: "w-3",
        employmentWorkerId: "ew-3",
        name: "Keisha Brooks",
        email: "keisha@example.com",
        primaryPosition: "RN",
        availableFrom: null,
        hasOngoingAssignment: false,
        activeAssignmentFacilityName: null,
        activeAssignmentEndDate: null,
        activeAssignmentId: null,
        missingCredentialsCount: 0,
        missingCredentialNames: [],
      },
      {
        workerId: "w-4",
        employmentWorkerId: "ew-4",
        name: "Devon Brooks",
        email: "devon@example.com",
        primaryPosition: "RN",
        availableFrom: null,
        hasOngoingAssignment: false,
        activeAssignmentFacilityName: null,
        activeAssignmentEndDate: null,
        activeAssignmentId: null,
        missingCredentialsCount: 0,
        missingCredentialNames: [],
      },
    ],
  },
};

describe("Assignments page & client", () => {
  beforeEach(() => {
    mocks.authState = { role: "admin", godAdmin: false };
    mocks.searchParams = new URLSearchParams();
    mocks.fetch.mockReset();
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => SAMPLE_PAYLOAD,
    });
    vi.stubGlobal("fetch", mocks.fetch);
  });

  it("blocks client_portal and facility_manager from admin Assignments page", async () => {
    mocks.authState = { role: "client_portal", godAdmin: false };
    const el = await AssignmentsPage();
    expect(el.type).toBe(ResourceNotFound);

    mocks.authState = { role: "admin", godAdmin: false };
    const adminEl = await AssignmentsPage();
    expect(adminEl.type).not.toBe(ResourceNotFound);
  });

  it("renders grouped assignments, status filters, and opens dropdown-based New Assignment modal", async () => {
    render(<AssignmentsPageClient />);

    await waitFor(() => {
      expect(screen.getByText("Brian Wong")).toBeInTheDocument();
      expect(screen.getByText("Tasha Monroe")).toBeInTheDocument();
    });

    // Filter by Ending soon
    fireEvent.click(screen.getByRole("button", { name: /Ending soon/i }));
    expect(screen.queryByText("Brian Wong")).not.toBeInTheDocument();
    expect(screen.getByText("Tasha Monroe")).toBeInTheDocument();

    // Reset to All
    fireEvent.click(screen.getByRole("button", { name: /^All/i }));
    expect(screen.getByText("Brian Wong")).toBeInTheDocument();

    // Open New Assignment Modal
    fireEvent.click(screen.getByRole("button", { name: /New assignment/i }));
    const dialog = screen.getByRole("dialog", { name: /New Assignment/i });
    expect(dialog).toBeInTheDocument();
    const modal = within(dialog);
    expect(modal.getByLabelText(/Worker/i)).toBeInTheDocument();
    expect(modal.getByLabelText(/^Client/i)).toBeInTheDocument();
    expect(modal.getByLabelText(/^Location/i)).toBeInTheDocument();
    expect(modal.getByLabelText(/^Department/i)).toBeInTheDocument();
    expect(modal.getByLabelText(/^Notes/i)).toBeInTheDocument();
    expect(modal.queryByLabelText(/^Position/i)).not.toBeInTheDocument();
    expect(modal.queryByLabelText(/Shift pattern/i)).not.toBeInTheDocument();
    expect(modal.queryByLabelText(/^Source/i)).not.toBeInTheDocument();
    expect(modal.queryByLabelText(/Pay rate/i)).not.toBeInTheDocument();
    expect(modal.queryByLabelText(/Bill rate/i)).not.toBeInTheDocument();
  });

  it("supports multi-selecting workers in New Assignment modal and submitting workerIds", async () => {
    render(<AssignmentsPageClient />);
    await waitFor(() => expect(screen.getByText("Brian Wong")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /New assignment/i }));
    const dialog = screen.getByRole("dialog", { name: /New Assignment/i });
    const modal = within(dialog);

    // Open multi-select Worker dropdown
    fireEvent.click(modal.getByRole("button", { name: /Worker/i }));
    fireEvent.click(modal.getByRole("option", { name: /Keisha Brooks/i }));
    fireEvent.click(modal.getByRole("option", { name: /Devon Brooks/i }));
    fireEvent.click(modal.getByRole("button", { name: /^Done$/i }));

    expect(modal.getByText(/2 selected/i)).toBeInTheDocument();
    expect(modal.getByRole("button", { name: /Create 2 Assignments/i })).toBeInTheDocument();

    // Select Location (auto-selects client) and submit
    fireEvent.click(modal.getByRole("button", { name: /Location/i }));
    fireEvent.click(modal.getByRole("option", { name: /Garner Care Center/i }));

    fireEvent.click(modal.getByRole("button", { name: /Create 2 Assignments/i }));

    await waitFor(() => {
      const postCall = mocks.fetch.mock.calls.find(
        ([url, init]) => url === "/api/admin/assignments" && (init as RequestInit | undefined)?.method === "POST"
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(String((postCall![1] as RequestInit).body));
      expect(body.workerIds).toEqual(["w-3", "w-4"]);
      expect(body.facilityId).toBe("loc-1");
    });
  });

  it("validates createAssignmentSchema without requiring position and supports single/multi workers", () => {
    const base = {
      facilityId: "11111111-1111-4111-8111-111111111111",
      startDate: "2026-12-23",
    };

    expect(
      createAssignmentSchema.safeParse({
        ...base,
        workerIds: [
          "22222222-2222-4222-8222-222222222222",
          "33333333-3333-4333-8333-333333333333",
        ],
      }).success
    ).toBe(true);

    expect(
      createAssignmentSchema.safeParse({
        ...base,
        workerId: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(true);

    expect(createAssignmentSchema.safeParse(base).success).toBe(false);
  });
});
