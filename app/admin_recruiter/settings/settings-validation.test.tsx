// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import NotificationsSettingsPanel from "./NotificationsSettingsPanel";
import DepartmentsPanel from "./DepartmentsPanel";
import { createDefaultNotificationSettings } from "@/lib/notifications/settings-catalog";
const mocks = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: mocks }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/staff-auth-headers", () => ({ staffFetchInit: async (headers: HeadersInit) => ({ headers }) }));
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (_url, options) => ({ ok: true, json: async () => ({ settings: options?.body ? JSON.parse(options.body) : createDefaultNotificationSettings() }) })));
});
describe("notification validation", () => {
  it("rejects equal quiet-hour boundaries without saving", async () => {
    render(<NotificationsSettingsPanel />);
    fireEvent.click(await screen.findByRole("tab", { name: /Push Notifications/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Enable quiet hours" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "08:00" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "08:00" } });
    expect(screen.getByRole("alert")).toHaveTextContent("different start and end times");
    expect(screen.getByLabelText("From")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("To")).toHaveAttribute("aria-describedby", "quiet-hours-error");
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(mocks.error).toHaveBeenCalledWith("Quiet hours must have different start and end times.");
    expect(vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method === "PUT")).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "09:00" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("allows overnight quiet hours", async () => {
    render(<NotificationsSettingsPanel />);
    fireEvent.click(await screen.findByRole("tab", { name: /Push Notifications/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Enable quiet hours" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledWith("Notification preferences saved"));
    const save = vi.mocked(fetch).mock.calls.find(([, options]) => options?.method === "PUT");
    expect(JSON.parse(save![1]!.body as string)).toMatchObject({ quietHoursEnabled: true, quietHoursFrom: "22:00", quietHoursTo: "07:00" });
  });
});
describe("department deletion", () => {
  it.each([false, true])("only deletes after confirmation = %s", async (confirmed) => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ departments: [{ id: "dept", name: "Nursing", isActive: true, jobCount: 0, candidateCount: 0 }] }) });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(confirmed));
    render(<DepartmentsPanel />);
    fireEvent.click(await screen.findByRole("button", { name: "Actions for Nursing" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(window.confirm).toHaveBeenCalledWith('Delete department "Nursing"? This cannot be undone.');
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, options]) => options?.method === "DELETE")).toHaveLength(confirmed ? 1 : 0));
  });
});
