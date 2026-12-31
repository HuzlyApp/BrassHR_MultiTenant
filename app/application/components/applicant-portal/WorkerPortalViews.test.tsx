// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  WorkerNotificationList,
  WorkerNotificationsProvider,
  useWorkerNotifications,
} from "./WorkerNotifications";
import { WorkerAttendanceHistory, WorkerCorrections, WorkerPeriods } from "./WorkerTimeViews";
import { weeklyEarnings, scheduledWork } from "./worker-dashboard-utils";
import type {
  WorkerScheduleEvent,
  WorkerMonthSchedulePayload,
} from "@/lib/applicant-portal/load-worker-month-schedule";
import type { AttendanceLog } from "./types";

const state = vi.hoisted(() => ({
  authHeaders: async () => ({ Authorization: "Bearer test" }),
  push: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: state.push }),
  useSearchParams: () => new URLSearchParams("tenant=testcompany"),
}));
vi.mock("./ApplicantPortalProvider", () => ({
  useApplicantPortal: () => ({
    sessionReady: true,
    session: { applicant: { id: "worker", tenantId: "company" } },
    authHeaders: state.authHeaders,
  }),
}));
function mount(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("worker dashboard", () => {
  it("matches actual hours to daily rates and does not guess a missing or ambiguous rate", () => {
    const date = "2026-12-30";
    const now = new Date("2026-12-30T16:00Z");
    const shifts = [{ kind: "work", workDate: date, ratePerHour: 20 } as WorkerScheduleEvent];
    const logs = [
      { attendance_date: date, total_seconds: 7200 },
      { attendance_date: "2026-12-15", total_seconds: 3600 },
    ] as AttendanceLog[];
    expect(weeklyEarnings(logs, shifts, now)).toEqual({ hours: 2, amount: 40 });
    expect(weeklyEarnings(logs, [], now).amount).toBeNull();
    expect(weeklyEarnings(logs, [...shifts, { ...shifts[0], ratePerHour: 40 }], now).amount).toBeNull();
    expect(
      weeklyEarnings(
        [
          {
            attendance_date: date,
            clock_in_at: "2026-12-30T13:00Z",
            break_seconds: 900,
            status: "clocked_in",
            break_started_at: "2026-12-30T15:00Z",
          } as AttendanceLog,
        ],
        shifts,
        now,
      ),
    ).toEqual({ hours: 1.75, amount: 35 });
  });
  it("excludes full-day approved leave, cancelled and called out shifts", () => {
    const calendar = {
      events: [
        { workDate: "2026-12-30", kind: "work" },
        { kind: "work", status: "cancelled" },
        { kind: "work", status: "callout" },
      ],
      timeOff: [{ startDate: "2026-12-30", endDate: "2026-12-30", status: "approved", allDay: true }],
    } as WorkerMonthSchedulePayload;
    expect(scheduledWork(calendar)).toEqual([]);
  });
});

it("filters notifications and notes, marks alerts read and opens a tenant link", async () => {
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/notes"))
      return Response.json({ notes: [{ id: "a", body: "Team news", created_at: "2026-12-30" }] });
    if (init?.method === "PATCH") return Response.json({ ok: true });
    return Response.json({
      notifications: [
        {
          id: "n",
          title: "Shift changed",
          type: "shift",
          link: "/application/applicant-dashboard/schedule?view=calendar",
          is_read: false,
        },
      ],
      unreadNotifications: 1,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  mount(
    <WorkerNotificationsProvider authHeaders={state.authHeaders} enabled>
      <WorkerNotificationList />
    </WorkerNotificationsProvider>,
  );
  expect(await screen.findByText("Team news")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Announcements/ }));
  expect(screen.queryByText("Shift changed")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Alerts/ }));
  expect(screen.queryByText("Team news")).toBeNull();
  fireEvent.click(screen.getByText("Mark read"));
  await waitFor(() => expect(screen.queryByText("Mark read")).toBeNull());
  expect(state.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Shift changed"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Mark all read" })).toBeDisabled());
  expect(state.push).toHaveBeenCalledWith(
    "/application/applicant-dashboard/schedule?view=calendar&tenant=testcompany",
  );
  expect(fetcher).toHaveBeenCalledWith(
    "/api/applicant-portal/notifications",
    expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ action: "mark_notification_read", notificationId: "n" }),
    }),
  );
});

