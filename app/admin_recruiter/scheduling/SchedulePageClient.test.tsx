// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { easternDateString, formatEastern, getEasternParts } from "@/lib/datetime/eastern";
import SchedulePageClient from "./SchedulePageClient";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), router: { replace: vi.fn(), push: vi.fn() }, params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, usePathname: () => "/admin_recruiter/calendar/shifts", useSearchParams: () => mocks.params }));
vi.mock("@/app/admin_recruiter/components/DashboardPageLoader", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/settings/SettingsSelect", () => ({ default: (props: { value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; "aria-label"?: string }) => <select aria-label={props["aria-label"]} value={props.value} onChange={e => props.onChange(e.target.value)}>{props.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> }));
beforeEach(() => {
  mocks.params = new URLSearchParams();
  mocks.router.replace.mockClear();
  mocks.fetch.mockReset().mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/facilities") ? { facilities: [] } : url.includes("/departments") ? { departments: [] } : { employees: [{ id: "employee-a", name: "Test Worker", jobRole: "Nurse" }], shifts: [], meta: { canViewBilling: true } } }));
  vi.stubGlobal("fetch", mocks.fetch);
  localStorage.clear();
});
describe("schedule form feedback", () => {
  it("offers day/week/2-week/month views, Today, date range, and collapsed employee filters", async () => {
    render(<SchedulePageClient />);
    await screen.findByRole("status");
    expect(screen.getByRole("button", { name: "Switch location" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select date range" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Filter by worker" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    expect(screen.getByRole("dialog", { name: "Filters and saved views" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Client" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Location" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Department" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Position" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tags" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gaps" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Week" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector("[data-schedule-viewport='true']")).toHaveClass("overflow-hidden");
    expect(document.querySelector(".schedule-calendar-scroll")).toHaveClass("min-h-0", "flex-1", "overflow-auto");
    fireEvent.click(screen.getByRole("button", { name: "2 Weeks" }));
    await waitFor(() => {
      const matched = mocks.fetch.mock.calls.some(([url]) => {
        if (!String(url).includes("/scheduling/week?") || !String(url).includes("scope=grid")) return false;
        const params = new URL(String(url), "https://brasshr.test").searchParams;
        return (Date.parse(params.get("end")!) - Date.parse(params.get("start")!)) / 86_400_000 === 13;
      });
      expect(matched).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    await waitFor(() => {
      const matched = mocks.fetch.mock.calls.some(([url]) => {
        if (!String(url).includes("/scheduling/week?") || !String(url).includes("scope=grid")) return false;
        const params = new URL(String(url), "https://brasshr.test").searchParams;
        return params.get("start") === params.get("end");
      });
      expect(matched).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Today", exact: true }));
    await waitFor(() => {
      const matched = mocks.fetch.mock.calls.some(([url]) => {
        if (!String(url).includes("/scheduling/week?") || !String(url).includes("scope=grid")) return false;
        return new URL(String(url), "https://brasshr.test").searchParams.get("start") === easternDateString(new Date());
      });
      expect(matched).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Fully covered")).toBeInTheDocument();
    expect(screen.getByText("Under 80%")).toBeInTheDocument();
  });
  it("links scheduled employees to their candidate profile ID in the Workers layout", async () => {
    mocks.params = new URLSearchParams("layout=workers");
    mocks.fetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/facilities") ? { facilities: [] } : url.includes("/departments") ? { departments: [] } : {
      employees: [{ id: "employment-a", profileId: "candidate-a", name: "Test Worker", jobRole: "Nurse" }],
      shifts: [{ id: "shift-a", workerId: "employment-a", workDate: easternDateString(new Date()), startTime: "08:00", endTime: "17:00", title: "Nurse shift" }], meta: {},
    } }));
    render(<SchedulePageClient />);
    expect(await screen.findByRole("link", { name: "Test Worker", exact: true })).toHaveAttribute("href", "/admin_recruiter/workers/candidate-a/profile");
    expect(screen.getAllByText("9h").length).toBeGreaterThan(0);
    expect(screen.getByText("of 40h")).toBeInTheDocument();
    expect(screen.getAllByText("Nurse").length).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveTextContent("9 scheduled hours");
  });
  it("opens the open-shifts menu from an empty worker cell and can assign or create a shift", async () => {
    mocks.params = new URLSearchParams("layout=workers");
    const openDate = easternDateString(new Date());
    mocks.fetch.mockImplementation(async (url: string, options?: { method?: string; body?: string }) => {
      if (options?.method === "PATCH") {
        return { ok: true, json: async () => ({ shift: { id: "open-role", workerId: "employment-b", workDate: openDate, startTime: "08:00", endTime: "17:00", title: "Senior ServiceNow Developer" } }) };
      }
      return { ok: true, json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/facilities") ? { facilities: [] } : url.includes("/departments") ? { departments: [] } : {
        employees: [
          { id: "employment-a", name: "Assigned Worker", jobRole: "Nurse" },
          { id: "employment-b", name: "Platform Engineer", jobRole: "Senior Platform Engineer" },
        ],
        shifts: [{ id: "open-role", workerId: "", workDate: openDate, startTime: "08:00", endTime: "17:00", title: "Senior ServiceNow Developer", facility: "No facility" }],
        meta: {},
      } };
    });
    render(<SchedulePageClient />);
    const addButtons = await screen.findAllByRole("button", { name: new RegExp(`Add shift for Platform Engineer on ${openDate}`) });
    fireEvent.click(addButtons[0]);
    const menu = await screen.findByRole("dialog", { name: "Open shifts for Platform Engineer" });
    expect(within(menu).getByText("8a–5p · No facility")).toBeInTheDocument();
    expect(within(menu).getByRole("button", { name: /Create new shift for Platform/ })).toBeInTheDocument();
    const assignButton = within(menu).getByRole("button", { name: /Assign 8a–5p Senior ServiceNow Developer/ });
    fireEvent.mouseDown(assignButton);
    fireEvent.click(assignButton);
    await waitFor(() => {
      const patchCall = mocks.fetch.mock.calls.find(([, options]) => options?.method === "PATCH");
      expect(patchCall).toBeDefined();
      expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({ id: "open-role", workerId: "employment-b" });
    });
  });
  it("shows unassigned shifts and applies the dashboard open-only filter", async () => {
    mocks.params = new URLSearchParams("open=1");
    mocks.fetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/facilities") ? { facilities: [] } : url.includes("/departments") ? { departments: [] } : {
      employees: [{ id: "employment-a", name: "Assigned Worker", jobRole: "Nurse" }], shifts: [
        { id: "open-a", workerId: "", workDate: easternDateString(new Date()), startTime: "08:00", endTime: "17:00", title: "Open coverage" },
        { id: "assigned-a", workerId: "employment-a", workDate: easternDateString(new Date()), startTime: "08:00", endTime: "17:00", title: "Assigned coverage" },
      ], meta: {},
    } }));
    render(<SchedulePageClient />);
    expect(await screen.findByText("Open coverage")).toBeInTheDocument();
    expect(screen.queryByText("Assigned coverage")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open coverage, .*0 of 1 filled/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 shifts in this range");
    expect(screen.getByRole("status")).toHaveTextContent("9 scheduled hours");
    expect(screen.getByRole("switch", { name: "Open shifts only" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("switch", { name: "Open shifts only" }));
    expect(mocks.router.replace).toHaveBeenCalledWith("/admin_recruiter/calendar/shifts?", { scroll: false });
    expect(await screen.findByRole("dialog", { name: "Open shifts and requests" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Open shifts and requests" })).getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
    expect(screen.getByRole("combobox", { name: "Select employee" })).toHaveValue("");
    expect(screen.getByRole("option", { name: "Open shift (unassigned)" })).toBeInTheDocument();
  });
  it("shows schedule totals, one work legend, and inline empty-form validation", async () => {
    render(<SchedulePageClient />);
    expect(await screen.findByRole("status")).toHaveTextContent("0 shifts in this range · 1 employees");
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.getAllByText("Work Shift")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Create Shift" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/title.*required/i);
    expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
  });
});

it("starts a new shift without the employee selected in a cancelled draft", async () => {
  render(<SchedulePageClient />);
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  fireEvent.change(screen.getByRole("combobox", { name: "Select employee" }), { target: { value: "employee-a" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  expect(screen.getByRole("combobox", { name: "Select employee" })).toHaveValue("");
});

it("defaults Post a Shift facility to Select Facility placeholder instead of auto-selecting", async () => {
  mocks.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes("/facilities")
        ? { facilities: [{ id: "fac-1", name: "Metro Hospital" }] }
        : url.includes("who-is-off")
        ? { records: [] }
        : url.includes("/departments")
        ? { departments: [] }
        : { employees: [], shifts: [], meta: {} },
  }));
  render(<SchedulePageClient />);
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  expect(screen.getByRole("combobox", { name: "Select facility" })).toHaveValue("");
});

it("requires an explicit confirmation for an end time on the following day", async () => {
  render(<SchedulePageClient />);
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  fireEvent.change(screen.getByRole("combobox", { name: "Select position" }), { target: { value: "__custom__" } });
  const title = screen.getByPlaceholderText("e.g. Registered Nurse, CNA");
  const form = title.closest("form")!;
  fireEvent.change(title, { target: { value: "Overnight coverage" } });
  fireEvent.change(form.querySelector('input[type="date"]')!, { target: { value: easternDateString(new Date()) } });
  fireEvent.change(form.querySelectorAll('input[type="time"]')[1], { target: { value: "07:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Create Shift" }));
  const confirmDialog = await screen.findByRole("dialog", { name: "Overnight shift" });
  expect(confirmDialog).toHaveTextContent("This overnight shift ends on the following day. Create it anyway?");
  fireEvent.click(within(confirmDialog).getByRole("button", { name: "No" }));
  expect(screen.queryByRole("dialog", { name: "Overnight shift" })).not.toBeInTheDocument();
  expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
});

it("confirms past-date shift creation through the yes/no modal", async () => {
  render(<SchedulePageClient />);
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  fireEvent.change(screen.getByRole("combobox", { name: "Select position" }), { target: { value: "__custom__" } });
  const title = screen.getByPlaceholderText("e.g. Registered Nurse, CNA");
  const form = title.closest("form")!;
  fireEvent.change(title, { target: { value: "Past shift coverage" } });
  fireEvent.change(form.querySelector('input[type="date"]')!, { target: { value: "2020-01-15" } });
  fireEvent.click(screen.getByRole("button", { name: "Create Shift" }));
  const confirmDialog = await screen.findByRole("dialog", { name: "Shift date is in the past" });
  expect(confirmDialog).toHaveTextContent("This shift date is in the past. Create it anyway?");
  fireEvent.click(within(confirmDialog).getByRole("button", { name: "Yes" }));
  await waitFor(() => {
    expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
  });
});

it("saves edits to an open unassigned shift without requiring an employee (BUG-520)", async () => {
  const today = easternDateString(new Date());
  mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (options?.method === "PATCH") {
      const body = JSON.parse(String(options.body ?? "{}"));
      return {
        ok: true,
        json: async () => ({
          shift: {
            id: "open-1",
            workerId: "",
            workDate: body.workDate,
            startTime: body.startTime,
            endTime: body.endTime,
            title: body.title,
            facilityId: null,
            facility: "No facility",
            departmentId: null,
            department: null,
            ratePerHour: body.ratePerHour,
            notes: body.notes,
          },
        }),
      };
    }
    return {
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("/facilities")
          ? { facilities: [] }
          : url.includes("/departments")
          ? { departments: [] }
          : {
              employees: [{ id: "employee-a", name: "Test Worker", jobRole: "Nurse" }],
              shifts: [
                {
                  id: "open-1",
                  workerId: "",
                  workDate: today,
                  startTime: "08:00",
                  endTime: "17:00",
                  title: "Open coverage",
                  facilityId: null,
                  facility: "No facility",
                  departmentId: null,
                  department: null,
                  ratePerHour: null,
                  notes: null,
                },
              ],
              meta: {},
            },
    };
  });

  render(<SchedulePageClient />);
  fireEvent.click(await screen.findByRole("button", { name: /Open coverage, .*0 of 1 filled/ }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Shift" }));
  expect(screen.getByRole("combobox", { name: "Select employee" })).toHaveValue("");
  expect(screen.getByRole("combobox", { name: "Select position" })).toHaveValue("Open coverage");
  fireEvent.change(screen.getByRole("combobox", { name: "Select position" }), { target: { value: "__custom__" } });
  const titleInput = screen.getByPlaceholderText("e.g. Registered Nurse, CNA");
  fireEvent.change(titleInput, { target: { value: "Open ICU coverage" } });
  fireEvent.change(screen.getByPlaceholderText("Optional shift notes"), {
    target: { value: "edited" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

  await waitFor(() => {
    const patchCall = mocks.fetch.mock.calls.find(([, options]) => options?.method === "PATCH");
    expect(patchCall).toBeDefined();
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({
      id: "open-1",
      title: "Open ICU coverage",
      notes: "edited",
      workerId: null,
    });
  });
  expect(screen.queryByText(/Select an employee for this shift/i)).not.toBeInTheDocument();
});

describe("coverage grid (Week View)", () => {
  const today = easternDateString(new Date());
  beforeEach(() => {
    mocks.fetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/departments") ? { departments: [] } : url.includes("/facilities") ? {
      clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
      facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
    } : {
      employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
      shifts: [
        { id: "rn-1", workerId: "employee-a", workDate: today, startTime: "06:00", endTime: "14:00", title: "Registered Nurse", facilityId: "fac-1", facility: "Raleigh Main Campus", departmentId: null, department: null, ratePerHour: null, notes: null },
        { id: "rn-2", workerId: "", workDate: today, startTime: "14:00", endTime: "22:00", title: "Registered Nurse", facilityId: "fac-1", facility: "Raleigh Main Campus", departmentId: null, department: null, ratePerHour: null, notes: null },
      ], meta: { canViewBilling: true },
    } }));
  });

  it("groups client → location → position and shows filled / needed per day", async () => {
    render(<SchedulePageClient />);
    expect(await screen.findByText("Oakridge Regional Health")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Raleigh Main Campus.*1\/2 filled/ })).toHaveAttribute("aria-expanded", "true");
    const cell = screen.getByRole("button", { name: /Registered Nurse, .*1 of 2 filled, 1 open/ });
    expect(cell).toHaveTextContent("1/2");
    expect(cell).toHaveTextContent("Maria");
    expect(cell).toHaveTextContent("1 open · 2p–10p");
    expect(screen.getByRole("switch", { name: "Open shifts only" })).toHaveTextContent("1open shift");
    expect(screen.getByLabelText("Schedule summary")).toHaveTextContent("50%");
    expect(screen.queryByText("Coverage", { selector: "div" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Coverage" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: /% filled · .*click to show the Coverage row/ })).toBeInTheDocument();
  });

  it("shows Staffing billed and margin after Show costs when billing is allowed", async () => {
    mocks.fetch.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("/departments")
            ? { departments: [] }
            : url.includes("/facilities")
              ? {
                  clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
                  facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
                }
              : {
                  employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
                  shifts: [
                    {
                      id: "rn-1",
                      workerId: "employee-a",
                      workDate: today,
                      startTime: "06:00",
                      endTime: "14:00",
                      title: "Registered Nurse",
                      facilityId: "fac-1",
                      facility: "Raleigh Main Campus",
                      departmentId: null,
                      department: null,
                      ratePerHour: 40,
                      billRatePerHour: 60,
                      notes: null,
                    },
                  ],
                  budgets: [{ facilityId: "fac-1", facilityName: "Raleigh Main Campus", timezone: "America/New_York", weeklyBudgetAmount: 800, weekAmount: 800 }],
                  meta: { canViewBilling: true },
                },
    }));
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    expect(screen.queryByText(/Billed/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Show costs & budget/ }));
    expect(await screen.findByText("Billed $480")).toBeInTheDocument();
    expect(screen.getByText("Labor cost $320")).toBeInTheDocument();
    expect(screen.getByText("33% margin")).toBeInTheDocument();
    expect(screen.getByLabelText("Schedule summary")).toHaveTextContent("Billed");
    expect(screen.getByLabelText("Schedule summary")).toHaveTextContent("33%");
  });

  it("omits billed and margin for a Scheduler without View billing", async () => {
    mocks.fetch.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("/departments")
            ? { departments: [] }
            : url.includes("/facilities")
              ? {
                  clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
                  facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
                }
              : {
                  employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
                  shifts: [
                    {
                      id: "rn-1",
                      workerId: "employee-a",
                      workDate: today,
                      startTime: "06:00",
                      endTime: "14:00",
                      title: "Registered Nurse",
                      facilityId: "fac-1",
                      facility: "Raleigh Main Campus",
                      ratePerHour: 40,
                      notes: null,
                    },
                  ],
                  meta: { canViewBilling: false },
                },
    }));
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Show costs & budget/ }));
    expect(await screen.findByText("Labor cost $320")).toBeInTheDocument();
    expect(screen.queryByText(/Billed/)).not.toBeInTheDocument();
    expect(screen.queryByText(/margin/i)).not.toBeInTheDocument();
  });

  it("keeps the Coverage summary hidden until the scheduler turns it on", async () => {
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    expect(screen.queryByText("to cover")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Coverage" }));
    expect(screen.getByRole("button", { name: "Coverage" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText(/to cover|fully covered|No shifts/).length).toBeGreaterThan(0);
    expect(localStorage.getItem("brasshr.cov")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Coverage" }));
    expect(screen.queryByText("to cover")).not.toBeInTheDocument();
  });

  it("opens Quick add from the coverage cell right-click menu", async () => {
    const user = userEvent.setup();
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    const emptyCell = screen.getAllByRole("button", { name: /Add Registered Nurse shift on/ })[0];
    fireEvent.contextMenu(emptyCell);
    await user.click(screen.getByRole("menuitem", { name: /Add shift here/i }));
    const quickAdd = screen.getByRole("dialog", { name: "Quick add" });
    expect(within(quickAdd).getByRole("combobox", { name: "Facility" })).toHaveValue("fac-1");
    expect(within(quickAdd).getByRole("combobox", { name: "Position" })).toHaveValue("Registered Nurse");
  });

  it("lists every shift of a multi-shift cell and opens Quick add from an empty-cell add", async () => {
    render(<SchedulePageClient />);
    fireEvent.click(await screen.findByRole("button", { name: /Registered Nurse, .*1 of 2 filled/ }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Maria");
    expect(dialog).toHaveTextContent("Open shift");
    expect(within(dialog).getByRole("heading")).toHaveStyle({ color: "#ffffff" });
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Add another shift" }));
    const quickAdd = screen.getByRole("dialog", { name: "Quick add" });
    expect(within(quickAdd).getByRole("combobox", { name: "Facility" })).toHaveValue("fac-1");
    expect(within(quickAdd).getByRole("combobox", { name: "Position" })).toHaveValue("Registered Nurse");
    expect(within(quickAdd).getByRole("button", { name: "Post as open shift" })).toBeEnabled();
  });

  it("filters the coverage grid with the location checklist and active chip", async () => {
    mocks.fetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/departments") ? { departments: [{ id: "dept-icu", name: "ICU" }] } : url.includes("/facilities") ? {
      clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
      facilities: [
        { id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" },
        { id: "fac-2", name: "Cary Oaks", clientId: "client-1" },
      ],
    } : {
      employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
      shifts: [
        { id: "rn-1", workerId: "employee-a", workDate: today, startTime: "06:00", endTime: "14:00", title: "Registered Nurse", facilityId: "fac-1", facility: "Raleigh Main Campus", departmentId: "dept-icu", department: "ICU", ratePerHour: null, notes: null },
        { id: "rn-2", workerId: "", workDate: today, startTime: "14:00", endTime: "22:00", title: "Registered Nurse", facilityId: "fac-2", facility: "Cary Oaks", departmentId: "dept-icu", department: "ICU", ratePerHour: null, notes: null },
      ], meta: {},
    } }));
    render(<SchedulePageClient />);
    expect(await screen.findByRole("button", { name: /Raleigh Main Campus.*1\/1 filled/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cary Oaks.*0\/1 filled/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch location" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Raleigh Main Campus" }));
    expect(screen.getByRole("button", { name: /Raleigh Main Campus.*1\/1 filled/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cary Oaks.*0\/1 filled/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Location: Raleigh Main Campus" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(await screen.findByRole("button", { name: /Cary Oaks.*0\/1 filled/ })).toBeInTheDocument();
  });

  it("shows a cell checkbox on hover and selects the cell when it is checked", async () => {
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    expect(screen.queryByRole("button", { name: /^Select (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),/ })).not.toBeInTheDocument();
    const hoverCheckbox = screen.getAllByRole("button", { name: "Select cell" })[0];
    expect(hoverCheckbox.className).toContain("hidden");
    expect(hoverCheckbox.className).toContain("group-hover:flex");
    fireEvent.click(hoverCheckbox);
    expect(screen.getByText("1 cell selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unselect cell" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText("1 cell selected")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("button", { name: "Select cell" }));
    expect(screen.getByText("1 cell selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Auto-fill" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText("1 cell selected")).not.toBeInTheDocument();
  });

  it("opens the month tile coverage and switches to day view", async () => {
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    expect(await screen.findByText("50%")).toBeInTheDocument();
    expect(screen.getByText((_, node) => node?.textContent === "1 open")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: `Open ${formatEastern(new Date(), { weekday: "long", month: "long", day: "numeric" })}`,
      })
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Day" })).toHaveAttribute("aria-pressed", "true");
    });
  });

  it("assigns a best-fit worker inline from the slide-over drawer and opens status key", async () => {
    let assignedWorkerId = "";
    mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
      if (options?.method === "PATCH") {
        const body = JSON.parse(String(options.body ?? "{}"));
        assignedWorkerId = body.workerId ?? "";
        return { ok: true, json: async () => ({ shift: { id: "rn-open", workerId: assignedWorkerId, workDate: today, startTime: "14:00", endTime: "22:00", title: "Registered Nurse", facilityId: "fac-1", facility: "Raleigh Main Campus", departmentId: null, department: null, ratePerHour: 50, notes: null } }) };
      }
      return {
        ok: true,
        json: async () => url.includes("who-is-off") ? { records: [] } : url.includes("/departments") ? { departments: [] } : url.includes("/facilities") ? {
          clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
          facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
        } : {
          employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
          shifts: [
            { id: "rn-open", workerId: assignedWorkerId, workDate: today, startTime: "14:00", endTime: "22:00", title: "Registered Nurse", facilityId: "fac-1", facility: "Raleigh Main Campus", departmentId: null, department: null, ratePerHour: 50, notes: null },
          ],
          meta: {},
        },
      };
    });

    render(<SchedulePageClient />);
    fireEvent.click(await screen.findByRole("button", { name: /Registered Nurse, .*0 of 1 filled/ }));
    const drawer = screen.getByRole("dialog");
    expect(drawer).toHaveTextContent("Open shift");
    fireEvent.click(within(drawer).getByRole("button", { name: "Assign someone" }));
    await waitFor(() => {
      expect(drawer).toHaveTextContent("Best fit");
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Assign" }));
    await waitFor(() => {
      const patchCall = mocks.fetch.mock.calls.find(([, options]) => options?.method === "PATCH");
      expect(patchCall).toBeDefined();
      expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({ id: "rn-open", workerId: "employee-a" });
    });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Status key" }));
    expect(screen.getByRole("dialog", { name: "Schedule status key" })).toBeInTheDocument();
  });

  it("opens the needs-attention inbox drawer and shows call-out status", async () => {
    mocks.fetch.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("day-notes")
            ? { notes: [] }
            : url.includes("/departments")
              ? { departments: [] }
              : url.includes("/facilities")
                ? {
                    clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
                    facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
                  }
                : {
                    employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
                    shifts: [
                      {
                        id: "rn-callout",
                        workerId: "",
                        workDate: today,
                        startTime: "14:00",
                        endTime: "22:00",
                        title: "Registered Nurse",
                        facilityId: "fac-1",
                        facility: "Raleigh Main Campus",
                        departmentId: null,
                        department: null,
                        ratePerHour: 50,
                        notes: null,
                        status: "callout",
                        calloutBy: "employee-a",
                        calloutReason: "Flu",
                      },
                    ],
                    meta: {},
                  },
    }));

    render(<SchedulePageClient />);
    const attentionBtn = await screen.findByRole("button", { name: /Needs attention \(1\)/ });
    fireEvent.click(attentionBtn);
    const inbox = await screen.findByRole("dialog", { name: "Needs attention inbox" });
    expect(within(inbox).getByRole("heading", { name: "Needs attention" })).toHaveStyle({ color: "#ffffff" });
    expect(inbox).toHaveTextContent("Next 7 days · all clients · most urgent first");
    expect(within(inbox).getByRole("button", { name: /Call-outs/ })).toHaveTextContent("1");
    expect(inbox).toHaveTextContent("Call-out · Maria Lopez");
    expect(inbox).toHaveTextContent("Flu");
    expect(within(inbox).getByRole("button", { name: "Find replacement" })).toBeInTheDocument();
    expect(within(inbox).getByRole("button", { name: "View" })).toBeInTheDocument();
  });

  it("opens the split Add menu and launches Day note modal", async () => {
    render(<SchedulePageClient />);
    await screen.findByRole("status");
    fireEvent.click(screen.getByRole("button", { name: "More ways to add" }));
    const menu = screen.getByRole("menu", { name: "Add schedule item" });
    expect(within(menu).getByRole("menuitem", { name: /Shift…/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Open shift for pickup…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Quick add for a day…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Time off…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Shifts from a template…" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Day note…" }));
    expect(screen.getByRole("dialog", { name: /Day notes for/ })).toBeInTheDocument();
  });

  it("posts quick-add open shifts in one request and opens the open shifts panel", async () => {
    const today = easternDateString(new Date());
    mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
      if (options?.method === "POST") {
        const body = JSON.parse(String(options.body ?? "{}"));
        return {
          ok: true,
          json: async () => ({
            shifts: Array.from({ length: body.slots ?? 1 }, (_, index) => ({
              id: `qa-${index}`,
              workerId: "",
              workDate: today,
              startTime: "23:00",
              endTime: "07:00",
              title: body.title,
              facilityId: body.facilityId,
              facility: "Raleigh Main Campus",
              departmentId: null,
              department: null,
              ratePerHour: null,
              notes: null,
              status: "open",
            })),
          }),
        };
      }
      return {
        ok: true,
        json: async () =>
          url.includes("who-is-off")
            ? { records: [] }
            : url.includes("/departments")
              ? { departments: [] }
              : url.includes("/facilities")
                ? {
                    clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
                    facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
                  }
                : {
                    employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
                    shifts: [
                      { id: "rn-1", workerId: "employee-a", workDate: today, startTime: "06:00", endTime: "14:00", title: "Registered Nurse", facilityId: "fac-1", facility: "Raleigh Main Campus", departmentId: null, department: null, ratePerHour: null, notes: null },
                    ],
                    meta: {},
                  },
      };
    });
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    fireEvent.click(screen.getByRole("button", { name: "More ways to add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Quick add for a day…" }));
    const quickAdd = screen.getByRole("dialog", { name: "Quick add" });
    expect(within(quickAdd).queryByText(/Pickup rule/i)).not.toBeInTheDocument();
    expect(within(quickAdd).getByRole("combobox", { name: "Time" }).closest(".grid")).toHaveClass("grid-cols-2");
    expect(within(quickAdd).getByRole("button", { name: "Post as open shift" })).toBeDisabled();
    fireEvent.change(within(quickAdd).getByRole("combobox", { name: "Facility" }), { target: { value: "fac-1" } });
    fireEvent.change(within(quickAdd).getByRole("combobox", { name: "Position" }), { target: { value: "Registered Nurse" } });
    fireEvent.change(within(quickAdd).getByRole("combobox", { name: "Time" }), { target: { value: "23-7" } });
    fireEvent.click(within(quickAdd).getByRole("button", { name: "Increase slots" }));
    fireEvent.click(within(quickAdd).getByRole("button", { name: "Post 2 open shifts" }));
    await waitFor(() => {
      const posts = mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST");
      expect(posts).toHaveLength(1);
      expect(JSON.parse(String(posts[0]?.[1]?.body))).toMatchObject({
        quickAdd: true,
        slots: 2,
        title: "Registered Nurse",
        facilityId: "fac-1",
        startTime: "23:00",
        endTime: "07:00",
      });
    });
    expect(await screen.findByRole("dialog", { name: "Open shifts and requests" })).toBeInTheDocument();
  });

  it("opens the quick search palette, filters workers/locations/shifts, and jumps to a shift", async () => {
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    fireEvent.click(screen.getByRole("button", { name: "Search schedule" }));
    const searchDialog = screen.getByRole("dialog", { name: "Search schedule" });
    expect(searchDialog).toHaveTextContent("Try a name, a position like RN");
    const input = within(searchDialog).getByRole("searchbox", { name: "Search workers, shifts, locations" });
    fireEvent.change(input, { target: { value: "Maria" } });
    expect(within(searchDialog).getByRole("region", { name: "Workers results" })).toHaveTextContent("Maria Lopez");
    const shiftsRegion = within(searchDialog).getByRole("region", { name: "Shifts results" });
    expect(shiftsRegion).toHaveTextContent("Maria Lopez");
    fireEvent.click(within(shiftsRegion).getAllByRole("button")[0]);
    expect(screen.queryByRole("dialog", { name: "Search schedule" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: /Registered Nurse on/ })).toBeInTheDocument();
  });

  it("renders the 24-hour Day timeline view with weekday switcher pills and hourly shift bars", async () => {
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    fireEvent.click(screen.getByRole("button", { name: "Day" }));
    expect(await screen.findByText("12a")).toBeInTheDocument();
    expect(screen.getByText("6a")).toBeInTheDocument();
    const dayTabs = screen.getByRole("tablist", { name: "Days of week" });
    expect(dayTabs).toBeInTheDocument();
    const todayDayNum = String(getEasternParts(new Date()).day);
    fireEvent.click(within(dayTabs).getByRole("tab", { name: new RegExp(`\\b${todayDayNum}\\b`) }));
    expect(await screen.findByRole("button", { name: /Maria Lopez/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Open RN/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Maria Lopez/ }));
    expect(screen.getByRole("dialog", { name: /Registered Nurse on/ })).toBeInTheDocument();
  });

  it("computes live paid hours, shows availability banner, and exposes repeat weekdays inside Post a Shift", async () => {
    render(<SchedulePageClient />);
    await screen.findByText("Oakridge Regional Health");
    fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
    expect(screen.getByLabelText("Paid hours")).toHaveTextContent("9 h");
    expect(screen.getByText(/Open shift · conflicts are checked when you assign someone/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add more shift details/ }));
    expect(screen.getByRole("button", { name: "Mon" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Night differential/ })).toBeInTheDocument();
  });

  it("opens the More menu and runs schedule actions that do not need a new store", async () => {
    render(<SchedulePageClient />);
    await screen.findByRole("status");
    expect(screen.queryByText("Est. payroll")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    const menu = screen.getByRole("menu", { name: "More schedule actions" });
    expect(within(menu).getByRole("menuitem", { name: /Open shifts & requests/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Auto-fill open shifts" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Select cells for bulk actions" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Create open shift" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Create shift…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Worker app preview" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Save as template…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Apply template…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Copy previous week" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Clear schedule…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Add time off…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Edit availability" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /Show costs & budget/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Display options…" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /Group rows by department/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Status key" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /Keyboard shortcuts/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Print or export…" })).toBeInTheDocument();
    expect(within(menu).queryByText("Preview edition")).not.toBeInTheDocument();

    fireEvent.click(within(menu).getByRole("menuitem", { name: /Open shifts & requests/ }));
    const openPanel = screen.getByRole("dialog", { name: "Open shifts and requests" });
    expect(within(openPanel).getByRole("heading", { name: "Open shifts" })).toHaveStyle({ color: "#ffffff" });
    fireEvent.click(within(openPanel).getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear schedule…" }));
    expect(screen.getByRole("dialog", { name: "Clear schedule" })).toHaveTextContent("Shifts stay as open shifts");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Display options…" }));
    expect(screen.getByRole("dialog", { name: "Display options" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Keyboard shortcuts/ }));
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveTextContent("Needs attention");
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));

    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Create shift…" }));
    expect(screen.getByRole("heading", { name: "Post a Shift" })).toBeInTheDocument();
  });
});

it("shows every created shift field in View Shift and Edit Shift", async () => {
  const today = easternDateString(new Date());
  mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (options?.method === "PATCH") {
      const body = JSON.parse(String(options.body ?? "{}"));
      return {
        ok: true,
        json: async () => ({
          shift: {
            id: "shift-full",
            workerId: "employee-a",
            workDate: body.workDate,
            startTime: body.startTime,
            endTime: body.endTime,
            title: body.title,
            facilityId: "fac-1",
            facility: "Raleigh Main Campus",
            departmentId: "dep-1",
            department: "ICU",
            ratePerHour: body.ratePerHour,
            billRatePerHour: body.billRatePerHour,
            unpaidBreakMinutes: body.unpaidBreakMinutes,
            repeatRule: body.repeatRule,
            repeatDays: body.repeatDays,
            repeatWeeks: body.repeatWeeks,
            tags: body.tags,
            notes: body.notes,
          },
        }),
      };
    }
    return {
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("/departments")
            ? { departments: [{ id: "dep-1", name: "ICU" }] }
            : url.includes("/facilities")
              ? {
                  clients: [{ id: "client-1", name: "Oakridge Regional Health" }],
                  facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }],
                }
              : {
                  employees: [{ id: "employee-a", name: "Maria Lopez", jobRole: "Registered Nurse" }],
                  shifts: [
                    {
                      id: "shift-full",
                      workerId: "employee-a",
                      workDate: today,
                      startTime: "08:00",
                      endTime: "17:00",
                      title: "Night RN",
                      facilityId: "fac-1",
                      facility: "Raleigh Main Campus",
                      departmentId: "dep-1",
                      department: "ICU",
                      ratePerHour: 32,
                      billRatePerHour: 58,
                      unpaidBreakMinutes: 30,
                      repeatRule: "Weekly",
                      repeatDays: [1, 3],
                      repeatWeeks: 4,
                      tags: ["Night differential", "Float OK"],
                      notes: "Bring badge",
                    },
                  ],
                  meta: { canViewBilling: true },
                },
    };
  });

  render(<SchedulePageClient />);
  fireEvent.click(await screen.findByRole("button", { name: /Night RN, .*1 of 1 filled/ }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Shift" }));
  expect(screen.getByRole("heading", { name: "Edit Shift" })).toBeInTheDocument();
  expect(screen.getByDisplayValue("Night RN")).toBeInTheDocument();
  expect(screen.queryByDisplayValue("32")).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue("58")).not.toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Unpaid break" })).toHaveValue("30");
  expect(screen.getByLabelText("Paid hours")).toHaveTextContent("8.5 h");
  expect(screen.getByRole("button", { name: "Mon" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Wed" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("combobox", { name: "Repeat" })).toHaveValue("Weekly");
  expect(screen.getByRole("combobox", { name: "Repeat horizon" })).toHaveValue("4");
  expect(screen.getByRole("button", { name: "Night differential" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByDisplayValue("Bring badge")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  const view = screen.getByRole("heading", { name: "View Shift" }).closest("div.fixed") ?? document.body;
  expect(within(view).getByRole("heading", { name: "View Shift" })).toBeInTheDocument();
  expect(within(view).getByText("Maria Lopez")).toBeInTheDocument();
  expect(within(view).getByText("Raleigh Main Campus")).toBeInTheDocument();
  expect(within(view).getByText("ICU")).toBeInTheDocument();
  expect(within(view).getByText("30 min")).toBeInTheDocument();
  expect(within(view).getByText("8.5 h")).toBeInTheDocument();
  expect(within(view).queryByText("$32/hr")).not.toBeInTheDocument();
  expect(within(view).queryByText("$58/hr")).not.toBeInTheDocument();
  expect(within(view).getByText("Weekly")).toBeInTheDocument();
  expect(within(view).getByText("Mon, Wed")).toBeInTheDocument();
  expect(within(view).getByText("Next 4 weeks")).toBeInTheDocument();
  expect(within(view).getByText("Night differential")).toBeInTheDocument();
  expect(within(view).getByText("Float OK")).toBeInTheDocument();
  expect(within(view).getByText("Bring badge")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Edit Shift" }));
  expect(screen.getByRole("heading", { name: "Edit Shift" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
  await waitFor(() => {
    const patchCall = mocks.fetch.mock.calls.find(([, options]) => options?.method === "PATCH");
    expect(patchCall).toBeDefined();
    expect(JSON.parse(String(patchCall?.[1]?.body))).toMatchObject({
      id: "shift-full",
      unpaidBreakMinutes: 30,
      billRatePerHour: 58,
      repeatRule: "Weekly",
      repeatDays: [1, 3],
      repeatWeeks: 4,
      tags: ["Night differential", "Float OK"],
      tasks: [],
      color: null,
      notes: "Bring badge",
      ratePerHour: 32,
    });
  });
});

it("stores create-shift details including break, tags, and repeat without rate inputs", async () => {
  render(<SchedulePageClient />);
  await screen.findByRole("status");
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  fireEvent.change(screen.getByRole("combobox", { name: "Select position" }), { target: { value: "__custom__" } });
  const title = screen.getByPlaceholderText("e.g. Registered Nurse, CNA");
  fireEvent.change(title, { target: { value: "Float RN" } });
  fireEvent.change(title.closest("form")!.querySelector('input[type="date"]')!, {
    target: { value: easternDateString(new Date()) },
  });
  fireEvent.change(screen.getByRole("combobox", { name: "Unpaid break" }), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("button", { name: /Add more shift details/ }));
  fireEvent.click(screen.getByRole("button", { name: "Mon" }));
  fireEvent.click(screen.getByRole("button", { name: "Night differential" }));
  const taskInput = screen.getByPlaceholderText("Add a task and press Enter");
  fireEvent.change(taskInput, { target: { value: "Report to the charge nurse on arrival" } });
  fireEvent.keyDown(taskInput, { key: "Enter" });
  expect(screen.getByText("Report to the charge nurse on arrival")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove task Report to the charge nurse on arrival" }));
  expect(screen.queryByText("Report to the charge nurse on arrival")).not.toBeInTheDocument();
  fireEvent.change(taskInput, { target: { value: "Report to the charge nurse on arrival" } });
  fireEvent.keyDown(taskInput, { key: "Enter" });
  fireEvent.click(screen.getByRole("radio", { name: "Blue shift color" }));
  fireEvent.change(screen.getByPlaceholderText("Optional shift notes"), { target: { value: "Park in lot B" } });
  expect(screen.queryByPlaceholderText("e.g. 25.00")).not.toBeInTheDocument();
  expect(screen.queryByPlaceholderText("e.g. 58.00")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Create Shift" }));

  await waitFor(() => {
    const posts = mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST");
    expect(posts.length).toBeGreaterThan(0);
    expect(JSON.parse(String(posts[0]?.[1]?.body))).toMatchObject({
      title: "Float RN",
      unpaidBreakMinutes: 30,
      repeatRule: "Weekly",
      repeatDays: [1],
      repeatWeeks: 4,
      tags: ["Night differential"],
      tasks: ["Report to the charge nurse on arrival"],
      color: "#155dfc",
      notes: "Park in lot B",
    });
  });
});

it("loads coverage shifts before the worker directory", async () => {
  render(<SchedulePageClient />);
  await screen.findByRole("status");
  const weekCalls = mocks.fetch.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/scheduling/week?"));
  expect(weekCalls.some((url) => url.includes("scope=grid"))).toBe(true);
  await waitFor(() => {
    expect(mocks.fetch.mock.calls.some(([url]) => String(url).includes("scope=workers"))).toBe(true);
  });
});

it("avoids duplicate worker-scope loads and suppresses console.error on timed-out reference fetches", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url.includes("/facilities") || url.includes("/departments")) {
        throw new DOMException("signal timed out", "TimeoutError");
      }
      return {
        ok: true,
        json: async () =>
          url.includes("who-is-off")
            ? { records: [] }
            : url.includes("day-notes")
              ? { notes: [] }
              : { employees: [{ id: "employee-a", name: "Test Worker", jobRole: "Nurse" }], shifts: [], meta: {} },
      };
    });

    render(<SchedulePageClient />);
    await screen.findByRole("status");
    await waitFor(() => {
      expect(mocks.fetch.mock.calls.some(([url]) => String(url).includes("scope=workers"))).toBe(true);
    });

    const calledUrls = mocks.fetch.mock.calls.map(([url]) => String(url));
    expect(calledUrls.some((url) => url.includes("/api/admin/facilities?fields=reference"))).toBe(true);
    expect(calledUrls.some((url) => url.includes("/api/admin/departments?fields=reference"))).toBe(true);
    expect(calledUrls.filter((url) => url.includes("scope=workers"))).toHaveLength(1);
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    consoleError.mockRestore();
  }
});

it("displays My locations and restricts visible locations/clients for a scoped manager (REM-ADM-05)", async () => {
  const todayKey = easternDateString(new Date());
  mocks.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes("who-is-off")
        ? { records: [] }
        : url.includes("day-notes")
          ? { notes: [] }
          : url.includes("/facilities")
            ? {
                facilities: [
                  { id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" },
                  { id: "fac-2", name: "Durham Rehab", clientId: "client-2" },
                ],
                clients: [
                  { id: "client-1", name: "Oakridge Regional Health" },
                  { id: "client-2", name: "Other Health System" },
                ],
              }
            : url.includes("/departments")
              ? { departments: [] }
              : {
                  employees: [{ id: "w1", name: "Keisha Brooks", jobRole: "Registered Nurse" }],
                  shifts: [
                    {
                      id: "sh-1",
                      workerId: "w1",
                      workDate: todayKey,
                      startTime: "07:00",
                      endTime: "15:00",
                      title: "Registered Nurse",
                      facilityId: "fac-1",
                      facility: "Raleigh Main Campus",
                      status: "confirmed",
                    },
                  ],
                  meta: {
                    tenantId: "tenant-a",
                    start: todayKey,
                    end: todayKey,
                    total: 1,
                    locationScope: { isScoped: true, facilityIds: ["fac-1"], clientIds: ["client-1"] },
                  },
                },
  }));

  render(<SchedulePageClient />);

  await screen.findByText("Raleigh Main Campus");
  const switcher = screen.getByRole("button", { name: "Switch location" });
  expect(switcher).toHaveTextContent("My locations");
  expect(screen.queryByText("Durham Rehab")).not.toBeInTheDocument();

  fireEvent.click(switcher);
  const locMenu = await screen.findByRole("dialog", { name: "Locations" });
  expect(within(locMenu).getByText("Raleigh Main Campus")).toBeInTheDocument();
  expect(within(locMenu).queryByText("Durham Rehab")).not.toBeInTheDocument();
});

it("imports census demand CSV from More menu and supports Undo with Ctrl+Z (REM-ADM-18 / REM-ADM-17)", async () => {
  const deletedIds: string[] = [];
  let demandPayload: Record<string, unknown> | null = null;
  const todayKey = easternDateString(new Date());

  mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url.includes("/api/admin/scheduling/demand-import") && options?.method === "POST") {
      demandPayload = JSON.parse(String(options.body ?? "{}"));
      return {
        ok: true,
        json: async () => ({
          createdCount: 2,
          skippedCount: 0,
          unitsPerPerson: 15,
          createdShiftIds: ["dem-shift-1", "dem-shift-2"],
          createdShifts: [],
          lines: [],
          errors: [],
        }),
      };
    }
    if (url.includes("/api/admin/scheduling/week") && options?.method === "DELETE") {
      const body = JSON.parse(String(options.body ?? "{}"));
      if (body.id) deletedIds.push(body.id);
      return { ok: true, json: async () => ({ deleted: true }) };
    }
    return {
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("day-notes")
            ? { notes: [] }
            : url.includes("/facilities")
              ? { facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: "client-1" }], clients: [] }
              : url.includes("/departments")
                ? { departments: [] }
                : { employees: [{ id: "w1", name: "Jordan Reed", jobRole: "RN" }], shifts: [], meta: { tenantId: "t1", start: todayKey, end: todayKey, total: 0 } },
    };
  });

  render(<SchedulePageClient />);
  await screen.findByRole("status");

  fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Import demand…" }));

  const dialog = await screen.findByRole("dialog", { name: "Import demand" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Use example data" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Apply demand" }));

  await waitFor(() => {
    expect(demandPayload).not.toBeNull();
  });
  expect(demandPayload).toMatchObject({ unitsPerPerson: 15 });

  // Undo bar appears with Ctrl+Z / Undo button
  const undoBtn = await screen.findByRole("button", { name: "Undo" });
  expect(undoBtn).toBeInTheDocument();

  fireEvent.keyDown(document, { key: "z", ctrlKey: true });
  await waitFor(() => {
    expect(deletedIds).toEqual(["dem-shift-1", "dem-shift-2"]);
  });
});

