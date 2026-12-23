// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { easternWallClockToDate } from "@/lib/datetime/eastern";
import { buildCoverageGroups } from "@/lib/scheduling/schedule-coverage";
import ScheduleCoverageGrid from "./ScheduleCoverageGrid";

function renderGrid(overrides?: {
  onAddShift?: ReturnType<typeof vi.fn>;
  onPasteCell?: ReturnType<typeof vi.fn>;
  hasClipboard?: boolean;
}) {
  const onAddShift = overrides?.onAddShift ?? vi.fn();
  const onPasteCell = overrides?.onPasteCell ?? vi.fn();
  const groups = buildCoverageGroups({
    shifts: [],
    facilities: [{ id: "fac-1", name: "Main", clientId: null }],
    clients: [],
    groupByClient: false,
    facilityDepartments: [
      {
        facilityId: "fac-1",
        id: "fd-1",
        departmentId: "dept-1",
        departmentName: "Nursing",
        positions: ["NEW TST"],
      },
    ],
  });

  render(
    <ScheduleCoverageGrid
      days={[easternWallClockToDate(2026, 12, 24)]}
      groups={groups}
      employees={[]}
      gapsOnly={false}
      siteLabel="Location"
      isSmb
      hasClipboard={overrides?.hasClipboard ?? true}
      onPasteCell={onPasteCell}
      onOpenCell={vi.fn()}
      onAddShift={onAddShift}
    />
  );

  return { onAddShift, onPasteCell };
}

describe("coverage grid context menu", () => {
  it("adds a shift from the right-click menu", async () => {
    const user = userEvent.setup();
    const { onAddShift } = renderGrid();
    fireEvent.contextMenu(screen.getByRole("button", { name: /Add NEW TST shift/i }));
    await user.click(screen.getByRole("menuitem", { name: /Add shift here/i }));
    expect(onAddShift).toHaveBeenCalledWith({
      date: "2026-12-24",
      facilityId: "fac-1",
      departmentId: "dept-1",
      title: "NEW TST",
    });
  });

  it("pastes copied shifts from the right-click menu", async () => {
    const user = userEvent.setup();
    const { onPasteCell } = renderGrid({ hasClipboard: true });
    fireEvent.contextMenu(screen.getByRole("button", { name: /Add NEW TST shift/i }));
    await user.click(screen.getByRole("menuitem", { name: /Paste copied shifts here/i }));
    expect(onPasteCell).toHaveBeenCalledWith("2026-12-24");
  });

  it("keeps the menu open through mousedown so the selected action can run", () => {
    const { onAddShift } = renderGrid();
    fireEvent.contextMenu(screen.getByRole("button", { name: /Add NEW TST shift/i }));
    const item = screen.getByRole("menuitem", { name: /Add shift here/i });
    fireEvent.mouseDown(item);
    expect(screen.getByRole("menu", { name: "Cell actions" })).toBeInTheDocument();
    fireEvent.click(item);
    expect(onAddShift).toHaveBeenCalled();
  });
});

function renderCalmGrid(options?: { isSmb?: boolean; compact?: boolean }) {
  const isSmb = options?.isSmb ?? true;
  const groups = buildCoverageGroups({
    shifts: [
      {
        id: "rn-1",
        workerId: "w1",
        workDate: "2026-12-24",
        startTime: "06:00",
        endTime: "14:00",
        title: "Registered Nurse",
        facilityId: "fac-1",
        facility: "Main",
        departmentId: "dept-1",
        department: "Nursing",
        ratePerHour: null,
        notes: null,
        status: "unconfirmed",
        isDirty: true,
        isPublished: false,
      },
      {
        id: "rn-2",
        workerId: "",
        workDate: "2026-12-24",
        startTime: "14:00",
        endTime: "22:00",
        title: "Registered Nurse",
        facilityId: "fac-1",
        facility: "Main",
        departmentId: "dept-1",
        department: "Nursing",
        ratePerHour: null,
        notes: null,
        status: "open",
        openShift: {
          id: "os-2",
          shiftId: "rn-2",
          groupId: null,
          pickupRule: "approval",
          incentiveAmount: 5,
          incentiveLabel: "+$5/h",
          claimDeadline: null,
          state: "notified",
          notifiedWorkerIds: ["w2"],
          notifiedAt: null,
          postedAt: null,
          closedAt: null,
          notes: null,
        },
      },
      {
        id: "rn-3",
        workerId: "w2",
        workDate: "2026-12-24",
        startTime: "22:00",
        endTime: "06:00",
        title: "Registered Nurse",
        facilityId: "fac-1",
        facility: "Main",
        departmentId: "dept-1",
        department: "Nursing",
        ratePerHour: null,
        notes: null,
        status: "confirmed",
      },
      {
        id: "rn-4",
        workerId: "",
        workDate: "2026-12-24",
        startTime: "08:00",
        endTime: "16:00",
        title: "Registered Nurse",
        facilityId: "fac-1",
        facility: "Main",
        departmentId: "dept-1",
        department: "Nursing",
        ratePerHour: null,
        notes: null,
        status: "callout",
      },
    ],
    facilities: [{ id: "fac-1", name: "Main", clientId: isSmb ? null : "client-1" }],
    clients: isSmb ? [] : [{ id: "client-1", name: "Oakridge" }],
    groupByClient: !isSmb,
    facilityDepartments: [
      {
        facilityId: "fac-1",
        id: "fd-1",
        departmentId: "dept-1",
        departmentName: "Nursing",
        positions: ["Registered Nurse"],
      },
    ],
  });

  render(
    <ScheduleCoverageGrid
      days={[easternWallClockToDate(2026, 12, 24)]}
      groups={groups}
      employees={[
        { id: "w1", name: "Maria Lopez", jobRole: "Registered Nurse" },
        { id: "w2", name: "James Cole", jobRole: "Registered Nurse" },
      ]}
      gapsOnly={false}
      siteLabel="Location"
      isSmb={isSmb}
      forceCompact={options?.compact}
      highlightUnconfirmed
      onOpenCell={vi.fn()}
      onAddShift={vi.fn()}
      onToggleSelect={vi.fn()}
    />,
  );
}

