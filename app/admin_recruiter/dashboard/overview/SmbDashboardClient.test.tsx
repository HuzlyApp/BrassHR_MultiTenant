// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render as baseRender, screen, waitFor } from "@testing-library/react";
import { createCacheTestWrapper } from "@/lib/caching/test-wrapper";
const render: typeof baseRender = (ui, options) => baseRender(ui, { wrapper: createCacheTestWrapper(), ...options });
import type { SmbDashboardPayload } from "@/lib/dashboard/smb-dashboard";

const edition = vi.hoisted(() => ({ value: "smb" as "smb" | "staffing" | null }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({
  useSeededTenantEdition: () => edition.value,
}));

import DashboardOverviewClient from "./DashboardOverviewClient";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const payload: SmbDashboardPayload = {
  greeting: "Good morning",
  userName: "Carlos Joe",
  todayLabel: "Wednesday, December 9, 2026",
  stats: {
    totalEmployees: { value: 24, changePct: 12 },
    onScheduleToday: { value: 22, attendanceRatePct: 92 },
    pendingTimeOff: { value: 2 },
    openTasks: { value: 5, changePct: 21 },
    newCandidates: { value: 7, changePct: 40 },
    newlyOnboarded: { value: 3, changePct: null },
    hired: { value: 11 },
  },
  workforce: [
    { date: "2026-12-07", label: "Mon", scheduled: 12, clockedIn: 10 },
    { date: "2026-12-08", label: "Tue", scheduled: 16, clockedIn: 15 },
  ],
  snapshot: {
    productivityChangePct: 12,
    hoursThisPeriod: 112,
    hoursLastPeriod: 100,
    goalStatus: "on_track",
    weekAttendancePct: 93,
    quarterLabel: "Q4 2026",
  },
  recentActivity: [
    {
      id: "attendance-1",
      kind: "attendance",
      title: "Jessica Williams clocked in",
      subtitle: "at 9:00 AM",
      agoLabel: "5 mins ago",
      href: "/admin_recruiter/attendance",
      at: "2026-12-09T14:00:00Z",
    },
  ],
  upcomingEvents: [
    {
      id: "holiday-1",
      kind: "holiday",
      title: "Christmas Day",
      subtitle: "Paid holiday · All day",
      date: "2026-12-25",
      dateLabel: "Dec 25, 2026",
      isToday: false,
      href: "/admin_recruiter/scheduling",
    },
  ],
  openJobs: [],
  needsAttention: [
    {
      id: "cand-1",
      name: "Maria Lopez",
      subtitle: "Started onboarding 3 days ago",
      href: "/admin_recruiter/new/profile/cand-1",
    },
  ],
};

it("renders the SMB dashboard from /api/admin/smb-dashboard", async () => {
  edition.value = "smb";
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  const fetchMock = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetchMock);

  render(<DashboardOverviewClient />);

  expect(await screen.findByText("Carlos Joe!")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith("/api/admin/smb-dashboard", expect.objectContaining({ cache: "no-store" }));
  // FSD H2 default KPI set (BUG-534).
  for (const label of ["Active Workers", "New Candidates", "Newly Onboarded", "Hired"]) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  expect(screen.getByText("11")).toBeInTheDocument();
  expect(screen.getByText("+40%")).toBeInTheDocument();
  expect(screen.queryByText("Total Workers")).not.toBeInTheDocument();
  expect(screen.queryByText("Pending Time Off")).not.toBeInTheDocument();
  expect(screen.getAllByText("+12%")).toHaveLength(2);
  expect(screen.getByText("On Track")).toBeInTheDocument();
  expect(screen.getByText("Jessica Williams clocked in")).toBeInTheDocument();
  expect(screen.getByText("Christmas Day")).toBeInTheDocument();
  expect(screen.queryByText("Jobs by Client")).not.toBeInTheDocument();
});

it("shows SMB Quick Actions and the Needs Attention list (BUG-539)", async () => {
  edition.value = "smb";
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload)));

  render(<DashboardOverviewClient />);

  await waitFor(() => expect(screen.getByText("Maria Lopez")).toBeInTheDocument());
  expect(screen.getByText("Started onboarding 3 days ago").closest("a")).toHaveAttribute(
    "href",
    "/admin_recruiter/new/profile/cand-1"
  );
  expect(screen.getByRole("link", { name: "Create a job" })).toHaveAttribute("href", "/admin_recruiter/jobs/new");
  expect(screen.getByRole("link", { name: "Review applicants" })).toHaveAttribute("href", "/admin_recruiter/applications");
  expect(screen.getByRole("link", { name: "Schedule an interview" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Approve PTO" })).toBeInTheDocument();
  expect(screen.queryByText("Manage Clients")).not.toBeInTheDocument();
  expect(screen.queryByText("View Submission")).not.toBeInTheDocument();
});

it("keeps the Staffing dashboard on the original endpoint", async () => {
  edition.value = "staffing";
  const fetchMock = vi.fn(async () =>
    Response.json({
      greeting: "Hello",
      userName: "Carl",
      selectedDate: "2026-12-09",
      selectedDateLabel: "Wednesday, December 9",
    })
  );
  vi.stubGlobal("fetch", fetchMock);

  render(<DashboardOverviewClient />);

  expect(await screen.findByText("Hello, Carl!")).toBeInTheDocument();
  expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain("/api/admin/dashboard-overview");
  expect(screen.getByText("Jobs by Client")).toBeInTheDocument();
  expect(screen.queryByText("Business Snapshot")).not.toBeInTheDocument();
});
