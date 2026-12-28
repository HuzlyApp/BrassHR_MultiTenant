// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ClientScheduleView from "./ClientScheduleView";
import {
  DEFAULT_VIEW_ONLY_PERMISSIONS,
  FULL_ACCESS_PERMISSIONS,
} from "@/lib/facilities/client-portal-permissions";
import { easternDateString, startOfEasternDay } from "@/lib/datetime/eastern";
import type { ClientScheduleShift } from "@/lib/facilities/client-portal-data";

const todayKey = easternDateString(startOfEasternDay(new Date()));

const sampleShifts: ClientScheduleShift[] = [
  {
    id: "shift-1",
    facility_id: "fac-1",
    facility_name: "Raleigh Main Campus",
    facility_address: "1200 Oakridge Pkwy",
    department_id: "dept-1",
    department_name: "ICU",
    worker_id: "w-1",
    worker_name: "Keisha Brooks",
    worker_role: "RN",
    work_date: todayKey,
    start_time: "06:00",
    end_time: "14:00",
    title: "Registered Nurse",
    notes: null,
    status: "unconfirmed",
    confirmed_at: null,
    callout_at: null,
    callout_reason: null,
    tags: [],
    unpaid_break_minutes: 30,
    repeat_rule: null,
    client_approval_status: "pending",
    credential_ok: true,
    reliability_score: 97,
    bill_rate_per_hour: 72,
  },
];

describe("ClientScheduleView", () => {
  it("shows read-only banner and hides mutation controls in view-only mode", () => {
    render(
      <ClientScheduleView
        shifts={sampleShifts}
        attendanceLogs={[]}
        selectedFacilityId=""
        facilities={[{ id: "fac-1", name: "Raleigh Main Campus" }]}
        clientPermissions={DEFAULT_VIEW_ONLY_PERMISSIONS}
        portalRole="view_only"
      />
    );
    expect(screen.getByText(/Your account is view-only/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add shifts/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /to approve/i })).not.toBeInTheDocument();
  });

  it("shows location bands, coverage summary toggle, approval pill, and Add shifts with full access", () => {
    render(
      <ClientScheduleView
        shifts={sampleShifts}
        attendanceLogs={[]}
        selectedFacilityId=""
        facilities={[{ id: "fac-1", name: "Raleigh Main Campus", address: "1200 Oakridge Pkwy" }]}
        clientPermissions={FULL_ACCESS_PERMISSIONS}
        portalRole="admin"
        pendingApprovalsCount={1}
        onRefresh={vi.fn()}
      />
    );

    expect(screen.getByText("Raleigh Main Campus")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Add shifts/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1 to approve/i })).toBeInTheDocument();

    const coverageBtn = screen.getByRole("button", { name: "Coverage" });
    fireEvent.click(coverageBtn);
    expect(screen.getByText("Coverage summary")).toBeInTheDocument();
  });

  it("shows Who's coming credentials, Flag, and Rate buttons when enabled", () => {
    render(
      <ClientScheduleView
        shifts={sampleShifts}
        attendanceLogs={[]}
        selectedFacilityId=""
        facilities={[{ id: "fac-1", name: "Raleigh Main Campus" }]}
        clientPermissions={FULL_ACCESS_PERMISSIONS}
        portalRole="admin"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Who's coming today" }));
    expect(screen.getByText("Keisha Brooks")).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Flag/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rate Keisha Brooks/i })).toBeInTheDocument();
  });
});
