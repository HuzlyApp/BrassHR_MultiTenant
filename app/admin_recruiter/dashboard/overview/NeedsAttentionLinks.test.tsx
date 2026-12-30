// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NeedsAttentionLinks } from "./NeedsAttentionLinks";

afterEach(() => {
  cleanup();
});

describe("NeedsAttentionLinks (Home Dashboard needsWidget)", () => {
  const summary = {
    scheduleAttentionCount: 7,
    timekeepingExceptionsCount: 3,
    credentialReviewsCount: 2,
    timeOffRequestsCount: 4,
    unreadActivityCount: 5,
  };

  it("renders all five prototype Needs attention quick-link rows with expected routes and counts", () => {
    render(<NeedsAttentionLinks summary={summary} isSmb={false} />);

    const scheduleLink = screen.getByRole("link", { name: /Schedule · Needs attention/i });
    expect(scheduleLink).toHaveAttribute("href", "/admin_recruiter/calendar/shifts?open=attention");
    expect(scheduleLink).toHaveTextContent("7");

    const exceptionsLink = screen.getByRole("link", { name: /Timekeeping exceptions/i });
    expect(exceptionsLink).toHaveAttribute("href", "/admin_recruiter/attendance?exceptions=1");
    expect(exceptionsLink).toHaveTextContent("3");

    const credsLink = screen.getByRole("link", { name: /Credential reviews/i });
    expect(credsLink).toHaveAttribute(
      "href",
      "/admin_recruiter/calendar/shifts?open=attention&tab=credential_review",
    );
    expect(credsLink).toHaveTextContent("2");

    const timeOffLink = screen.getByRole("link", { name: /Time-off requests/i });
    expect(timeOffLink).toHaveAttribute("href", "/admin_recruiter/scheduling/who-is-off");
    expect(timeOffLink).toHaveTextContent("4");

    const activityLink = screen.getByRole("link", { name: /Activity/i });
    expect(activityLink).toHaveAttribute("href", "/admin_recruiter/notifications");
    expect(activityLink).toHaveTextContent("Unread updates from clients and workers");
    expect(activityLink).toHaveTextContent("5");
  });

  it("uses SMB employee wording when isSmb is true", () => {
    render(<NeedsAttentionLinks summary={summary} isSmb />);
    expect(screen.getByText("Unread updates from clients and employees")).toBeInTheDocument();
  });
});
