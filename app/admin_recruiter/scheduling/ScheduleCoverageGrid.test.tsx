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