describe("calm week cells", () => {
  it("shows calm SMB week cell content from live shift flags", () => {
    renderCalmGrid({ isSmb: true });
    const cell = screen.getByRole("button", { name: /Registered Nurse, .*2 of 4 filled, 2 open/ });
    expect(cell).toHaveTextContent("2/4");
    expect(cell).toHaveTextContent("Maria");
    expect(cell).toHaveTextContent("1 open · 2p–10p");
    expect(screen.getByLabelText("Unpublished change")).toBeInTheDocument();
    expect(screen.getByLabelText(/open · .*notified/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Call-out")).toBeInTheDocument();
    expect(screen.getByTitle("Unconfirmed")).toBeInTheDocument();
    expect(screen.queryByLabelText(/24-hour coverage/i)).not.toBeInTheDocument();
    expect(screen.queryByText("+$5/h")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+1 more" })).toBeInTheDocument();
  });

  it("uses the same calm cell for Staffing week view", () => {
    renderCalmGrid({ isSmb: false });
    const cell = screen.getByRole("button", { name: /Registered Nurse, .*2 of 4 filled, 2 open/ });
    expect(cell).toHaveTextContent("Maria");
    expect(screen.getByLabelText("Unpublished change")).toBeInTheDocument();
    expect(screen.getByLabelText(/open · .*notified/i)).toBeInTheDocument();
  });

  it("shows Staffing Client billed, labor cost, and margin when costs are on", () => {
    const groups = buildCoverageGroups({
      shifts: [
        {
          id: "rn-1",
          workerId: "w1",
          workDate: "2026-12-24",
          startTime: "06:00",
          endTime: "14:00",
          title: "Registered Nurse",
          facilityId: "fac-1",
          facility: "Main",
          departmentId: null,
          department: null,
          ratePerHour: 40,
          billRatePerHour: 60,
          notes: null,
          status: "confirmed",
        },
      ],
      facilities: [{ id: "fac-1", name: "Main", clientId: "client-1" }],
      clients: [{ id: "client-1", name: "Oakridge" }],
      groupByClient: true,
      groupByDepartment: false,
    });
    render(
      <ScheduleCoverageGrid
        days={[easternWallClockToDate(2026, 12, 24)]}
        groups={groups}
        employees={[{ id: "w1", name: "Maria Lopez", jobRole: "Registered Nurse" }]}
        gapsOnly={false}
        siteLabel="Location"
        isSmb={false}
        showCosts
        canViewBilling
        budgets={[{ facilityId: "fac-1", facilityName: "Main", timezone: "America/New_York", weeklyBudgetAmount: 800, weekAmount: 800 }]}
        onOpenCell={vi.fn()}
        onAddShift={vi.fn()}
      />,
    );
    const clientBand = screen.getByRole("button", { name: /Oakridge/ });
    expect(clientBand).toHaveTextContent("Client · 1 location");
    expect(clientBand).toHaveTextContent("Billed $480");
    expect(clientBand).toHaveTextContent("Labor cost $320");
    expect(clientBand).toHaveTextContent("33% margin");
    expect(screen.getByRole("button", { name: /Main/ })).toHaveTextContent("$320 / $800");
  });

  it("omits billed and margin from the Staffing Client band when billing is hidden", () => {
    const groups = buildCoverageGroups({
      shifts: [
        {
          id: "rn-1",
          workerId: "w1",
          workDate: "2026-12-24",
          startTime: "06:00",
          endTime: "14:00",
          title: "Registered Nurse",
          facilityId: "fac-1",
          facility: "Main",
          departmentId: null,
          department: null,
          ratePerHour: 40,
          billRatePerHour: 60,
          notes: null,
          status: "confirmed",
        },
      ],
      facilities: [{ id: "fac-1", name: "Main", clientId: "client-1" }],
      clients: [{ id: "client-1", name: "Oakridge" }],
      groupByClient: true,
      groupByDepartment: false,
    });
    render(
      <ScheduleCoverageGrid
        days={[easternWallClockToDate(2026, 12, 24)]}
        groups={groups}
        employees={[{ id: "w1", name: "Maria Lopez", jobRole: "Registered Nurse" }]}
        gapsOnly={false}
        siteLabel="Location"
        isSmb={false}
        showCosts
        canViewBilling={false}
        onOpenCell={vi.fn()}
        onAddShift={vi.fn()}
      />,
    );
    const clientBand = screen.getByRole("button", { name: /Oakridge/ });
    expect(clientBand).toHaveTextContent("Labor cost $320");
    expect(clientBand).not.toHaveTextContent("Billed");
    expect(clientBand).not.toHaveTextContent("margin");
  });

  it("keeps 2-week compact cells calm with status dots", () => {
    renderCalmGrid({ isSmb: true, compact: true });
    const cell = screen.getByRole("button", { name: /Registered Nurse, .*2 of 4 filled, 2 open/ });
    expect(cell).toHaveTextContent("Maria +1");
    expect(screen.getByLabelText("Unpublished change")).toBeInTheDocument();
    expect(screen.getByLabelText(/open · .*notified/i)).toBeInTheDocument();
    expect(screen.queryByText("Maria 6a–2p")).not.toBeInTheDocument();
  });
});
