// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockUseModulePermission = vi.fn(() => ({ canEdit: true }));
const mockUseSeededTenantEdition = vi.fn(() => "staffing");

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin_recruiter/scheduling/who-is-off",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const mockScreenFetch = (...args: Parameters<typeof fetch>) => globalThis.fetch(...args);

vi.mock("@/lib/caching/screen-cache", async () => {
  const react = await import("react");
  return {
    withScreenCache: <T,>(_scope: string, Component: T) => Component,
    useScreenState: <T,>(_key: string, initial: T | (() => T)) => react.useState(initial),
    useScreenLoading: () => react.useState(true),
    useScreenFetch: () => mockScreenFetch,
    useScreenRefresh: () => {},
  };
});

vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({
  useModulePermission: () => mockUseModulePermission(),
  useSeededTenantEdition: () => mockUseSeededTenantEdition(),
}));

vi.mock("@/app/admin_recruiter/scheduling/SchedulingSubNav", () => ({
  SchedulingSubNav: () => <nav aria-label="Scheduling subnav" />,
}));

vi.mock("@/app/admin_recruiter/components/DashboardPageLoader", () => ({
  default: () => <div>Loading...</div>,
}));

vi.mock("react-hot-toast", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import WhoIsOffPage from "./page";
import { easternDateString } from "@/lib/datetime/eastern";

function makeFetchMock() {
  const today = easternDateString(new Date());
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();

    if (url.startsWith("/api/admin/scheduling/who-is-off")) {
      return {
        ok: true,
        json: async () => ({
          records: [
            {
              id: "to-1",
              workerId: "p1",
              jobId: "job-rn",
              clientName: "Oakridge Regional Health",
              departmentName: "ICU",
              name: "Keisha Brooks",
              jobRole: "Registered Nurse",
              facility: "Raleigh Main Campus",
              offType: "Vacation",
              startDate: today,
              endDate: today,
              days: 1,
              allDay: false,
              startTime: "13:00",
              endTime: "17:00",
              notes: "Family appointment",
            },
          ],
          total: 1,
          page: 1,
          limit: 5,
          totalPages: 1,
          facilities: [{ id: "fac-1", name: "Raleigh Main Campus" }],
          offTypes: ["Vacation", "Sick Leave", "Personal Leave", "Unpaid"],
        }),
      } as Response;
    }

    if (url.startsWith("/api/v1/worker-requests")) {
      return {
        ok: true,
        json: async () => ({
          requests: [
            {
              id: "req-1",
              worker_id: "p2",
              request_type: "time_off",
              status: "pending",
              start_date: today,
              end_date: today,
              reason: "Medical appointment",
              notes: "Afternoon clinic",
              off_type: "Sick Leave",
              facility_id: "fac-1",
              created_at: `${today}T09:00:00Z`,
              worker: { first_name: "Devon", last_name: "Hayes" },
            },
          ],
          total: 1,
          page: 1,
          limit: 50,
        }),
      } as Response;
    }

    if (url.startsWith("/api/admin/scheduling/week")) {
      return {
        ok: true,
        json: async () => ({
          employees: [
            { id: "w1", profileId: "p1", name: "Keisha Brooks", jobRole: "Registered Nurse", location: "Raleigh Main Campus", jobId: null },
            { id: "w2", profileId: "p2", name: "Devon Hayes", jobRole: "Registered Nurse", location: "Raleigh Main Campus", jobId: null },
            { id: "w3", profileId: "p3", name: "Tasha Grant", jobRole: "Registered Nurse", location: "Raleigh Main Campus", jobId: null },
          ],
          shifts: [
            {
              id: "sh-conflict",
              workerId: "w2",
              workDate: today,
              startTime: "14:00",
              endTime: "22:00",
              title: "Registered Nurse",
              facilityId: "fac-1",
              facility: "Raleigh Main Campus",
              departmentId: null,
              department: null,
              ratePerHour: 48,
              notes: null,
              status: "confirmed",
            },
          ],
          availability: [
            {
              workerId: "w3",
              maxHoursPerWeek: 32,
              days: [
                { weekday: 0, morning: false, afternoon: false, evening: false, overnight: false },
                { weekday: 1, morning: true, afternoon: true, evening: true, overnight: true },
              ],
              unavailableDates: [today],
              unavailableDateNotes: [{ date: today, note: "Class" }],
            },
          ],
        }),
      } as Response;
    }

    if (url === "/api/v1/worker-requests/req-1/approve" && init?.method === "POST") {
      return { ok: true, json: async () => ({ status: "approved" }) } as Response;
    }

    if (url === "/api/v1/worker-requests/req-1/reject" && init?.method === "POST") {
      return { ok: true, json: async () => ({ status: "rejected" }) } as Response;
    }

    return { ok: false, json: async () => ({}) } as Response;
  });
}