it("handles prototype keyboard shortcuts for view switching, selection, and shortcuts modal (REM-ADM-17)", async () => {
  render(<SchedulePageClient />);
  await screen.findByRole("status");

  fireEvent.keyDown(document, { key: "d" });
  expect(screen.getByRole("button", { name: "Day" })).toHaveAttribute("aria-pressed", "true");

  fireEvent.keyDown(document, { key: "w" });
  expect(screen.getByRole("button", { name: "Week" })).toHaveAttribute("aria-pressed", "true");

  fireEvent.keyDown(document, { key: "s" });
  expect(screen.getByRole("button", { name: "More schedule actions" })).toBeInTheDocument();

  fireEvent.keyDown(document, { key: "?" });
  const cheatSheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
  expect(cheatSheet).toHaveTextContent("Undo last change");
  expect(cheatSheet).toHaveTextContent("Review and publish");
  fireEvent.click(within(cheatSheet).getByRole("button", { name: "Got it" }));
});

it("renders credential review queue items in Needs attention and supports approve / send back (REM-ADM-19)", async () => {
  const reviewCalls: Array<Record<string, unknown>> = [];
  const todayKey = easternDateString(new Date());

  mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
    if (url.includes("/api/admin/scheduling/credential-reviews") && options?.method === "POST") {
      const payload = JSON.parse(String(options.body ?? "{}"));
      reviewCalls.push(payload);
      return { ok: true, json: async () => ({ review: { id: payload.id, status: payload.decision } }) };
    }
    if (url.includes("/api/admin/scheduling/credential-reviews")) {
      return {
        ok: true,
        json: async () => ({
          reviews: [
            {
              id: "cred-1",
              workerId: "cand-1",
              employmentWorkerId: "emp-1",
              workerName: "Keisha Brooks",
              jobRole: "RN",
              credentialName: "RN License",
              originalFileName: "rn-front.pdf",
              expiryDate: "2027-05-01",
              issuedDate: null,
              issuingOrganization: "NC BON",
              documentUrl: null,
              status: "under_review",
              submittedAt: "2026-12-28T08:00:00Z",
              reviewNotes: null,
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      json: async () =>
        url.includes("who-is-off")
          ? { records: [] }
          : url.includes("day-notes")
            ? { notes: [] }
            : url.includes("/facilities")
              ? { facilities: [], clients: [] }
              : url.includes("/departments")
                ? { departments: [] }
                : { employees: [{ id: "emp-1", name: "Keisha Brooks", jobRole: "RN" }], shifts: [], meta: { tenantId: "t1", start: todayKey, end: todayKey, total: 0 } },
    };
  });

  render(<SchedulePageClient />);
  const attnBtn = await screen.findByRole("button", { name: "Needs attention (1)" });
  fireEvent.click(attnBtn);

  const inbox = await screen.findByRole("dialog", { name: "Needs attention inbox" });
  expect(within(inbox).getByText("Credential review · Keisha Brooks")).toBeInTheDocument();
  expect(within(inbox).getByText("RN License")).toBeInTheDocument();

  fireEvent.click(within(inbox).getByRole("button", { name: "Send back" }));
  const reasonBox = within(inbox).getByPlaceholderText(/expiry date is not readable/i);
  fireEvent.change(reasonBox, { target: { value: "Blurry scan" } });
  const sendBackBtns = within(inbox).getAllByRole("button", { name: "Send back" });
  fireEvent.click(sendBackBtns[sendBackBtns.length - 1]);

  await waitFor(() => {
    expect(reviewCalls).toContainEqual({ id: "cred-1", decision: "needs_revision", reason: "Blurry scan" });
  });

  fireEvent.click(within(inbox).getByRole("button", { name: "Approve" }));
  await waitFor(() => {
    expect(reviewCalls).toContainEqual({ id: "cred-1", decision: "approved", reason: null });
  });
});

it("uses server endpoints for Copy previous week & Clear schedule and handles HOURS_LIMIT_WARNING override", async () => {
  const todayKey = easternDateString(new Date());
  const copyCalls: unknown[] = [];
  const clearCalls: unknown[] = [];
  const patchPayloads: Array<Record<string, unknown>> = [];
  const prevConfirm = window.confirm;
  const confirmMock = vi.fn(() => true);
  window.confirm = confirmMock;

  try {
    mocks.fetch.mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes("/api/admin/scheduling/copy-previous-week") && options?.method === "POST") {
        copyCalls.push(JSON.parse(String(options.body ?? "{}")));
        return {
          ok: true,
          json: async () => ({
            copiedCount: 1,
            skippedCount: 0,
            updatedShiftIds: ["sh-open"],
            beforeShifts: [],
          }),
        };
      }
      if (url.includes("/api/admin/scheduling/clear") && options?.method === "POST") {
        clearCalls.push(JSON.parse(String(options.body ?? "{}")));
        return {
          ok: true,
          json: async () => ({
            clearedCount: 1,
            clearedShiftIds: ["sh-assigned"],
            beforeShifts: [],
          }),
        };
      }
      if (url.includes("/api/admin/scheduling/week") && options?.method === "PATCH") {
        const body = JSON.parse(String(options.body ?? "{}"));
        patchPayloads.push(body);
        if (!body.hoursOverride) {
          return {
            ok: false,
            json: async () => ({
              code: "HOURS_LIMIT_WARNING",
              error: "Maya would reach 44h this week (limit 40h/wk).",
            }),
          };
        }
        return { ok: true, json: async () => ({ shift: { id: body.id, ...body } }) };
      }
      return {
        ok: true,
        json: async () =>
          url.includes("who-is-off")
            ? { records: [] }
            : url.includes("day-notes")
              ? { notes: [] }
              : url.includes("/facilities")
                ? { facilities: [{ id: "fac-1", name: "Raleigh Main Campus", clientId: null }], clients: [] }
                : url.includes("/departments")
                  ? { departments: [] }
                  : url.includes("/eligibility")
                    ? {
                        matches: [
                          {
                            employee: { id: "w1", name: "Maya Patel", jobRole: "RN", reliabilityScore: 95, attendanceScore: 95 },
                            score: 90,
                            summaryLine: "Free · 36h week",
                            blocked: false,
                            roleMatches: true,
                            credentialOk: true,
                            qualificationOk: true,
                            availabilityLabel: "Free",
                            weeklyHours: 36,
                            projectedHours: 44,
                            projectedOvertime: 4,
                            requiredCredentials: [],
                            missingCredentials: [],
                            expiredCredentials: [],
                            qualificationLabel: "Qualified",
                            credentialLabel: "Verified",
                            onTimeOff: false,
                            conflict: null,
                            requiresOverride: false,
                          },
                        ],
                        meta: { positionLabel: "RN", poolLabel: "your team" },
                      }
                    : {
                        employees: [{ id: "w1", name: "Maya Patel", jobRole: "RN", maxHoursPerWeek: 40 }],
                        shifts: [
                          {
                            id: "sh-assigned",
                            workerId: "w1",
                            workDate: todayKey,
                            startTime: "08:00",
                            endTime: "16:00",
                            title: "RN",
                            facilityId: "fac-1",
                            facility: "Raleigh Main Campus",
                            status: "unconfirmed",
                          },
                          {
                            id: "sh-open",
                            workerId: "",
                            workDate: todayKey,
                            startTime: "16:00",
                            endTime: "23:00",
                            title: "RN",
                            facilityId: "fac-1",
                            facility: "Raleigh Main Campus",
                            status: "open",
                          },
                        ],
                        meta: { tenantId: "t1", start: todayKey, end: todayKey, total: 2 },
                      },
      };
    });

    render(<SchedulePageClient />);
    await screen.findByText("Raleigh Main Campus");

    // 1. Copy previous week calls dedicated endpoint
    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Copy previous week" }));
    await waitFor(() => {
      expect(copyCalls).toHaveLength(1);
    });

    // 2. Clear schedule calls dedicated endpoint
    fireEvent.click(screen.getByRole("button", { name: "More schedule actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Clear schedule…" }));
    const clearDialog = await screen.findByRole("dialog", { name: "Clear schedule" });
    fireEvent.click(within(clearDialog).getByRole("button", { name: /Clear 1 shift/ }));
    await waitFor(() => {
      expect(clearCalls).toHaveLength(1);
    });

    // 3. Assign triggering HOURS_LIMIT_WARNING confirms & retries with hoursOverride: true
    fireEvent.click(await screen.findByRole("button", { name: /RN, .*1 of 2 filled/ }));
    const drawer = screen.getByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Assign someone" }));
    const assignBtns = await within(drawer).findAllByRole("button", { name: "Assign" });
    fireEvent.click(assignBtns[0]);
    await waitFor(() => {
      expect(patchPayloads.some((p) => p.hoursOverride === true)).toBe(true);
    });
    expect(confirmMock).toHaveBeenCalled();
  } finally {
    window.confirm = prevConfirm;
  }
});

