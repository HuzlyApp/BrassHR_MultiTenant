// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { JobsGridView } from "./JobsGridView";
import type { JobListRow } from "./render-job-list-cell";

const handlers = {
  onAddCandidate: vi.fn(),
  onImportCandidates: vi.fn(),
  onDelete: vi.fn(),
  onArchive: vi.fn(),
  onUnarchive: vi.fn(),
  onCloseJob: vi.fn(),
  onReopenJob: vi.fn(),
};

function renderGrid(job: Partial<JobListRow>, isSmb: boolean) {
  render(
    <JobsGridView
      jobs={[{ id: "job-1", public_title: "Cashier", status: "open", ...job } as JobListRow]}
      loading={false}
      emptyMessage="None"
      tenantSlug="qa-smb"
      isSmb={isSmb}
      {...handlers}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "More actions for Cashier" }));
}

describe("SMB job card menu", () => {
  it("adds Close for an open job and leaves staffing without it", () => {
    const { unmount } = render(
      <JobsGridView
        jobs={[{ id: "job-1", public_title: "Cashier", status: "open" } as JobListRow]}
        loading={false}
        emptyMessage="None"
        tenantSlug="staffing"
        {...handlers}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions for Cashier" }));
    expect(screen.getByRole("menuitem", { name: "Archive Job" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Close Job" })).toBeNull();
    unmount();

    renderGrid({ status: "open" }, true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Close Job" }));
    expect(handlers.onCloseJob).toHaveBeenCalledWith("job-1");
  });

  it("reopens a closed SMB job", () => {
    renderGrid({ status: "closed" }, true);
    fireEvent.click(screen.getByRole("menuitem", { name: "Reopen Job" }));
    expect(handlers.onReopenJob).toHaveBeenCalledWith("job-1");
  });
});

describe("Internal badge (BUG-545)", () => {
  function renderCards(isSmb: boolean) {
    return render(
      <JobsGridView
        jobs={[{ id: "job-1", public_title: "Cashier", status: "open", source_type: "Internal" } as JobListRow]}
        loading={false}
        emptyMessage="None"
        tenantSlug="qa"
        isSmb={isSmb}
        {...handlers}
      />
    );
  }

  it("hides the Internal label on SMB job cards", () => {
    renderCards(true);
    expect(screen.queryByText("Internal")).toBeNull();
  });

  it("keeps the Internal label for Staffing", () => {
    renderCards(false);
    expect(screen.getByText("Internal")).toBeTruthy();
  });
});
