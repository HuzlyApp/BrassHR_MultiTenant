// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Panel from "./IntegrationsSettingsPanel";
const mocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: mocks }));
vi.mock("./IntegrationsApiDocs", () => ({ default: () => null }));
vi.mock("./integration-icons", () => ({ IntegrationBrandIcon: () => null }));

const activeKey = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Grok bot",
  keyPrefix: "bhr_in_CxpcG",
  scopes: ["inbound"],
  lastUsedAt: null,
  revokedAt: null,
  createdAt: "2026-11-11T15:18:00.000Z",
};

async function openApiDocsTab() {
  render(<Panel />);
  fireEvent.click(screen.getByRole("tab", { name: "Brass HR API Documentation" }));
  await waitFor(() => {
    expect(screen.getByText("Grok bot")).toBeInTheDocument();
  });
}

describe("integration connection truthfulness", () => {
  it("wraps all category labels rather than clipping a single scrolling row (BUG-148)", () => {
    render(<Panel />);
    const tabs = screen.getByRole("tablist", {name: "Integration categories"});
    expect(tabs).toHaveClass("flex-wrap");
    for (const tab of within(tabs).getAllByRole("tab")) {
      expect(tab).toHaveClass("whitespace-normal", "max-w-full");
      expect(tab).not.toHaveClass("whitespace-nowrap");
    }
  });
  it("does not show seeded providers as connected or offer a simulated connection", () => {
    render(<Panel />);
    expect(screen.getByText(/0 of \d+ connected/)).toBeInTheDocument();
    const quickbooks = screen.getByText("Quickbooks").closest("article")!;
    expect(within(quickbooks).getByRole("button", { name: "Not available yet" })).toBeDisabled();
    expect(screen.queryByText("Active")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manage API access" })).toBeEnabled();
  });
  it("does not expose editable webhook settings when delivery is unavailable", () => {
    render(<Panel />);
    expect(screen.getByText(/Webhook delivery is not available yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save Changes" })).not.toBeInTheDocument();
  });
});

describe("API key view and copy", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/admin/integrations/api-keys")) {
          return {
            ok: true,
            json: async () => ({ keys: [activeKey] }),
          };
        }
        throw new Error(`Unexpected fetch: ${url}`);
      })
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("opens a view modal for an existing key and explains that the secret cannot be shown again", async () => {
    await openApiDocsTab();
    fireEvent.click(screen.getByRole("button", { name: "View Grok bot" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("View API key")).toBeInTheDocument();
    expect(within(dialog).getByText("bhr_in_CxpcG…")).toBeInTheDocument();
    expect(within(dialog).getByText(/cannot be displayed or copied later/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Copy" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Create replacement key" })).toBeEnabled();
  });

  it("opens the view modal from Copy when the original secret is no longer available", async () => {
    await openApiDocsTab();
    fireEvent.click(screen.getByRole("button", { name: "Copy Grok bot" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  });

  it("shows and copies the full key immediately after it is created", async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === "/api/admin/integrations/api-keys" && (!init || init.method === undefined || init.method === "GET")) {
        return {
          ok: true,
          json: async () => ({ keys: [activeKey] }),
        } as Response;
      }
      if (url === "/api/admin/integrations/api-keys" && init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            key: {
              id: "22222222-2222-4222-8222-222222222222",
              name: "Payroll sync",
              keyPrefix: "bhr_in_newke",
              scopes: ["inbound"],
              createdAt: "2026-12-23T06:00:00.000Z",
              apiKey: "bhr_in_newkeysecretvalue1234567890",
            },
          }),
        } as Response;
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    await openApiDocsTab();
    fireEvent.change(screen.getByPlaceholderText("e.g. iLabor production"), {
      target: { value: "Payroll sync" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create API key" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("API key created")).toBeInTheDocument();
    expect(within(dialog).getByText("bhr_in_newkeysecretvalue1234567890")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy" }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("bhr_in_newkeysecretvalue1234567890");
    });
  });
});