it("scopes Post a Shift and Edit Shift Position dropdowns to the selected facility and supports custom position entry", async () => {
  const todayKey = easternDateString(new Date());
  mocks.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes("who-is-off")
        ? { records: [] }
        : url.includes("/departments")
        ? { departments: [{ id: "dep-1", name: "Nursing" }] }
        : url.includes("/facilities")
        ? {
            clients: [{ id: "client-1", name: "Test Client" }],
            facilities: [
              { id: "fac-1", name: "New place", clientId: "client-1" },
              { id: "fac-2", name: "Main Campus", clientId: "client-1" },
            ],
          }
        : {
            employees: [{ id: "employee-a", name: "Test Worker", jobRole: "test open" }],
            shifts: [
              {
                id: "sh-1",
                workerId: "",
                workDate: todayKey,
                startTime: "07:00",
                endTime: "15:00",
                title: "test open",
                facilityId: "fac-1",
                facility: "New place",
                departmentId: null,
                department: null,
                ratePerHour: null,
                notes: null,
              },
              {
                id: "sh-2",
                workerId: "",
                workDate: todayKey,
                startTime: "07:00",
                endTime: "15:00",
                title: "Senior Program Manager",
                facilityId: "fac-2",
                facility: "Main Campus",
                departmentId: null,
                department: null,
                ratePerHour: null,
                notes: null,
              },
            ],
            facilityDepartments: [
              {
                id: "fd-1",
                facilityId: "fac-1",
                departmentId: "dep-1",
                departmentName: "Nursing",
                positions: ["test open"],
              },
            ],
            meta: { canViewBilling: true },
          },
  }));

  render(<SchedulePageClient />);
  await screen.findByText("New place");

  // Open Post a Shift
  fireEvent.click(screen.getByRole("button", { name: "Add", exact: true }));
  const facilitySelect = screen.getByRole("combobox", { name: "Select facility" });
  const positionSelect = screen.getByRole("combobox", { name: "Select position" });

  // Selecting fac-1 scopes Position options to only "test open" (plus "+ Custom position…")
  fireEvent.change(facilitySelect, { target: { value: "fac-1" } });
  expect(within(positionSelect).getByRole("option", { name: "test open" })).toBeInTheDocument();
  expect(within(positionSelect).queryByRole("option", { name: "Senior Program Manager" })).not.toBeInTheDocument();

  // Pick "test open" -> auto-fills mapped department "dep-1"
  fireEvent.change(positionSelect, { target: { value: "test open" } });
  expect(positionSelect).toHaveValue("test open");
  expect(screen.getByRole("combobox", { name: "Select department" })).toHaveValue("dep-1");

  // Switching to fac-2 clears incompatible "test open" and shows only "Senior Program Manager"
  fireEvent.change(facilitySelect, { target: { value: "fac-2" } });
  expect(positionSelect).toHaveValue("");
  expect(within(positionSelect).getByRole("option", { name: "Senior Program Manager" })).toBeInTheDocument();
  expect(within(positionSelect).queryByRole("option", { name: "test open" })).not.toBeInTheDocument();

  // Switching to "+ Custom position…" reveals text input, and "Choose from list" goes back
  fireEvent.change(positionSelect, { target: { value: "__custom__" } });
  expect(screen.getByPlaceholderText("e.g. Registered Nurse, CNA")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Choose from list" }));
  expect(screen.getByRole("combobox", { name: "Select position" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));

  // Edit Shift shows Position dropdown pre-selected with the shift's current position
  fireEvent.click(await screen.findByRole("button", { name: /test open, .*0 of 1 filled/ }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Shift" }));
  const editPositionSelect = screen.getByRole("combobox", { name: "Select position" });
  expect(editPositionSelect).toHaveValue("test open");
  expect(within(editPositionSelect).queryByRole("option", { name: "Senior Program Manager" })).not.toBeInTheDocument();
});
