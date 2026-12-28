// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ScheduleAddTimeOffModal } from "./ScheduleAddTimeOffModal";
import type { EmployeeScheduleEmployee, EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";

const employees: EmployeeScheduleEmployee[] = [
  { id: "w1", profileId: "p1", name: "Keisha Brooks", jobRole: "RN", jobId: null },
  { id: "w2", profileId: "p2", name: "Devon Brooks", jobRole: "RN", jobId: null },
];

const shifts: EmployeeScheduleShift[] = [
  {
    id: "sh-1",
    workerId: "w1",
    workDate: "2026-12-11",
    startTime: "14:00",
    endTime: "22:00",
    title: "RN",
    facilityId: "fac-1",
    facility: "Raleigh Main Campus",
    departmentId: null,
    department: null,
    ratePerHour: 48,
    notes: null,
    status: "confirmed",
  },
];

describe("ScheduleAddTimeOffModal", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows live conflicting shift warning, toggles partial-day time, and posts to /api/admin/scheduling/time-off", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/admin/scheduling/time-off?") && (!init || init.method !== "POST")) {
        return {
          ok: true,
          json: async () => ({ workerName: "Keisha Brooks", conflictCount: 1, shifts: [] }),
        } as Response;
      }
      if (url === "/api/admin/scheduling/time-off" && init?.method === "POST") {
        return {
          ok: true,
          json: async () => ({
            timeOff: {
              id: "to-1",
              workerId: "p1",
              offType: "Vacation",
              startDate: "2026-12-11",
              endDate: "2026-12-11",
              allDay: false,
              startTime: "13:00",
              endTime: "17:00",
              notes: "Family trip",
            },
            workerName: "Keisha Brooks",
            releasedCount: 1,
            releasedShiftIds: ["sh-1"],
          }),
        } as Response;
      }
      return { ok: false, json: async () => ({}) } as Response;
    });

    const onSaved = vi.fn();
    const onClose = vi.fn();

    render(
      <ScheduleAddTimeOffModal
        employees={employees}
        shifts={shifts}
        initialWorkerId="w1"
        initialDate="2026-12-11"
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Add time off" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Worker" })).toHaveTextContent("Keisha Brooks");
    expect(screen.getByLabelText("Job role")).toHaveValue("RN");
    expect(screen.getByLabelText("Job role")).toHaveAttribute("readonly");
    expect(await screen.findByText(/has/i)).toBeInTheDocument();
    expect(screen.getByText(/1 assigned shift/)).toBeInTheDocument();

    // Select Type via custom SettingsSelect
    fireEvent.click(screen.getByRole("button", { name: "Type" }));
    fireEvent.click(screen.getByRole("option", { name: "Sick Leave" }));
    fireEvent.click(screen.getByRole("button", { name: "Type" }));
    fireEvent.click(screen.getByRole("option", { name: "Vacation" }));

    // Uncheck All day and pick 13:00 - 17:00
    fireEvent.click(screen.getByRole("checkbox", { name: "All day" }));
    fireEvent.click(screen.getByRole("button", { name: "From time" }));
    fireEvent.click(screen.getByRole("option", { name: "1:00 PM" }));
    fireEvent.click(screen.getByRole("button", { name: "To time" }));
    fireEvent.click(screen.getByRole("option", { name: "5:00 PM" }));
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "Family trip" } });

    fireEvent.click(screen.getByRole("button", { name: "Add time off" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ releasedCount: 1, workerName: "Keisha Brooks" }));

    const postCall = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(postCall).toBeTruthy();
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
      workerId: "w1",
      offType: "Vacation",
      startDate: "2026-12-11",
      endDate: "2026-12-11",
      allDay: false,
      startTime: "13:00",
      endTime: "17:00",
      notes: "Family trip",
    });
  });

  it("blocks submit when partial end time is not after start time", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ conflictCount: 0, shifts: [] }),
    } as Response);

    render(
      <ScheduleAddTimeOffModal
        employees={employees}
        isSmb
        initialDate="2026-12-11"
        onClose={() => undefined}
        onSaved={() => undefined}
      />,
    );

    expect(screen.getByRole("button", { name: "Employee" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Job role")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Employee" }));
    expect(screen.getByRole("option", { name: "Keisha Brooks" })).toBeInTheDocument();
    expect(screen.queryByText(/Keisha Brooks · RN/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Keisha Brooks" }));
    expect(screen.getByLabelText("Job role")).toHaveValue("RN");
    expect(screen.getByLabelText("Job role")).toHaveAttribute("readonly");

    fireEvent.click(screen.getByRole("checkbox", { name: "All day" }));
    fireEvent.click(screen.getByRole("button", { name: "From time" }));
    fireEvent.click(screen.getByRole("option", { name: "3:00 PM" }));
    fireEvent.click(screen.getByRole("button", { name: "To time" }));
    fireEvent.click(screen.getByRole("option", { name: "2:00 PM" }));

    expect(screen.getByText("End time must be after start time.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add time off" })).toBeDisabled();
  });
});