it("submits a correction for the authenticated worker without passing identity fields", async () => {
  const fetcher = vi.fn(async () => Response.json({ requests: [] }));
  vi.stubGlobal("fetch", fetcher);
  mount(<WorkerCorrections />);
  await screen.findByText("No correction requests yet.");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("Request a correction"));
  fireEvent.click(screen.getByText("Send request"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Choose which day");
  fireEvent.change(screen.getByLabelText("Which day?"), { target: { value: "today" } });
  fireEvent.change(screen.getByLabelText("Correct clock-in"), { target: { value: "07:00" } });
  fireEvent.change(screen.getByLabelText("Correct clock-out"), { target: { value: "15:00" } });
  fireEvent.change(screen.getByLabelText(/Note for your coordinator/), {
    target: { value: "Missing punch" },
  });
  fireEvent.click(screen.getByText("Send request"));
  expect(await screen.findByText("Correction submitted for review.")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(
    "/api/v1/worker-requests?scope=me",
    expect.objectContaining({ method: "POST", body: expect.stringContaining("time_adjustment") }),
  );
});

it("requires attestation before submitting the selected timesheet", async () => {
  const sheet = {
    id: "s",
    status: "draft",
    period_start: "2026-12-20",
    period_end: "2026-12-26",
    entries: [
      {
        id: "p",
        work_date: "2026-12-21",
        regular_minutes: 480,
        overtime_minutes: 0,
        break_minutes: 0,
        clock_in: "2026-12-21T14:00:00Z",
        clock_out: "2026-12-21T22:00:00Z",
      },
    ],
  };
  const fetcher = vi.fn(async (url: string) =>
    Response.json(url.includes("period_start") ? { timesheets: [sheet] } : sheet),
  );
  vi.stubGlobal("fetch", fetcher);
  mount(<WorkerPeriods />);
  fireEvent.click(await screen.findByText("draft"));
  const submit = await screen.findByText("Submit timesheet");
  fireEvent.click(submit);
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(submit);
  expect(await screen.findByText("Timesheet submitted.")).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledWith(
    "/api/v1/timesheets/s/submit?scope=me",
    expect.objectContaining({ method: "POST" }),
  );
});

it("keeps the message count across pages and marks a group alert read", async () => {
  function Badge() {
    const { unreadMessages } = useWorkerNotifications();
    return <span>{unreadMessages} unread chats</span>;
  }
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith("/notes")) return Response.json({ notes: [] });
    if (options?.method === "PATCH") return Response.json({ ok: true });
    const older = url.includes("offset=1");
    return Response.json({
      hasMore: !older,
      unreadMessages: 2,
      unreadNotifications: 2,
      notifications: [
        older
          ? {
              id: "group",
              type: "group_message",
              title: "Group chat",
              link: "/application/applicant-dashboard/group-chat?tab=group&group=g",
              is_read: false,
            }
          : { id: "direct", type: "direct_message", title: "Recruiter chat", is_read: false },
      ],
    });
  });
  vi.stubGlobal("fetch", fetcher);
  mount(
    <WorkerNotificationsProvider authHeaders={state.authHeaders} enabled>
      <Badge />
      <WorkerNotificationList />
    </WorkerNotificationsProvider>,
  );
  expect(await screen.findByText("2 unread chats")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Load older notifications"));
  fireEvent.click(await screen.findByText("Group chat"));
  expect(await screen.findByText("1 unread chats")).toBeInTheDocument();
  expect(state.push).toHaveBeenCalledWith(
    "/application/applicant-dashboard/group-chat?tab=group&group=g&tenant=testcompany",
  );
  expect(screen.getByText("Recruiter chat")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Mark all read"));
  expect(await screen.findByText("0 unread chats")).toBeInTheDocument();
});

it("preselects a missed shift from Fix and clears the modal for a new request", async () => {
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.includes("/schedule?")
        ? {
            events: [
              {
                id: "shift",
                kind: "work",
                workDate: "2025-01-03",
                startTime: "07:00",
                endTime: "15:00",
                facility: "West",
              },
            ],
          }
        : url.includes("attendance?")
          ? { recent: [] }
          : {
              requests: [
                { id: "req", status: "pending", start_date: "2025-01-02", reason: "Other", notes: "Late" },
              ],
            },
    ),
  );
  mount(<WorkerCorrections />);
  fireEvent.click(await screen.findByText("Fix"));
  expect(screen.getByLabelText("Correct clock-in")).toHaveValue("7:00 AM");
  expect(screen.getByLabelText("Correct clock-out")).toHaveValue("3:00 PM");
  fireEvent.click(screen.getByText("Cancel"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("Request a correction"));
  expect(screen.getByLabelText("Which day?")).toHaveValue("");
  expect(screen.getByLabelText("Correct clock-in")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.getByText("Open timesheet").getAttribute("href")).toContain("workDate=2025-01-02");
  expect(screen.getByText("1 total · 1 pending")).toBeVisible();
});

