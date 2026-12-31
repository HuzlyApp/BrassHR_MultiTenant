// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApplicantTimesheetsTab } from "./ApplicantTimesheetsTab";

const headers = async () => ({ Authorization: "Bearer test" });
vi.mock("./ApplicantPortalProvider", () => ({ useApplicantPortal: () => ({ authHeaders: headers }) }));
vi.mock("@/app/components/tenant/TenantBrandingContext", () => ({ useTenantBranding: () => ({ primaryHex: "#123456" }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([["draft", "Submit"], ["rejected", "Resubmit"]])("submits a %s period", async (status, label) => {
  const fetcher = vi.fn(async (url: string) => Response.json(url.includes("/api/v1/") ? {
    timesheets: [{ id: "weekly", period_start: "2026-12-28", period_end: "2027-01-03",
      period_regular_minutes: 61, period_overtime_minutes: 0, status, review_notes: "Check time" }]
  } : { logs: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(<ApplicantTimesheetsTab todayAttendance={null} recentAttendance={[]} />);
  const button = await screen.findByRole("button", { name: label });
  if (status === "rejected") expect(screen.getByText("Check time")).toBeInTheDocument();
  fireEvent.click(button);
  expect(await screen.findByText("submitted")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith("/api/v1/timesheets/weekly/submit", expect.objectContaining({ method: "POST" }));
  expect(screen.queryByRole("button", { name: label })).toBeNull();
});
