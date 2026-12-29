// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  headers: vi.fn(async () => ({ Authorization: "Bearer worker-token" })),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("./ApplicantPortalProvider", () => ({
  useApplicantPortal: () => ({ authHeaders: state.headers }),
}));
vi.mock("./ApplicantPortalUiContext", () => ({
  useOptionalApplicantPortalUi: () => ({ openRecruiterMessages: vi.fn() }),
}));
vi.mock("./WorkerAvailabilityPanel", () => ({
  WorkerAvailabilityPanel: () => <div data-testid="worker-availability-panel">Availability Grid</div>,
}));

import { WorkerScheduleCalendarView } from "./WorkerScheduleCalendarView";

describe("WorkerScheduleCalendarView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders My shifts, switches to Week view, claims an Open shift, and opens Time off", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/applicant-portal/schedule?")) {
        return {
          ok: true,
          json: async () => ({
            edition: "smb",
            events: [
              {
                id: "shift-1",
                workDate: "2099-05-10",
                startTime: "07:00:00",
                endTime: "15:00:00",
                timeRange: "7a–3p",
                title: "RN",
                label: "Working hours",
                facility: "North Wing",
                kind: "work",
                colorIndex: 0,
                status: "unconfirmed",
              },
            ],
            nextShift: {
              workDate: "2099-05-10",
              timeRange: "7a–3p",
              title: "RN",
              label: "Working hours",
            },
            timeOff: [],
            meta: { start: "2099-05-01", end: "2099-05-31", employmentWorkerId: "emp-1" },
          }),
        };
      }
      if (url === "/api/applicant-portal/schedule/open-shifts" && (!init || init.method !== "POST")) {
        return {
          ok: true,
          json: async () => ({
            edition: "smb",
            offers: [],
            claims: [],
            openShifts: [
              {
                id: "os-1",
                shift_id: "shift-open-1",
                pickup_rule: "auto_confirm",
                incentive_amount: 5,
                incentive_label: "+$5/hr critical",
                claim_deadline: null,
                state: "posted",
                notes: "Check in at front desk",
                eligible: true,
                ineligibleReasons: [],
                myClaimStatus: null,
                facilityName: "North Wing",
                departmentName: "ICU",
                clientName: null,
                clientApprovalRequired: false,
                employee_schedule_shifts: {
                  id: "shift-open-1",
                  work_date: "2099-05-12",
                  start_time: "07:00:00",
                  end_time: "15:00:00",
                  title: "RN",
                  facility_id: "fac-1",
                  department_id: "dept-1",
                  rate_per_hour: 45,
                  worker_id: null,
                  notes: null,
                },
              },
            ],
          }),
        };
      }
      if (url === "/api/applicant-portal/schedule/open-shifts" && init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({ claimId: "claim-1", status: "approved", autoConfirmed: true }),
        };
      }
      if (url.startsWith("/api/applicant-portal/schedule/requests")) {
        return {
          ok: true,
          json: async () => ({ swapRequests: [], dropRequests: [], timeOffRequests: [], approvedTimeOff: [] }),
        };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkerScheduleCalendarView userName="Avery Nurse" />);

    await waitFor(() => expect(screen.getByText(/Hello Avery!/i)).toBeInTheDocument());
    expect(screen.getByRole("tab", { name: /My shifts/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Open shifts/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Availability/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Time off/i })).toBeInTheDocument();

    // Switch to Week view
    fireEvent.click(screen.getByRole("button", { name: "Week view" }));
    expect(screen.getByRole("button", { name: "Previous week" })).toBeInTheDocument();

    // Switch to Open shifts tab and pick up shift
    fireEvent.click(screen.getByRole("tab", { name: /Open shifts/i }));
    await waitFor(() => expect(screen.getByText("+$5/hr critical")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Pick up shift/i }));
    await waitFor(() =>
      expect(screen.getByText(/Shift confirmed and added to your schedule/i)).toBeInTheDocument(),
    );

    // Switch to Availability tab
    fireEvent.click(screen.getByRole("tab", { name: /Availability/i }));
    expect(screen.getByTestId("worker-availability-panel")).toBeInTheDocument();

    // Switch to Time off tab and open Request time off modal
    fireEvent.click(screen.getByRole("tab", { name: /Time off/i }));
    fireEvent.click(screen.getByRole("button", { name: /Request time off/i }));
    expect(screen.getByRole("dialog", { name: "Request time off" })).toBeInTheDocument();
  });
});
