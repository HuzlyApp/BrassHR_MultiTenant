// @vitest-environment happy-dom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ClientPortalView from "./ClientPortalView";
import type { ClientPortalData } from "@/lib/facilities/client-portal-data";
import { CLIENT_PORTAL_VIEWS } from "@/lib/facilities/client-portal-nav";

vi.mock("@/app/admin_recruiter/my-facilities/FacilityPersonProfile", () => ({ default: ({ person }: { person: { first_name: string } }) => <div data-testid="profile">{person.first_name}</div> }));
const data = {
  client: { name: "Care Client" }, facilities: [{ id: "north", name: "North Clinic" }, { id: "south", name: "South Clinic" }],
  people: [{ id: "a", facility_id: "north", person_id: "candidate", kind: "applicant", first_name: "Alex", last_name: "Candidate", assigned_at: "2026-12-10" },
    { id: "w", facility_id: "south", person_id: "worker", kind: "worker", first_name: "Sam", last_name: "Worker", assigned_at: "2026-12-10" }],
  managers: [{ user_id: "manager", facility_id: "north", first_name: "Pat", last_name: "Manager" }],
  activity: [{ id: "event", facility_id: "north", occurred_at: "2026-12-10T00:00:00Z", action: "facility_people.insert" }],
  timesheetEntries: [{ id: "time", facility_id: "south", worker_id: "worker", work_date: "2026-12-10", regular_minutes: 480, overtime_minutes: 60, break_minutes: 30 }],
  portalUser: { id: "self", first_name: "Client", last_name: "User" },
};
function mockFetch() { const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => data }); vi.stubGlobal("fetch", fetch); return fetch; }
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each(CLIENT_PORTAL_VIEWS)("opens $label with the correct data endpoint", async view => {
  const fetch = mockFetch(); render(<ClientPortalView view={view.key} />);
  expect(screen.getByRole("heading", { name: view.label })).toBeInTheDocument();
  await screen.findByText("Care Client · Your assigned facilities");
  const expected = view.key === "schedule"
    ? expect.stringMatching(/^\/api\/admin\/facility-portal\?view=schedule&start=\d{4}-\d{2}-\d{2}&end=\d{4}-\d{2}-\d{2}$/)
    : `/api/admin/facility-portal?view=${view.key}`;
  expect(fetch).toHaveBeenCalledWith(expected, expect.objectContaining({ cache: "no-store" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
it("filters candidates by facility and search and opens the scoped profile", async () => {
  mockFetch(); render(<ClientPortalView view="candidates" />);
  fireEvent.click(await screen.findByRole("button", { name: "View candidate" }));
  expect(screen.getByTestId("profile")).toHaveTextContent("Alex");
  expect(screen.queryByText("Sam Worker")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "south" } });
  expect(screen.queryByRole("button", { name: "View candidate" })).not.toBeInTheDocument();
  expect(screen.queryByTestId("profile")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "" } });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nobody" } });
  expect(screen.queryByRole("button", { name: "View candidate" })).not.toBeInTheDocument();
});
it("shows facility-specific daily hours and applies the facility filter", async () => {
  mockFetch(); render(<ClientPortalView view="timesheets" />);
  const table = await screen.findByRole("table");
  await waitFor(() => expect(within(table).getByText("8.00 h")).toBeInTheDocument());
  expect(within(table).getByText("1.00 h")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "north" } });
  expect(screen.queryByText("Sam Worker")).not.toBeInTheDocument();
});
it("removes data and the open profile when access is revoked", async () => {
  const fetch = mockFetch(); render(<ClientPortalView view="candidates" />);
  fireEvent.click(await screen.findByRole("button", { name: "View candidate" }));
  fetch.mockResolvedValue({ ok: false, json: async () => ({ error: "Facility access denied" }) });
  fireEvent.focus(window);
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Facility access denied"));
  expect(screen.queryByText("Alex Candidate")).not.toBeInTheDocument();
  expect(screen.queryByTestId("profile")).not.toBeInTheDocument();
});

