// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmployeeScheduleEmployee, EmployeeScheduleShift, PositionRequiredCredential } from "@/lib/scheduling/employee-schedule";
import ScheduleCellDrawer from "./ScheduleCellDrawer";

const SHIFT: EmployeeScheduleShift = {
  id: "shift-1",
  workerId: "",
  workerName: "",
  facilityId: "fac-1",
  facility: "Raleigh Care",
  departmentId: null,
  department: null,
  workDate: "2026-12-30",
  startTime: "07:00",
  endTime: "15:00",
  title: "RN",
  ratePerHour: 45,
  billRatePerHour: null,
  notes: null,
  status: "open",
  confirmationRequestedAt: null,
  confirmedAt: null,
  calloutBy: null,
  calloutAt: null,
  calloutReason: null,
  tags: [],
  unpaidBreakMinutes: 0,
  repeatRule: null,
  repeatDays: [],
  repeatWeeks: 1,
  isPublished: true,
  isDirty: false,
  groupId: null,
  seriesId: null,
  timezone: "America/New_York",
  version: 1,
};

const EMPLOYEE: EmployeeScheduleEmployee = {
  id: "emp-1",
  name: "Jordan Nurse",
  jobRole: "RN",
  jobId: null,
  credentials: {
    approvedNames: [],
    pendingNames: [],
    expiredNames: [],
  },
};

const REQUIRED_CRED: PositionRequiredCredential = {
  id: "req-1",
  facilityId: "fac-1",
  positionTitle: "RN",
  credentialName: "BLS",
  isMandatory: true,
};

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: false,
    status: 503,
    json: async () => ({}),
  } as Response);
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe("ScheduleCellDrawer credential override gating", () => {
  const baseTarget = {
    position: "RN",
    facility: "Raleigh Care",
    department: null,
    facilityId: "fac-1",
    departmentId: null,
    dateKey: "2026-12-30",
    shifts: [SHIFT],
    initialShiftId: SHIFT.id,
    initialFindOpen: true,
  };

  it("shows clickable Override button for Admin when credentials are missing", async () => {
    const onAssignWorker = vi.fn(async () => {});
    render(
      <ScheduleCellDrawer
        target={baseTarget}
        employees={[EMPLOYEE]}
        allShifts={[SHIFT]}
        offRecords={[]}
        siteLabel="Location"
        isSmb
        canOverrideCredentials
        requiredCredentials={[REQUIRED_CRED]}
        onClose={vi.fn()}
        onAddShift={vi.fn()}
        onEditShift={vi.fn()}
        onAssignWorker={onAssignWorker}
        onDeleteShift={vi.fn(async () => {})}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Show all (1)" }));

    const btn = screen.getByRole("button", { name: "Override" });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onAssignWorker).toHaveBeenCalledWith(
      SHIFT,
      "emp-1",
      expect.objectContaining({ credentialOverride: true }),
    );
  });

  it("disables override with Admin override label for Manager/non-Admin roles", async () => {
    const onAssignWorker = vi.fn(async () => {});
    render(
      <ScheduleCellDrawer
        target={baseTarget}
        employees={[EMPLOYEE]}
        allShifts={[SHIFT]}
        offRecords={[]}
        siteLabel="Location"
        isSmb
        canOverrideCredentials={false}
        requiredCredentials={[REQUIRED_CRED]}
        onClose={vi.fn()}
        onAddShift={vi.fn()}
        onEditShift={vi.fn()}
        onAssignWorker={onAssignWorker}
        onDeleteShift={vi.fn(async () => {})}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Show all (1)" }));

    expect(screen.queryByRole("button", { name: "Override" })).not.toBeInTheDocument();
    const lockedBtn = screen.getByRole("button", { name: "Admin override" });
    expect(lockedBtn).toBeDisabled();
    expect(onAssignWorker).not.toHaveBeenCalled();
  });
});
