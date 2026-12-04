// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CandidateBulkSelectionBar } from "@/app/admin_recruiter/components/CandidateBulkSelectionBar";

vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canView: true, canEdit: true, canDelete: true }) }));

describe("CandidateBulkSelectionBar", () => {
  it("shows snackbar actions for export, archive, and delete", () => {
    const onArchive = vi.fn();
    const onDelete = vi.fn();
    const onExportCsv = vi.fn();
    const onExportXls = vi.fn();

    render(
      <CandidateBulkSelectionBar
        selectedCount={3}
        eligibleCount={3}
        hideClaim
        onArchive={onArchive}
        onDelete={onDelete}
        onExportCsv={onExportCsv}
        onExportXls={onExportXls}
        onClear={() => undefined}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onArchive).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /quick match/i })).toBeNull();
  });

  it("labels match actions as Quick match and Re-quick match", () => {
    render(
      <CandidateBulkSelectionBar
        selectedCount={2}
        eligibleCount={2}
        hideClaim
        onAnalyze={() => undefined}
        onReanalyze={() => undefined}
        onClear={() => undefined}
      />
    );

    expect(screen.getByRole("button", { name: "Quick match" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Re-quick match" })).toBeTruthy();
  });
});
