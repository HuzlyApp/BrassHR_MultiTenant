// @vitest-environment happy-dom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkerTaskboardClient } from "./WorkerTaskboardClient";

describe("WorkerTaskboardClient", () => {
  it("renders correct action labels based on task status", () => {
    render(<WorkerTaskboardClient />);

    // Row for T01 (in_progress)
    const rowT01 = screen.getByText("T01").closest("tr")!;
    expect(within(rowT01).getByRole("button", { name: /progress/i })).toBeInTheDocument();

    // Row for T03 (pending)
    const rowT03 = screen.getByText("T03").closest("tr")!;
    expect(within(rowT03).getByRole("button", { name: /start task/i })).toBeInTheDocument();

    // Row for T04 (completed)
    const rowT04 = screen.getByText("T04").closest("tr")!;
    const completedAction = within(rowT04).getByRole("button", { name: /completed/i });
    expect(completedAction).toBeInTheDocument();
    expect(completedAction).toBeDisabled();
  });
});
