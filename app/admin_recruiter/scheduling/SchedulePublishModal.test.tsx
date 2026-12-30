// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SchedulePublishModal } from "./SchedulePublishModal";

const review = {
  changes: [
    {
      id: "c1",
      shiftId: "s1",
      changeType: "assigned",
      title: "Assigned Devon Brooks to RN shift",
      subtitle: "Raleigh Main Campus · Fri Dec 11 · 7a–3p",
      workDate: "2026-12-11",
      facilityId: "loc-1",
      facilityName: "Raleigh Main Campus",
      departmentId: "dep-1",
      departmentName: "ICU",
      notifyCount: 1,
      notifyWorkerIds: ["w1"],
      synthetic: false,
    },
    {
      id: "c2",
      shiftId: "s2",
      changeType: "added",
      title: "Offered CNA shift to 3 workers",
      subtitle: "Garner Care Center · Fri Dec 11 · 3p–11p",
      workDate: "2026-12-11",
      facilityId: "loc-2",
      facilityName: "Garner Care Center",
      departmentId: "dep-2",
      departmentName: "Med Surg",
      notifyCount: 0,
      notifyWorkerIds: [],
      synthetic: false,
    },
  ],
  locations: [
    { id: "loc-1", name: "Raleigh Main Campus", count: 1 },
    { id: "loc-2", name: "Garner Care Center", count: 1 },
  ],
  departments: [
    { id: "dep-1", name: "ICU", count: 1 },
    { id: "dep-2", name: "Med Surg", count: 1 },
  ],
  days: [{ date: "2026-12-11", label: "Fri Dec 11", count: 2 }],
};

describe("SchedulePublishModal", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes("/api/admin/scheduling/changes") && (!init || init.method !== "POST")) {
          return { ok: true, json: async () => review };
        }
        return {
          ok: true,
          json: async () => ({ changeCount: 1, peopleNotified: 1, delivery: { email: { sent: 1 }, sms: { sent: 0 }, push: { sent: 1 } } }),
        };
      })
    );
  });

  it("loads unpublished changes, scopes the list, and publishes the selected channels", async () => {
    const onPublished = vi.fn();
    render(<SchedulePublishModal start="2026-12-07" end="2026-12-13" onClose={() => undefined} onPublished={onPublished} />);

    expect(await screen.findByRole("heading", { name: "Review & publish" })).toBeInTheDocument();
    expect(screen.getByText("Assigned Devon Brooks to RN shift")).toBeInTheDocument();
    expect(screen.getByText("0 of 2 selected · 0 workers will be notified")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Select Assigned Devon Brooks to RN shift" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Offered CNA shift to 3 workers" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Assigned Devon Brooks to RN shift" }).className).toContain("rounded-[4px]");

    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("2 of 2 selected · 1 worker will be notified")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Deselect all" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Deselect all" }));
    expect(screen.getByText("0 of 2 selected · 0 workers will be notified")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Select Assigned Devon Brooks to RN shift" }));
    expect(screen.getByText("1 of 2 selected · 1 worker will be notified")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Offered CNA shift to 3 workers" }));
    expect(screen.getByText("2 of 2 selected · 1 worker will be notified")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Publish scope" }));
    fireEvent.click(await screen.findByRole("option", { name: "Location: Raleigh Main Campus (1)" }));
    expect(screen.getByText("1 of 2 selected · 1 worker will be notified")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "SMS" }));
    fireEvent.click(screen.getByRole("button", { name: /Publish 1/ }));

    await waitFor(() => expect(onPublished).toHaveBeenCalled());
    const post = vi.mocked(fetch).mock.calls.find((call) => (call[1] as RequestInit | undefined)?.method === "POST");
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({
      scope: "location",
      scopeValue: "loc-1",
      changeIds: ["c1"],
      notifyPush: true,
      notifySms: true,
      notifyEmail: true,
    });
  });
});