it.each(CLIENT_PORTAL_VIEWS)("renders the $label table immediately from server data", view => {
  const fetch = mockFetch();
  render(<ClientPortalView view={view.key} initialData={data as unknown as ClientPortalData} />);
  expect(screen.getByRole("heading", { name: view.label })).toBeInTheDocument();
  expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

it.each(CLIENT_PORTAL_VIEWS)("keeps the $label page structure when there are no assigned facilities", view => {
  mockFetch();
  render(<ClientPortalView view={view.key} initialData={{ ...data, facilities: [], people: [], managers: [], timesheetEntries: [], activity: [] } as unknown as ClientPortalData} />);
  expect(screen.getByText("No facilities assigned. Contact your administrator for access.")).toBeInTheDocument();
  expect(screen.getAllByRole("table").length).toBeGreaterThan(0);
  expect(screen.getByRole("columnheader", { name: view.key === "users-roles" ? "User" : view.key === "audit-log" ? "When" : view.key === "invoices" ? "Invoice" : "Facility", exact: true })).toBeInTheDocument();
});

it("provides a retry after a server data failure", async () => {
  const fetch = mockFetch();
  render(<ClientPortalView view="users-roles" initialData={null} initialError="Could not load your client portal." />);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Client User");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("times out a stalled refresh and allows retry", async () => {
  vi.useFakeTimers();
  const fetch = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
  vi.stubGlobal("fetch", fetch);
  render(<ClientPortalView view="candidates" />);
  await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
  expect(screen.getByRole("alert")).toHaveTextContent("took too long");
  expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
});

it("filters hours to a selected week", () => {
  mockFetch(); render(<ClientPortalView view="timesheets" initialData={data as unknown as ClientPortalData} />);
  fireEvent.change(screen.getByLabelText("Week starting"), { target: { value: "2026-12-07" } });
  expect(screen.getByRole("table")).toHaveTextContent("Sam Worker");
  fireEvent.click(screen.getByRole("button", { name: "Next week" }));
  expect(screen.getByLabelText("Week starting")).toHaveValue("2026-12-14");
  expect(screen.getByRole("table")).not.toHaveTextContent("Sam Worker");
  fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
  expect(screen.getByRole("table")).toHaveTextContent("Sam Worker");
});

it("shows scoped hours in Reports and excludes unselected facilities", () => {
  mockFetch(); render(<ClientPortalView view="reports" initialData={data as unknown as ClientPortalData} />);
  fireEvent.click(screen.getByRole("button", { name: "Regular vs overtime hours" }));
  expect(screen.getByRole("table")).toHaveTextContent("8.00 h");
  fireEvent.change(screen.getByLabelText("Filter by facility"), { target: { value: "north" } });
  expect(screen.getByRole("table")).not.toHaveTextContent("South Clinic");
});

it("filters the audit log by event category", () => {
  mockFetch(); render(<ClientPortalView view="audit-log" initialData={data as unknown as ClientPortalData} />);
  expect(screen.getByRole("table")).toHaveTextContent("Person assigned");
  fireEvent.change(screen.getByLabelText("Filter audit activity"), { target: { value: "users" } });
  expect(screen.getByRole("table")).not.toHaveTextContent("Person assigned");
});

const commercialData={...data,commercial:{
 staffRequests:[{id:'request',facility_id:'north',title:'Registered Nurse',job_number:'REQ-1',positions_count:2,filled_positions:1,bill_rate:50,currency:'USD',rate_unit:'Hour',status:'open',approval_required:true,approved_at:null,created_at:'2026-12-10',target_start_date:'2026-12-14',public_description:'Assigned nursing request.'}],
 invoices:[{id:'invoice',invoice_number:'INV-1',service_start:'2026-12-01',service_end:'2026-12-31',issued_at:'2026-12-11',due_at:'2027-01-01',currency:'USD',status:'issued',lines:[{id:'line-north',facility_id:'north',description:'North nursing',service_date:'2026-12-10',quantity:8,unit_rate:50,amount:400},{id:'line-south',facility_id:'south',description:'South nursing',service_date:'2026-12-10',quantity:2,unit_rate:50,amount:100}]}],
 budgets:[{id:'budget',facility_id:'north',month:'2026-12-01',currency:'USD',amount:1000}]
}} as unknown as ClientPortalData;

it('renders and filters real staff requests and opens request details',()=>{
 render(<ClientPortalView view="staff-requests" initialData={commercialData}/>);
 fireEvent.click(screen.getByRole('button',{name:'Pending HR',exact:true}));
 expect(screen.getByRole('table')).toHaveTextContent('Registered Nurse');
 fireEvent.click(screen.getByRole('button',{name:'REQ-1',exact:true}));
 expect(screen.getByRole('region',{name:'Staff request detail'})).toHaveTextContent('Assigned nursing request.');
 fireEvent.change(screen.getByLabelText('Filter by facility'),{target:{value:'south'}});
 expect(screen.queryByRole('region',{name:'Staff request detail'})).not.toBeInTheDocument();
 expect(screen.getByRole('table')).not.toHaveTextContent('REQ-1');
});
it('recalculates invoice totals and lines when the facility filter changes',()=>{
 render(<ClientPortalView view="invoices" initialData={commercialData}/>);
 fireEvent.click(screen.getByRole('button',{name:'INV-1',exact:true}));
 expect(screen.getByRole('region',{name:'Invoice lines'})).toHaveTextContent('South nursing');
 fireEvent.change(screen.getByLabelText('Filter by facility'),{target:{value:'north'}});
 expect(screen.getByRole('region',{name:'Invoice lines'})).not.toHaveTextContent('South nursing');
 expect(screen.getAllByRole('table')[0]).toHaveTextContent('$400.00');
 expect(screen.getByRole('button',{name:'Download invoice CSV'})).toBeEnabled();
 fireEvent.click(screen.getByRole('button',{name:'Paid',exact:true}));
 expect(screen.queryByRole('region',{name:'Invoice lines'})).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Download invoice CSV'})).toBeDisabled();
});
it('shows monthly spend, remaining budget and real request-status reporting',()=>{
 render(<ClientPortalView view="reports" initialData={commercialData}/>);
 fireEvent.click(screen.getByRole('button',{name:'Spend vs budget',exact:true}));
 fireEvent.change(screen.getByLabelText('Budget month'),{target:{value:'2026-12'}});
 fireEvent.change(screen.getByLabelText('Filter by facility'),{target:{value:'north'}});
 expect(screen.getByRole('table')).toHaveTextContent('$400.00');
 expect(screen.getByRole('table')).toHaveTextContent('$600.00');
 expect(screen.getByRole('table')).toHaveTextContent('40.0%');
 fireEvent.change(screen.getByLabelText('Budget month'),{target:{value:'2027-01'}});
 expect(screen.getByRole('table')).not.toHaveTextContent('$400.00');
 fireEvent.click(screen.getByRole('button',{name:'Requests by status',exact:true}));
 expect(screen.getByRole('table')).toHaveTextContent('open');
 expect(screen.getByRole('button',{name:'Export CSV'})).toBeEnabled();
});

it('renders client schedule week view, today roster tab, and read-only drawer without pay rates', () => {
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const scheduleData = {
    ...data,
    scheduleShifts: [
      { id: 'sh-1', facility_id: 'north', facility_name: 'North Clinic', department_id: null, department_name: 'ICU', worker_id: 'worker', worker_name: 'Sam Worker', worker_role: 'Registered Nurse', work_date: todayStr, start_time: '07:00', end_time: '19:00', title: 'Registered Nurse', notes: 'Bring badge', status: 'confirmed', confirmed_at: '2026-12-10T00:00:00Z', callout_at: null, callout_reason: null, tags: ['Float OK'], unpaid_break_minutes: 30, repeat_rule: null },
    ],
    attendanceLogs: [
      { id: 'att-1', worker_id: 'worker', facility_id: 'north', attendance_date: todayStr, status: 'clocked_in', clock_in_at: `${todayStr}T07:02:00Z`, clock_out_at: null },
    ],
  } as unknown as ClientPortalData;
  render(<ClientPortalView view="schedule" initialData={scheduleData} />);
  expect(screen.getByRole('table')).toHaveTextContent('North Clinic');
  expect(screen.getByRole('table')).toHaveTextContent('Registered Nurse');
  fireEvent.click(screen.getByRole('button', { name: "Who's coming today" }));
  expect(screen.getByRole('table')).toHaveTextContent('Clocked in');
  fireEvent.click(screen.getByRole('button', { name: 'View shift' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveTextContent('Read-only schedule view');
  expect(dialog).toHaveTextContent('Float OK');
  expect(dialog).not.toHaveTextContent('Pay rate');
});
