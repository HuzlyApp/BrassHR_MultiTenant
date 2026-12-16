// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import FirmaIntegrationPanel from "@/app/admin_recruiter/account/components/FirmaIntegrationPanel";

vi.mock("@/app/admin_recruiter/hooks/useAccountData", () => ({
  useAccountData: () => ({
    organization: { id: "tenant-a", name: "New Co" },
    loading: false,
    error: null,
  }),
}));

describe("FirmaIntegrationPanel", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("shows a connected status for the shared fallback without exposing workspace ids", async () => {
    global.fetch = vi.fn(async () =>
      Response.json({
        firma_workspace_id: null,
        effective_workspace_id: "workspace_global_test",
        env_fallback_workspace_id: "workspace_global_test",
        source: "env",
      })
    ) as typeof fetch;

    const { container } = render(<FirmaIntegrationPanel />);

    await waitFor(() => {
      expect(screen.getByText(/Connected \(shared platform workspace\)/)).toBeInTheDocument();
    });

    expect(container.innerHTML).not.toContain("workspace_global_test");
    expect(screen.queryByText(/No e-signature workspace is configured/i)).not.toBeInTheDocument();
  });

  it("shows Connected for the organization workspace and hides its id", async () => {
    global.fetch = vi.fn(async () =>
      Response.json({
        firma_workspace_id: "ws_tenant_123",
        effective_workspace_id: "ws_tenant_123",
        env_fallback_workspace_id: null,
        source: "tenant",
      })
    ) as typeof fetch;

    const { container } = render(<FirmaIntegrationPanel />);

    await waitFor(() => {
      expect(screen.getByText("Connected")).toBeInTheDocument();
    });
    expect(container.innerHTML).not.toContain("ws_tenant_123");
  });

  it("shows the working shared connection instead of a stale provisioning error (BUG-548)", async () => {
    global.fetch = vi.fn(async () =>
      Response.json({
        firma_workspace_id: null,
        effective_workspace_id: "ws_fallback_9",
        env_fallback_workspace_id: "ws_fallback_9",
        source: "env",
        firma_workspace_provisioning_status: "failed",
        firma_workspace_provisioning_error:
          "Firma returned workspace ws_new_1 but it is not visible on GET /workspaces",
      })
    ) as typeof fetch;

    const { container } = render(<FirmaIntegrationPanel />);

    await waitFor(() => {
      expect(screen.getByText("Connected (shared platform workspace)")).toBeInTheDocument();
    });
    expect(container.innerHTML).not.toContain("ws_new_1");
    expect(container.innerHTML).not.toContain("GET /workspaces");
    expect(container.innerHTML).not.toContain("ws_fallback_9");
    expect(screen.queryByText("Unable to create the e-signature workspace.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create E-Signature Workspace" })).toBeNull();
  });

  it("warns when neither tenant workspace nor env fallback is configured", async () => {
    global.fetch = vi.fn(async () =>
      Response.json({
        firma_workspace_id: null,
        effective_workspace_id: null,
        env_fallback_workspace_id: null,
        source: null,
      })
    ) as typeof fetch;

    render(<FirmaIntegrationPanel />);

    await waitFor(() => {
      expect(screen.getByText(/No e-signature workspace is configured/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Not connected/)).toBeInTheDocument();
  });
});

it("still shows a safe recovery message when no workspace is connected", async () => {
  global.fetch = vi.fn(async () => Response.json({ firma_workspace_id: null, effective_workspace_id: null, source: null, firma_workspace_provisioning_status: "failed", firma_workspace_provisioning_error: "Firma ws_private GET /workspaces failed" })) as typeof fetch;
  const { container } = render(<FirmaIntegrationPanel />);
  expect(await screen.findByText("Unable to create the e-signature workspace.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Create.*workspace/i })).toBeInTheDocument();
  expect(container.innerHTML).not.toContain("ws_private"); expect(container.innerHTML).not.toContain("GET /workspaces");
});
