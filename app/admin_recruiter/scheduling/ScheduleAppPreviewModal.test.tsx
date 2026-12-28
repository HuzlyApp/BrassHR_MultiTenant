// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ScheduleAppPreviewModal } from "./ScheduleAppPreviewModal";
import type { EmployeeScheduleEmployee, EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";

const employees: EmployeeScheduleEmployee[] = [
  {
    id: "w1",
    name: "Ryan Miller",
    jobRole: "RN",
    jobId: null,
    reliabilityScore: 96,
    credentials: { approvedNames: ["BLS"], pendingNames: [], expiredNames: [] },
  },
  {
    id: "w2",
    name: "Keisha Brooks",
    jobRole: "CNA",
    jobId: null,
    reliabilityScore: 98,
  },
];

const openApprovalShift: EmployeeScheduleShift = {
  id: "s-open-1",
  workerId: "",
  workDate: "2026-12-11",
  startTime: "14:00",
  endTime: "22:00",
  title: "RN",
  facilityId: "fac-1",
  facility: "Raleigh Main Campus",
  departmentId: null,
  department: "ICU",
  ratePerHour: 48,
  notes: null,
  status: "open",
  openShift: {
    id: "os-1",
    shiftId: "s-open-1",
    groupId: "grp-1",
    pickupRule: "approval",
    incentiveAmount: 2,
    incentiveLabel: "+$2 incentive",
    claimDeadline: null,
    state: "notified",
    notifiedWorkerIds: ["w1"],
    notifiedAt: null,
    postedAt: null,
    closedAt: null,
    notes: null,
  },
};

const openAutoConfirmShift: EmployeeScheduleShift = {
  id: "s-open-2",
  workerId: "",
  workDate: "2026-12-12",
  startTime: "07:00",
  endTime: "15:00",
  title: "RN",
  facilityId: "fac-1",
  facility: "Raleigh Main Campus",
  departmentId: null,
  department: "ICU",
  ratePerHour: 48,
  notes: null,
  status: "open",
  openShift: {
    id: "os-2",
    shiftId: "s-open-2",
    groupId: "grp-2",
    pickupRule: "auto_confirm",
    incentiveAmount: null,
    incentiveLabel: null,
    claimDeadline: null,
    state: "posted",
    notifiedWorkerIds: [],
    notifiedAt: null,
    postedAt: null,
    closedAt: null,
    notes: null,
  },
};

const assignedShift: EmployeeScheduleShift = {
  id: "s-assigned-1",
  workerId: "w1",
  workDate: "2026-12-10",
  startTime: "07:00",
  endTime: "15:00",
  title: "RN",
  facilityId: "fac-1",
  facility: "Raleigh Main Campus",
  departmentId: null,
  department: "Med-Surg",
  ratePerHour: 48,
  notes: null,
  status: "confirmed",
};

describe("ScheduleAppPreviewModal", () => {
  it("renders the mobile preview frame, push notification, and simulates claiming shifts locally", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onClose = vi.fn();
    const onWorkerChange = vi.fn();

    render(
      <ScheduleAppPreviewModal
        isSmb={false}
        employees={employees}
        shifts={[openApprovalShift, openAutoConfirmShift, assignedShift]}
        facilities={[{ id: "fac-1", name: "Raleigh Main Campus", clientId: "cli-1" }]}
        clients={[{ id: "cli-1", name: "Oakridge Regional Health" }]}
        highlightShiftId="s-open-1"
        workerId="w1"
        onWorkerChange={onWorkerChange}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Worker app preview" })).toBeInTheDocument();
    expect(screen.getByText(/New open RN shift/)).toBeInTheDocument();
    expect(screen.getByText("$50/h")).toBeInTheDocument();
    expect(screen.getByText("+$2 incentive")).toBeInTheDocument();
    expect(screen.getAllByText(/Oakridge Regional Health/)).toHaveLength(2);

    const claimButtons = screen.getAllByRole("button", { name: "Claim shift" });
    expect(claimButtons).toHaveLength(2);

    // First shift requires manager approval
    fireEvent.click(claimButtons[0]);
    expect(screen.getByText(/Claim sent · waiting for approval/)).toBeInTheDocument();

    // Second shift is instant confirm
    fireEvent.click(claimButtons[1]);
    expect(screen.getByText(/Confirmed · it’s on your schedule|Confirmed · it's on your schedule/)).toBeInTheDocument();

    // No network calls made in simulated preview
    expect(fetchSpy).not.toHaveBeenCalled();

    // Reset clears simulated claims
    fireEvent.click(screen.getByRole("button", { name: /Reset/ }));
    expect(screen.getAllByRole("button", { name: "Claim shift" })).toHaveLength(2);

    // Switch across bottom tabs
    fireEvent.click(screen.getByRole("button", { name: /My shifts/ }));
    expect(screen.getByRole("heading", { name: "My shifts" })).toBeInTheDocument();
    expect(screen.getByText(/Dec 10/)).toBeInTheDocument();
    expect(screen.getByText("Confirmed")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Availability" }));
    expect(screen.getByText("Weekly availability")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    expect(screen.getByText("96% reliability")).toBeInTheDocument();
    expect(screen.getByText("✓ BLS")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });

  it("uses Employee app wording in SMB mode", () => {
    render(
      <ScheduleAppPreviewModal
        isSmb
        employees={employees}
        shifts={[]}
        workerId="w2"
        onWorkerChange={() => undefined}
        onClose={() => undefined}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Employee app preview" })).toBeInTheDocument();
    expect(screen.getByText("Employee app")).toBeInTheDocument();
    expect(screen.getByText("No open shifts right now")).toBeInTheDocument();
  });
});
