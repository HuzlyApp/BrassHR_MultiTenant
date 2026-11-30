// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApplicantTimesheetsTab } from "./ApplicantTimesheetsTab";

const mockAuthHeaders = vi.fn().mockResolvedValue({ Authorization: "Bearer test" });

vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({
  useTenantBranding: () => ({ primaryHex: "#012352" }),
}));

vi.mock("./ApplicantPortalProvider", () => ({
  useApplicantPortal: () => ({ authHeaders: mockAuthHeaders }),
}));

describe("ApplicantTimesheetsTab Date Range Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ recent: [], today: null }),
      })
    );
  });

  it("shows a clear empty state message when no logs exist instead of a fake placeholder row", async () => {
    render(<ApplicantTimesheetsTab recentAttendance={[]} />);

    expect(
      await screen.findByText(/No timesheet records found for this period/i)
    ).toBeInTheDocument();
    expect(screen.queryByText("Duration:")).not.toBeInTheDocument();
  });

  it("shows an error message and blocks fetch when custom range has start > end", async () => {
    render(<ApplicantTimesheetsTab recentAttendance={[]} />);

    // Switch to custom range
    const select = screen.getByRole("combobox");
    fireEvent.change(select, { target: { value: "custom" } });

    const startInput = screen.getByLabelText("Custom start date");
    const endInput = screen.getByLabelText("Custom end date");

    // Set reversed range: 2026-11-20 to 2026-11-10
    fireEvent.change(startInput, { target: { value: "2026-11-20" } });
    fireEvent.change(endInput, { target: { value: "2026-11-10" } });

    expect(
      await screen.findByText("Start date cannot be after end date.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Please choose an end date on or after the start date.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /export/i })).toBeDisabled();
  });

  it("shows empty state message for future date ranges without placeholder row", async () => {
    render(<ApplicantTimesheetsTab recentAttendance={[]} />);

    const select = screen.getByRole("combobox");
    fireEvent.change(select, { target: { value: "custom" } });

    const startInput = screen.getByLabelText("Custom start date");
    const endInput = screen.getByLabelText("Custom end date");

    // Future range: Jan 1 2029 to Feb 1 2029
    fireEvent.change(startInput, { target: { value: "2029-01-01" } });
    fireEvent.change(endInput, { target: { value: "2029-02-01" } });

    expect(
      await screen.findByText("No timesheets recorded for future dates.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Duration:")).not.toBeInTheDocument();
  });
});