it("shows the selected attendance month and opens a correction for the missing punch", async () => {
  vi.stubGlobal("fetch", async (url: string) => {
    const date = new URL(url, "https://example.com").searchParams.get("start")!;
    return Response.json(
      url.includes("/attendance?")
        ? { recent: [] }
        : {
            events: [
              {
                id: "s",
                kind: "work",
                workDate: date,
                startTime: "08:00",
                endTime: "14:00",
                timeRange: "8 AM – 2 PM",
                facility: "North clinic",
              },
            ],
          },
    );
  });
  mount(<WorkerAttendanceHistory />);
  const select = screen.getByLabelText("Attendance month") as HTMLSelectElement;
  fireEvent.change(select, { target: { value: select.options[1].value } });
  expect(await screen.findByText("Request correction")).toBeVisible();
  expect(screen.getByText("0 / 1")).toBeVisible();
  expect(screen.getByText("North clinic")).toBeVisible();
  fireEvent.click(screen.getByText("2", { selector: "button strong" }));
  expect(screen.queryByText("North clinic")).toBeNull();
  fireEvent.click(screen.getByText("Request correction"));
  expect(screen.getByLabelText("Correct clock-in")).toHaveValue("8:00 AM");
  expect(screen.getByLabelText("Correct clock-out")).toHaveValue("2:00 PM");
});

it("filters the notification dropdown and marks its feed read without navigating", async () => {
  const close = vi.fn();
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
    Response.json(
      init?.method === "PATCH"
        ? { ok: true }
        : {
            unreadNotifications: 3,
            notifications: [
              { id: "1", type: "shift", title: "New shift offered", is_read: false },
              { id: "2", type: "timesheet", title: "Timesheet due", is_read: false },
              { id: "3", type: "announcement", title: "Office news", is_read: false },
            ],
          },
    ),
  );
  mount(
    <WorkerNotificationsProvider authHeaders={state.authHeaders} enabled>
      <WorkerNotificationList close={close} />
    </WorkerNotificationsProvider>,
  );
  expect(await screen.findByText("Timesheet due")).toBeVisible();
  expect(screen.getByText("Clear all")).toBeVisible();
  fireEvent.click(screen.getByText("Alerts"));
  expect(screen.queryByText("Office news")).toBeNull();
  fireEvent.click(screen.getByText("Announcements"));
  expect(screen.getByText("Office news")).toBeVisible();
  expect(screen.queryByText("Timesheet due")).toBeNull();
  fireEvent.click(screen.getByText("All"));
  expect(screen.getByText("Timesheet due")).toBeVisible();
  fireEvent.click(screen.getByText("Mark all as read"));
  await waitFor(() => expect(screen.queryByText("Mark all as read")).toBeNull());
  expect(screen.getByText("Office news")).toBeVisible();
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("View all notifications"));
  expect(close).toHaveBeenCalledOnce();
  expect(state.push).toHaveBeenCalledWith(
    "/application/applicant-dashboard/notifications?tenant=testcompany",
  );
});
