// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { WorkerProfileActivityPanel } from "./WorkerProfileActivityPanel";

describe("WorkerProfileActivityPanel", () => {
  it("renders dynamic activity rows with date and time", () => {
    const now = new Date();
    const iso = new Date(now.getTime() - 60_000).toISOString();

    render(
      <WorkerProfileActivityPanel
        workerName="Vinit Shenkeshi"
        photoUrl={null}
        logs={[
          {
            id: "1",
            action: "worker.profile.view",
            created_at: iso,
            details: { page: "Profile" },
          },
          {
            id: "2",
            action: "worker.hire_journey.view",
            created_at: iso,
            details: null,
          },
        ]}
      />
    );

    expect(screen.getByText("Viewed profile · Profile")).toBeTruthy();
    expect(screen.getByText("Viewed hire journey")).toBeTruthy();
    expect(screen.getAllByText(/·/).length).toBeGreaterThan(0);
  });

  it("shows empty state when there are no logs", () => {
    render(
      <WorkerProfileActivityPanel workerName="Worker" photoUrl={null} logs={[]} />
    );
    expect(screen.getByText("No activity yet")).toBeTruthy();
  });
});
