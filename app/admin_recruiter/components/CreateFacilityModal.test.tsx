// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CreateFacilityModal from "./CreateFacilityModal";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("react-hot-toast", () => ({ default: mocks.toast }));
const clientId = "69ac7187-6320-4ff8-8c17-46b68da46413";
vi.mock("@/lib/mapbox/use-address-autocomplete", () => ({ useAddressAutocomplete: () => ({ suggestions: [] }) }));
vi.mock("@/app/components/signup/AddressAutocompleteField", () => ({ default: ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /> }));
vi.mock("@/app/tenant-onboarding/SearchableSelectField", () => ({ default: ({ label, value, onChange, options, allowCustom }: { label: string; value: string; onChange: (value: string) => void; options: string[]; allowCustom?: boolean }) => <select aria-label={label} data-allow-custom={allowCustom ? "true" : "false"} value={value} onChange={(event) => onChange(event.target.value)}><option value="" />{options.map((option) => <option key={option}>{option}</option>)}{allowCustom && value && !options.includes(value) ? <option key={value}>{value}</option> : null}</select> }));
vi.mock("@/lib/supabase-browser", () => ({ supabaseBrowser: { from: (table: string) => {
 const query = { select: () => query, eq: () => query, order: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: table === "signup_us_states" ? [{ code: "NC", name: "North Carolina" }] : [{ city_name: "Raleigh" }], error: null }).then(resolve) }; return query;
} } }));
beforeEach(() => { mocks.fetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ clients: [{ id: clientId, name: "Client One" }], facility: { id: "facility" }, assigned: false }) }); vi.stubGlobal("fetch", mocks.fetch); });
async function fill(zip: string) {
  fireEvent.change(screen.getByLabelText(/Location name/), { target: { value: "Facility" } });
  fireEvent.change(screen.getByLabelText("Primary Address / Street Address"), { target: { value: "123 Main Street" } });
  await screen.findByRole("option", { name: "North Carolina" });
  fireEvent.change(screen.getByLabelText("State"), { target: { value: "North Carolina" } });
  await screen.findByRole("option", { name: "Raleigh" });
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "Raleigh" } });
  fireEvent.change(screen.getByLabelText(/ZIP/), { target: { value: zip } });
}
describe("facility client and ZIP", () => {
  it("flags an address that the server could not verify (BUG-521)", async () => {
    const warning = "City and ZIP could not be verified. Confirm the facility address before using it.";
    mocks.fetch.mockResolvedValue({ok: true, json: async () => ({clients: [{id: clientId, name: "Client One"}], facility: {id: "facility"}, addressWarning: warning})});
    render(<CreateFacilityModal open initialClientId={clientId} onClose={vi.fn()} onSuccess={vi.fn()} />);
    await screen.findByRole("option", {name: "Client One"});
    await fill("27601");
    fireEvent.click(screen.getByRole("button", {name: "Add Location"}));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(warning, expect.objectContaining({duration: 10000})));
  });
  it("requires choosing a tenant client", async () => {
    render(<CreateFacilityModal open onClose={vi.fn()} onSuccess={vi.fn()} />);
    await screen.findByRole("option", { name: "Client One" });
    fireEvent.click(screen.getByRole("button", { name: "Add Location" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a client organization.");
  });
  it("rejects a short ZIP and sends the selected client for a valid address", async () => {
    render(<CreateFacilityModal open initialClientId={clientId} onClose={vi.fn()} onSuccess={vi.fn()} />);
    await screen.findByRole("option", { name: "Client One" });
    await fill("12");
    fireEvent.click(screen.getByRole("button", { name: "Add Location" }));
    expect(screen.getByText("Enter a valid 5-digit ZIP code or ZIP+4.")).toBeInTheDocument();
    expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(/ZIP/), { target: { value: "27601-1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Location" }));
    await waitFor(() => expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1));
    const payload = JSON.parse(mocks.fetch.mock.calls.find(([, options]) => options?.method === "POST")![1].body as string);
    expect(payload.clientId).toBe(clientId);
    expect(payload.timezone).toBe("America/New_York");
    expect(payload.clockInRadiusMeters).toBe(150);
    expect(payload.status).toBe("active");
    expect(screen.getByLabelText("Status")).toHaveValue("active");
    expect(screen.getByRole("option", { name: "Active" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Inactive" })).toBeInTheDocument();
    expect(screen.getByLabelText("Time zone")).toBeInTheDocument();
    expect(screen.getByLabelText("Clock-in radius")).toBeInTheDocument();
    expect(screen.getByLabelText("Department 1")).toBeInTheDocument();
    expect(screen.getByLabelText(/ZIP/)).toBeInTheDocument();
    expect(screen.getByLabelText("Phone Number")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "inactive" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Location" }));
    await waitFor(() => expect(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(2));
    const inactivePayload = JSON.parse(mocks.fetch.mock.calls.filter(([, options]) => options?.method === "POST")[1][1].body as string);
    expect(inactivePayload.status).toBe("inactive");
  });
});

describe("invalid facility phone input (BUG-577)", () => {
  it.each(["abc", "abc9195550100", "+"])("preserves and rejects %s rather than silently dropping it", async phone => {
    const success=vi.fn();
    render(<CreateFacilityModal open initialClientId={clientId} onClose={vi.fn()} onSuccess={success} />);
    await screen.findByRole("option",{name:"Client One"});await fill("27601");
    fireEvent.change(screen.getByLabelText(/Phone Number/),{target:{value:phone}});
    expect(screen.getByLabelText(/Phone Number/)).toHaveValue(phone);
    fireEvent.click(screen.getByRole("button",{name:"Add Location"}));
    expect(screen.getByText(/Phone number cannot contain letters|Enter a valid 10-digit US phone number/)).toBeInTheDocument();
    expect(mocks.fetch.mock.calls.filter(([,options])=>options?.method==="POST")).toHaveLength(0);
    expect(success).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Phone Number/),{target:{value:""}});
    fireEvent.click(screen.getByRole("button",{name:"Add Location"}));
    await waitFor(()=>expect(success).toHaveBeenCalledOnce());
  });
});

describe("custom city entry for smaller cities", () => {
  it("enables allowCustom on the City picker so unlisted cities can be entered", async () => {
    render(<CreateFacilityModal open initialClientId={clientId} hideClientOrganization onClose={vi.fn()} onSuccess={vi.fn()} />);
    await screen.findByRole("option", { name: "North Carolina" });
    expect(screen.getByLabelText("City")).toHaveAttribute("data-allow-custom", "true");
  });
});
