// @vitest-environment happy-dom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CallSettingsPanel from "./CallSettingsPanel";
import { postDialpadCti } from "@/lib/dialpad/cti";

vi.mock("react-hot-toast", () => ({ default: { error: vi.fn() } }));
vi.mock("@/lib/dialpad/cti", async () => ({
  ...await vi.importActual<typeof import("@/lib/dialpad/cti")>("@/lib/dialpad/cti"), postDialpadCti: vi.fn(),
}));
const payload = { configured: true, callers: [], calls: [], events: [] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockReturnValue(window);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => payload }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Dialpad calls and texts", () => {
  it("links a searched person, prefills their phone, and filters saved activity", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).includes("?q=")) return { ok: true, json: async () => ({ people: [{ id: "a", name: "Alex Smith", phone: "4155550199", type: "Applicant" }] }) } as Response;
      if (init?.method === "PATCH") return { ok: true, json: async () => ({ phone: "+14155550199" }) } as Response;
      return { ok: true, json: async () => ({ ...payload, events: [
        { kind: "sms", external_id: "1", person_ids: ["a"], payload: { text_content: "Alex message" } },
        { kind: "sms", external_id: "2", person_ids: ["b"], payload: { text_content: "Other message" } },
      ] }) } as Response;
    });
    render(<CallSettingsPanel />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Search applicant or worker"), "Alex");
    await user.click(await screen.findByRole("button", { name: /Alex Smith/ }));
    expect(await screen.findByText("Alex Smith · Linked activity")).toBeTruthy();
    expect(screen.getByLabelText("Phone number")).toHaveValue("+14155550199");
    expect(screen.getByText("Alex message")).toBeTruthy();
    expect(screen.queryByText("Other message")).toBeNull();
    expect(fetch).toHaveBeenCalledWith("/api/admin/dialpad", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ personId: "a" }) }));
  });
  it("offers direct Dialpad sign-in when the embedded frame is blocked", async () => {
    render(<CallSettingsPanel />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Use separate Dialpad window" }));
    expect(screen.queryByTitle("Dialpad")).toBeNull();
    expect(screen.getByRole("link", { name: "Open Dialpad" })).toHaveAttribute("href", "https://dialpad.com/app");
  });
  it("allows sign-in storage access and can reload a blocked dialer", async () => {
    render(<CallSettingsPanel />);
    const frame = screen.getByTitle("Dialpad");
    expect(frame.getAttribute("sandbox")).toContain("allow-storage-access-by-user-activation");
    expect(screen.getByRole("link", { name: "Sign in to Dialpad" })).toHaveAttribute("href", "https://dialpad.com/login");
    const data = { api: "opencti_dialpad", method: "user_authentication", payload: { user_authenticated: true } };
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://dialpad.com", data })); });
    expect(screen.getByRole("status")).toHaveTextContent("Signed in to Dialpad");
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload dialer" }));
    expect(screen.getByTitle("Dialpad")).not.toBe(frame);
    expect(screen.getByRole("status")).toHaveTextContent("Sign in using the Dialpad panel");
  });
  it("keeps native call and message controls visible even when logs fail", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("Logs unavailable"));
    render(<CallSettingsPanel />);
    expect(screen.getByTitle("Dialpad").className).not.toContain("opacity-0");
    expect(screen.getByText(/Open Messages there/)).toBeTruthy();
    expect(await screen.findByRole("alert")).toHaveTextContent("Logs unavailable");
  });
  it("only starts calls after an authentication event from its own iframe", async () => {
    render(<CallSettingsPanel />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Phone number"), "4155550199");
    const data = { api: "opencti_dialpad", method: "user_authentication", payload: { user_authenticated: true, user_id: 22 } };
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { origin: "https://dialpad.com", data })); });
    await user.click(screen.getByRole("button", { name: "Call", exact: true }));
    expect(postDialpadCti).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ method: "initiate_call" }));
    await act(async () => { window.dispatchEvent(new MessageEvent("message", { source: window, origin: "https://dialpad.com", data })); });
    await user.click(screen.getByRole("button", { name: "Call", exact: true }));
    expect(postDialpadCti).toHaveBeenCalledWith(window, expect.objectContaining({ method: "initiate_call", payload: { phone_number: "+14155550199", enable_current_tab: true } }));
  });
  it("loads captured AI details and retains SMS content when a later status has no text", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ ...payload, events: [
      { kind: "call", external_id: "99", payload: { state: "recap_summary" } },
      { kind: "sms", external_id: "55", payload: { direction: "outbound", event_timestamp: 200, message_status: "delivered" } },
      { kind: "sms", external_id: "55", payload: { direction: "outbound", event_timestamp: 100, text_content: "Interview confirmed" } },
    ] }) } as Response).mockResolvedValueOnce({ ok: true, json: async () => ({ events: [
      { kind: "call", payload: { recap_summary: "Discussed availability", recap_action_items: ["Schedule interview"] } },
      { kind: "transcript", payload: { lines: [{ name: "Alex", content: "Available Monday" }] } },
    ] }) } as Response);
    render(<CallSettingsPanel />);
    expect(await screen.findByText("Interview confirmed")).toBeTruthy();
    await userEvent.setup().click(await screen.findByRole("button", { name: "View AI log: 99" }));
    expect(await screen.findByText("Discussed availability")).toBeTruthy();
    expect(screen.getByText("Schedule interview")).toBeTruthy();
    expect(screen.getByText(/Available Monday/)).toBeTruthy();
  });
});
