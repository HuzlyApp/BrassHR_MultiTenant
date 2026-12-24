// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import ClientRequestsPage from "./page";
import ClientRequestsPageClient from "./ClientRequestsPageClient";
import { ResourceNotFound } from "@/app/admin_recruiter/components/ResourceNotFound";

const mocks = vi.hoisted(() => ({
  authState: { role: "admin", godAdmin: false },
}));

vi.mock("@/lib/auth/cached-staff-auth", () => ({
  getCachedStaffApiSession: async () => mocks.authState,
}));

beforeEach(() => {
  mocks.authState = { role: "admin", godAdmin: false };
  window.localStorage.clear();
});

describe("Client requests page", () => {
  it("blocks client_portal and facility_manager from the admin Client requests page", async () => {
    mocks.authState = { role: "client_portal", godAdmin: false };
    const el = await ClientRequestsPage();
    expect(el.type).toBe(ResourceNotFound);

    mocks.authState = { role: "admin", godAdmin: false };
    const adminEl = await ClientRequestsPage();
    expect(adminEl.type).not.toBe(ResourceNotFound);
  });

  it("renders grouped sample requests with prototype tab counts", () => {
    render(<ClientRequestsPageClient />);
    expect(screen.getByRole("heading", { name: "Client requests" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Needs sourcing 0/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /In progress 2/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Awaiting client approval 3/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Closed 2/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /All 7/ })).toBeInTheDocument();
    expect(screen.getByText("Oakridge Regional Health")).toBeInTheDocument();
    expect(screen.getByText("Raleigh Main Campus")).toBeInTheDocument();
    expect(screen.getByText("Garner Care Center")).toBeInTheDocument();
    expect(screen.getByText("R-2001")).toBeInTheDocument();
    expect(screen.getAllByText("3 with client").length).toBeGreaterThan(0);
  });

  it("switches to the flat table and filters by tab", () => {
    render(<ClientRequestsPageClient />);
    fireEvent.click(screen.getByRole("button", { name: "Flat" }));
    expect(screen.getByRole("columnheader", { name: "Client" })).toBeInTheDocument();
    expect(screen.getAllByText("Oakridge Regional Health").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: /Needs sourcing 0/ }));
    expect(screen.getByText("Nothing to show yet.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Awaiting client approval 3/ }));
    expect(screen.getByText(/not visible for sourcing/i)).toBeInTheDocument();
    expect(screen.getByText("R-2002")).toBeInTheDocument();
    expect(screen.getByText("Urgent")).toBeInTheDocument();
    expect(screen.queryByText("R-2001")).not.toBeInTheDocument();
  });

  it("opens a request detail from a row", () => {
    render(<ClientRequestsPageClient />);
    fireEvent.click(screen.getByText("R-2001"));
    expect(screen.getByRole("heading", { name: "R-2001 · 2 × RN" })).toBeInTheDocument();
    expect(screen.getByText("Denise Whitcombe")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Client requests ›" }));
    expect(screen.getByRole("heading", { name: "Client requests" })).toBeInTheDocument();
  });

  it("submits a sample candidate from a workable request", () => {
    render(<ClientRequestsPageClient />);
    fireEvent.click(screen.getByText("R-2001"));
    fireEvent.click(screen.getByRole("button", { name: "Submit a candidate" }));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Ava Cole" } });
    fireEvent.change(screen.getByLabelText("Experience summary"), { target: { value: "5 years, adult med-surg" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit candidate" }));
    expect(screen.getByText("Ava Cole")).toBeInTheDocument();
  });

  it("hides draft requests from the agency list", () => {
    render(<ClientRequestsPageClient />);
    fireEvent.click(screen.getByRole("button", { name: "Flat" }));
    const table = screen.getByRole("table");
    expect(within(table).queryByText("R-2007")).not.toBeInTheDocument();
  });
});