describe("WhoIsOffPage", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockUseModulePermission.mockReturnValue({ canEdit: true });
    mockUseSeededTenantEdition.mockReturnValue("staffing");
  });

  it("renders pending requests with coverage impact, approved partial-day time off, and availability summary", async () => {
    const fetchMock = makeFetchMock();

    render(<WhoIsOffPage />);

    // Pending request & coverage impact
    expect(await screen.findByText("Devon Hayes")).toBeInTheDocument();
    expect(screen.getByText(/Affects 1 assigned shift/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add time off" })).toBeInTheDocument();

    // Suggest replacements
    fireEvent.click(screen.getByRole("button", { name: "Suggest replacements" }));
    expect(screen.getByText(/Suggested free replacements:/)).toBeInTheDocument();

    // Approved partial-day PTO row & hyperlinks & grouped Client › Location accordion
    const groupBtn = screen.getByRole("button", { name: /Oakridge Regional Health › Raleigh Main Campus/ });
    expect(groupBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("ICU")).toBeInTheDocument();
    expect(screen.getAllByText("Keisha Brooks").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Keisha Brooks" })[0]).toHaveAttribute(
      "href",
      "/admin_recruiter/workers/p1/profile",
    );
    expect(screen.getAllByRole("link", { name: "Registered Nurse" })[0]).toHaveAttribute(
      "href",
      "/admin_recruiter/jobs/job-rn",
    );
    expect(screen.getAllByText(/1p–5p/).length).toBeGreaterThan(0);

    fireEvent.click(groupBtn);
    expect(groupBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(groupBtn);
    expect(groupBtn).toHaveAttribute("aria-expanded", "true");

    // Availability summary
    expect(screen.getByText("Tasha Grant")).toBeInTheDocument();
    expect(screen.getByText(/Unavailable: Sun/)).toBeInTheDocument();
    expect(screen.getByText("Max 32h/wk")).toBeInTheDocument();

    // Approve pending request
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/worker-requests/req-1/approve",
        expect.objectContaining({ method: "POST" }),
      );
    });
  });

  it("submits optional denial reason when denying a request", async () => {
    const fetchMock = makeFetchMock();

    render(<WhoIsOffPage />);

    expect(await screen.findByText("Devon Hayes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    fireEvent.change(screen.getByPlaceholderText("Denial reason (optional)"), {
      target: { value: "Peak shift shortage" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirm deny" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/worker-requests/req-1/reject",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ notes: "Peak shift shortage" }),
        }),
      );
    });
  });

  it("hides write controls in read-only mode", async () => {
    mockUseModulePermission.mockReturnValue({ canEdit: false });
    makeFetchMock();

    render(<WhoIsOffPage />);

    expect(await screen.findByText("Pending · read-only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add time off" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Deny" })).not.toBeInTheDocument();
  });

  it("navigates weeks with Previous/Next range buttons and applies presets or custom date ranges", async () => {
    const fetchMock = makeFetchMock();

    render(<WhoIsOffPage />);
    expect(await screen.findByText("Devon Hayes")).toBeInTheDocument();

    const rangeButton = screen.getByRole("button", { name: "Select date range" });
    const initialLabel = rangeButton.textContent;

    fireEvent.click(screen.getByRole("button", { name: "Next range" }));
    await waitFor(() => {
      expect(rangeButton.textContent).not.toBe(initialLabel);
    });

    fireEvent.click(screen.getByRole("button", { name: "Previous range" }));
    await waitFor(() => {
      expect(rangeButton.textContent).toBe(initialLabel);
    });

    fireEvent.click(rangeButton);
    expect(screen.getByRole("dialog", { name: "Date range options" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Range start date"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("Range end date"), { target: { value: "2026-12-10" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply range" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/admin/scheduling/who-is-off?page=1&limit=5&start=2026-12-01&end=2026-12-10"),
      );
    });
    expect(screen.getByRole("button", { name: "Select date range" })).toHaveTextContent("Dec 1, 2026 - Dec 10, 2026");
  });

  it("shows No current assignment instead of personal employee location when no facility is assigned", async () => {
    const today = easternDateString(new Date());
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/admin/scheduling/who-is-off")) {
        return {
          ok: true,
          json: async () => ({
            records: [
              {
                id: "to-unassigned",
                workerId: "p1",
                jobId: null,
                clientName: null,
                departmentName: null,
                name: "Subhash Inampudi",
                jobRole: "Product Owner",
                facility: "—",
                facilityId: null,
                offType: "Sick Leave",
                startDate: today,
                endDate: today,
                days: 1,
              },
            ],
            total: 1,
            page: 1,
            limit: 5,
            totalPages: 1,
            facilities: [],
            offTypes: ["Vacation", "Sick Leave", "Personal Leave", "Unpaid"],
          }),
        } as Response;
      }
      if (url.startsWith("/api/v1/worker-requests")) {
        return { ok: true, json: async () => ({ requests: [], total: 0, page: 1, limit: 50 }) } as Response;
      }
      if (url.startsWith("/api/admin/scheduling/week")) {
        return {
          ok: true,
          json: async () => ({
            employees: [
              {
                id: "w1",
                profileId: "p1",
                name: "Subhash Inampudi",
                jobRole: "Product Owner",
                location: "Flower Mound, TX",
                jobId: null,
              },
            ],
            shifts: [],
            availability: [],
          }),
        } as Response;
      }
      return { ok: false, json: async () => ({}) } as Response;
    });

    render(<WhoIsOffPage />);

    expect(await screen.findByRole("button", { name: /No current assignment/ })).toBeInTheDocument();
    expect(screen.queryByText("Flower Mound, TX")).not.toBeInTheDocument();
  });
});
