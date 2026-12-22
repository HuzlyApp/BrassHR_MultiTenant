// @vitest-environment happy-dom
import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ params: new URLSearchParams(), conversations: vi.fn(), support: vi.fn(), items: [] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => state.params }));
vi.mock("@/lib/admin/hooks/use-staff-module-access", () => ({ useModulePermission: () => ({ canEdit: true }) }));
vi.mock("@/lib/messaging/hooks/use-staff-conversations", () => ({ useStaffConversations: state.conversations }));
vi.mock("@/lib/messaging/hooks/use-mark-conversation-read", () => ({ useMarkConversationRead: () => vi.fn() }));
vi.mock("@/lib/messaging/useApplicantConversationsRealtime", () => ({ useApplicantConversationsRealtime: () => {} }));
vi.mock("@/lib/api/safe-fetch-json", () => ({ safeFetchJson: state.support }));
vi.mock("./CreateGroupModal", () => ({ default: () => null }));
vi.mock("@/app/admin_recruiter/tickets/support/StaffCreateSupportTicketModal", () => ({ StaffCreateSupportTicketModal: () => null }));
import AdminRecruiterMessagesClient from "./AdminRecruiterMessagesClient";
beforeEach(() => {
  state.params = new URLSearchParams();
  state.conversations.mockReset().mockReturnValue({ conversations: state.items, tenantId: null, isLoading: false, refetch: vi.fn() });
  state.support.mockReset().mockResolvedValue({ ok: true, data: { tickets: [] } });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ groups: [] }) }));
});
afterEach(() => vi.unstubAllGlobals());
describe("staff messaging active datasets", () => {
  it("does not load group or support datasets on Worker", () => {
    render(<AdminRecruiterMessagesClient />);
    expect(state.conversations).toHaveBeenCalledWith(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(state.support).not.toHaveBeenCalled();
  });
  it("starts a direct Group URL with the worker query disabled", async () => {
    state.params.set("tab", "group");
    render(<AdminRecruiterMessagesClient />);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(state.conversations.mock.calls.every(([enabled]) => enabled === false)).toBe(true);
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe("/api/admin/messages/groups");
    expect(state.support).not.toHaveBeenCalled();
  });
  it("starts Support without group reads and aborts its request on unmount", async () => {
    state.params.set("tab", "support");
    state.support.mockImplementation(() => new Promise(() => {}));
    const view = render(<AdminRecruiterMessagesClient />);
    await waitFor(() => expect(state.support).toHaveBeenCalledTimes(1));
    expect(fetch).not.toHaveBeenCalled();
    expect(state.conversations.mock.calls.every(([enabled]) => enabled === false)).toBe(true);
    const signal = state.support.mock.calls[0][1].signal as AbortSignal;
    view.unmount();
    expect(signal.aborted).toBe(true);
  });
});
