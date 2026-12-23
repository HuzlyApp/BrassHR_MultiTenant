// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import IntegrationsApiDocs from "./IntegrationsApiDocs";

const mocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: mocks }));

describe("API documentation view and copy", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("lists available APIs with view and copy actions", () => {
    render(<IntegrationsApiDocs />);
    expect(screen.getByText("Available APIs")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View full API POST /api/v1/jobs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy POST /api/v1/jobs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View full API GET /api/v1/applicants/search" })).toBeInTheDocument();
  });

  it("opens a modal with the full API documentation", async () => {
    render(<IntegrationsApiDocs />);
    fireEvent.click(screen.getByRole("button", { name: "View full API POST /api/v1/jobs" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("View full API — Create a job")).toBeInTheDocument();
    expect(within(dialog).getByText("Required fields")).toBeInTheDocument();
    expect(within(dialog).getByText("curl example — create open job")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Copy curl" }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalled();
    });
  });

  it("copies the curl example from the API list", async () => {
    render(<IntegrationsApiDocs />);
    fireEvent.click(screen.getByRole("button", { name: "Copy GET /api/v1/jobs/search" }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        expect.stringContaining("/api/v1/jobs/search")
      );
    });
  });
});
