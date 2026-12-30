// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkerAvailabilityPanel } from "./WorkerAvailabilityPanel";

vi.mock("./ApplicantPortalProvider", () => {
  const authHeaders = async () => ({});
  return { useApplicantPortal: () => ({ authHeaders }) };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps weekly edits separate from one-off dates until explicitly saved", async () => {
  const request = vi.fn<
    (url: string, options: RequestInit) => Promise<Response>
  >(async () => Response.json({ days: [] }));
  vi.stubGlobal("fetch", request);
  render(<WorkerAvailabilityPanel onTimeOff={vi.fn()} />);
  const slot = await screen.findByRole("button", { name: "Monday overnight" });
  fireEvent.click(slot);
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: "2030-01-02" },
  });
  fireEvent.click(screen.getByText("Add unavailable date"));
  await screen.findByText("Remove");
  const body = (i: number) => JSON.parse(String(request.mock.calls[i][1].body));
  expect(body(1).days[1].overnight).toBe(true);
  expect(slot).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByText("Discard changes"));
  expect(slot).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(slot);
  fireEvent.click(screen.getByText("Save availability"));
  await waitFor(() => expect(screen.getByText("Saved")).toBeInTheDocument());
  expect(body(2).days[1].overnight).toBe(false);
  expect(body(2).unavailableDates[0].date).toBe("2030-01-02");
});
