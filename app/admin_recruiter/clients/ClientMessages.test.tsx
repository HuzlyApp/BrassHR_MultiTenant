// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ClientMessages from "./ClientMessages";
vi.mock("@/lib/staff-auth-headers", () => ({
  staffFetchInit: async (headers: HeadersInit) => ({ headers }),
}));
const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({
      messages: [
        {
          id: "m",
          body: "Client request",
          channel: "chat",
          direction: "inbound",
          created_at: "2026-12-02T12:00Z",
        },
      ],
    }),
  });
  vi.stubGlobal("fetch", fetchMock);
});
it("shows client conversation and sends a chat message", async () => {
  render(<ClientMessages clientId="client" />);
  await screen.findByText("Client request");
  fireEvent.change(screen.getByLabelText("Message"), {
    target: { value: "Reply" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/clients/client/messages",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ channel: "chat", body: "Reply" }),
      }),
    ),
  );
});
it("allows email selection", async () => {
  render(<ClientMessages clientId="client" />);
  await screen.findByText("Client request");
  fireEvent.change(screen.getByLabelText("Message channel"), {
    target: { value: "email" },
  });
  fireEvent.change(screen.getByLabelText("Message"), {
    target: { value: "Email reply" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        body: JSON.stringify({ channel: "email", body: "Email reply" }),
      }),
    ),
  );
});
it("preserves a draft when sending fails", async () => {
  render(<ClientMessages clientId="client" />);
  await screen.findByText("Client request");
  fetchMock.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ error: "Could not send" }),
  });
  fireEvent.change(screen.getByLabelText("Message"), {
    target: { value: "Keep this draft" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not send");
  expect(screen.getByLabelText("Message")).toHaveValue("Keep this draft");
});
