"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Bell,
  Check,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  Star,
  User,
  X,
} from "lucide-react";
import { easternDateString, easternWallClockToDate, formatEastern } from "@/lib/datetime/eastern";
import type { ClientScheduleShift } from "@/lib/facilities/client-portal-data";
import type { ClientPortalPermissions } from "@/lib/facilities/client-portal-permissions";
import type {
  ClientDepartmentOption,
  ClientNotificationItem,
  ClientPendingApprovalItem,
} from "@/lib/facilities/client-portal-scheduling";
import { shortShiftRange } from "@/lib/scheduling/schedule-coverage";
import { workerAvatarColor, workerInitials } from "@/lib/scheduling/schedule-match";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";

export type ClientModalState =
  | { kind: "add"; facilityId?: string; departmentId?: string; position?: string; workDate?: string }
  | { kind: "edit"; shift: ClientScheduleShift }
  | { kind: "cancel"; shift: ClientScheduleShift }
  | { kind: "decline"; shiftId: string; workerName: string; subtitle: string }
  | { kind: "flag"; shift: ClientScheduleShift; defaultType?: "late" | "noshow" | "early" }
  | { kind: "rate"; shift: ClientScheduleShift }
  | { kind: "dnr"; shift: ClientScheduleShift }
  | null;

const TIME_PRESETS = [
  { label: "Day · 6a–2p", value: "06:00|14:00" },
  { label: "Evening · 2p–10p", value: "14:00|22:00" },
  { label: "Night · 10p–6a", value: "22:00|06:00" },
  { label: "7a–7p (12 h)", value: "07:00|19:00" },
  { label: "7p–7a (12 h)", value: "19:00|07:00" },
  { label: "Custom", value: "custom" },
];

function hoursUntilShift(workDate: string, startTime: string): number {
  const [y, m, d] = workDate.slice(0, 10).split("-").map(Number);
  const [hh, mm] = startTime.split(":").map(Number);
  const start = easternWallClockToDate(y, m, d, hh || 0, mm || 0);
  return (start.getTime() - Date.now()) / 3_600_000;
}

export function ClientScheduleModals({
  modal,
  facilities,
  departments,
  permissions,
  onClose,
  onSuccess,
}: {
  modal: ClientModalState;
  facilities: Array<{ id: string; name: string }>;
  departments: ClientDepartmentOption[];
  permissions: ClientPortalPermissions;
  onClose: () => void;
  onSuccess: () => void;
}) {
  if (!modal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl"
      >
        {modal.kind === "add" ? (
          <AddShiftsModalBody
            initial={modal}
            facilities={facilities}
            departments={departments}
            cutoffHours={permissions.cancellationCutoffHours}
            onClose={onClose}
            onSuccess={onSuccess}
          />
        ) : modal.kind === "edit" ? (
          <EditShiftModalBody shift={modal.shift} onClose={onClose} onSuccess={onSuccess} />
        ) : modal.kind === "cancel" ? (
          <CancelShiftModalBody
            shift={modal.shift}
            permissions={permissions}
            onClose={onClose}
            onSuccess={onSuccess}
          />
        ) : modal.kind === "decline" ? (
          <DeclineModalBody modal={modal} onClose={onClose} onSuccess={onSuccess} />
        ) : modal.kind === "flag" ? (
          <FlagModalBody
            shift={modal.shift}
            defaultType={modal.defaultType}
            onClose={onClose}
            onSuccess={onSuccess}
          />
        ) : modal.kind === "rate" ? (
          <RateModalBody shift={modal.shift} onClose={onClose} onSuccess={onSuccess} />
        ) : (
          <DnrModalBody shift={modal.shift} onClose={onClose} onSuccess={onSuccess} />
        )}
      </div>
    </div>
  );
}

function ModalHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] px-5 py-4">
      <div>
        <h2 className="text-base font-bold text-[#0F172A]">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-[#64748B]">{subtitle}</p> : null}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function AddShiftsModalBody({
  initial,
  facilities,
  departments,
  cutoffHours,
  onClose,
  onSuccess,
}: {
  initial: Extract<ClientModalState, { kind: "add" }>;
  facilities: Array<{ id: string; name: string }>;
  departments: ClientDepartmentOption[];
  cutoffHours: number;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const todayStr = easternDateString(new Date());
  const [facilityId, setFacilityId] = useState(initial.facilityId || facilities[0]?.id || "");
  const facDepts = departments.filter((d) => d.facilityId === facilityId);
  const [departmentId, setDepartmentId] = useState(initial.departmentId || facDepts[0]?.id || "");
  const activeDept = facDepts.find((d) => d.id === departmentId) ?? facDepts[0];
  const positionChoices = activeDept?.positions.length
    ? activeDept.positions
    : ["Registered Nurse", "Licensed Practical Nurse", "Certified Nursing Assistant"];
  const [title, setTitle] = useState(initial.position || positionChoices[0] || "Registered Nurse");
  const [workDate, setWorkDate] = useState(
    initial.workDate && initial.workDate >= todayStr ? initial.workDate : todayStr
  );
  const [preset, setPreset] = useState("06:00|14:00");
  const [startTime, setStartTime] = useState("06:00");
  const [endTime, setEndTime] = useState("14:00");
  const [count, setCount] = useState(1);
  const [showMore, setShowMore] = useState(false);
  const [notes, setNotes] = useState("");
  const [repeatNextWeek, setRepeatNextWeek] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleFacilityChange = (nextFacId: string) => {
    setFacilityId(nextFacId);
    const nextDepts = departments.filter((d) => d.facilityId === nextFacId);
    setDepartmentId(nextDepts[0]?.id || "");
  };

  const handlePresetChange = (val: string) => {
    setPreset(val);
    if (val !== "custom") {
      const [s, e] = val.split("|");
      setStartTime(s);
      setEndTime(e);
    }
  };

  const submit = async () => {
    if (!facilityId || !title.trim() || !workDate) {
      toast.error("Select a facility, position, and date.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          facilityId,
          departmentId: departmentId || null,
          title: title.trim(),
          workDate,
          startTime,
          endTime,
          count,
          notes: notes.trim() || null,
          repeatNextWeek,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not add shifts.");
      toast.success(`${payload.count} shift${payload.count === 1 ? "" : "s"} requested · agency filling`);
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add shifts.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader title="Add shifts" subtitle="Your staffing agency will fill these requested shifts" onClose={onClose} />
      <div className="space-y-4 px-5 py-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-[#334155]">
            Location
            <select
              value={facilityId}
              onChange={(e) => handleFacilityChange(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[#334155]">
            Department
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
            >
              {facDepts.length === 0 ? <option value="">General</option> : null}
              {facDepts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[#334155]">
            Position
            <input
              list="client-position-options"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
            />
            <datalist id="client-position-options">
              {positionChoices.map((pos) => (
                <option key={pos} value={pos} />
              ))}
            </datalist>
          </label>
          <label className="text-xs font-semibold text-[#334155]">
            Date
            <input
              type="date"
              min={todayStr}
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
            />
          </label>
          <label className="text-xs font-semibold text-[#334155]">
            Time
            <select
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
            >
              {TIME_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[#334155]">
            How many
            <input
              type="number"
              min={1}
              max={6}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
            />
          </label>
        </div>

        {preset === "custom" ? (
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-[#334155]">
              Start time
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              End time
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
              />
            </label>
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className="flex w-full items-center gap-1.5 border-t border-[#F1F5F9] pt-3 text-left text-xs font-semibold text-[#334155]"
        >
          <ChevronRight className={`h-3.5 w-3.5 transition ${showMore ? "rotate-90" : ""}`} />
          <span>Add more details</span>
          {!showMore ? <span className="ml-auto font-normal text-[#64748B]">Notes, repeat</span> : null}
        </button>

        {showMore ? (
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[#334155]">
              Notes for the worker
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. report to the charge nurse on 4 West"
                className="mt-1 block w-full rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-sm font-normal"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155]">
              <input
                type="checkbox"
                checked={repeatNextWeek}
                onChange={(e) => setRepeatNextWeek(e.target.checked)}
              />
              Repeat same day next week
            </label>
          </div>
        ) : null}

        <div className="flex items-start gap-2 rounded-lg bg-[#F8FAFC] p-3 text-xs text-[#475569]">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]" />
          <span>
            Shifts appear as <b>Requested · agency filling</b> until someone is confirmed. Cancelling
            within {cutoffHours} h of start may be billed.
          </span>
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#155DFC] px-4 text-sm font-semibold text-white hover:bg-[#0F4FD8] disabled:opacity-50"
        >
          {busy ? "Adding…" : "Add shifts"}
        </button>
      </div>
    </>
  );
}

function EditShiftModalBody({
  shift,
  onClose,
  onSuccess,
}: {
  shift: ClientScheduleShift;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [startTime, setStartTime] = useState(shift.start_time.slice(0, 5));
  const [endTime, setEndTime] = useState(shift.end_time.slice(0, 5));
  const [notes, setNotes] = useState(shift.notes || "");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (startTime === endTime) {
      toast.error("End time must differ from start time.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/shifts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit",
          shiftId: shift.id,
          startTime,
          endTime,
          notes: notes.trim() || null,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not update shift.");
      toast.success("Shift updated.");
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update shift.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader
        title="Edit shift"
        subtitle={`${shift.title} · ${shift.work_date} · ${shortShiftRange(shift.start_time, shift.end_time)}`}
        onClose={onClose}
      />
      <div className="space-y-3 px-5 py-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-[#334155]">
            Start time
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm font-normal"
            />
          </label>
          <label className="text-xs font-semibold text-[#334155]">
            End time
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm font-normal"
            />
          </label>
        </div>
        <label className="block text-xs font-semibold text-[#334155]">
          Notes
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#CBD5E1] p-2.5 text-sm font-normal"
          />
        </label>
        {shift.worker_name ? (
          <div className="flex items-center gap-2 rounded-lg bg-[#EFF6FF] p-2.5 text-xs text-[#1E3A8A]">
            <Bell className="h-3.5 w-3.5 shrink-0" />
            <span>{shift.worker_name} and your staffing agency will be notified of the change.</span>
          </div>
        ) : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#155DFC] px-4 text-sm font-semibold text-white hover:bg-[#0F4FD8] disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </>
  );
}

function CancelShiftModalBody({
  shift,
  permissions,
  onClose,
  onSuccess,
}: {
  shift: ClientScheduleShift;
  permissions: ClientPortalPermissions;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const hrs = hoursUntilShift(shift.work_date, shift.start_time);
  const insideWindow = hrs < permissions.cancellationCutoffHours;
  const [reason, setReason] = useState("Census down");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/shifts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          shiftId: shift.id,
          reason,
          note: note.trim() || null,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not cancel shift.");
      toast.success("Shift cancelled.");
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel shift.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader
        title="Cancel this shift?"
        subtitle={`${shift.worker_name ? `${shift.worker_name} · ` : ""}${shift.title} · ${shift.work_date}`}
        onClose={onClose}
      />
      <div className="space-y-3 px-5 py-4">
        {insideWindow ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-3 text-xs text-[#7C2D12]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]" />
            <div>
              <b>Inside the {permissions.cancellationCutoffHours}-hour cancellation window</b>
              <p className="mt-0.5">
                This shift starts in {Math.max(0, Math.round(hrs))} h. Under your staffing agreement,
                a late cancellation may be billed
                {permissions.showBillRates && shift.bill_rate_per_hour != null
                  ? ` (up to 4 h at $${shift.bill_rate_per_hour}/h)`
                  : ""}
                .
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#64748B]">
            Starts in {Math.round(hrs)} h, outside the {permissions.cancellationCutoffHours}-hour
            window, so there is no late-cancel charge.
          </p>
        )}

        <label className="block text-xs font-semibold text-[#334155]">
          Reason
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
          >
            <option>Census down</option>
            <option>Covered internally</option>
            <option>Created by mistake</option>
            <option>Other</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-[#334155]">
          Note (optional)
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#CBD5E1] p-2.5 text-sm font-normal"
          />
        </label>
        {shift.worker_name ? (
          <p className="text-xs text-[#64748B]">{shift.worker_name} will be notified that the shift is cancelled.</p>
        ) : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Keep shift
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#B91C1C] px-4 text-sm font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
        >
          {busy ? "Cancelling…" : "Cancel shift"}
        </button>
      </div>
    </>
  );
}

function DeclineModalBody({
  modal,
  onClose,
  onSuccess,
}: {
  modal: Extract<ClientModalState, { kind: "decline" }>;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [reason, setReason] = useState("Prefer a worker who knows this unit");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "decline",
          shiftId: modal.shiftId,
          reason,
          note: note.trim() || null,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not decline assignment.");
      toast.success("Declined. Your staffing agency will propose someone else.");
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not decline assignment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader title="Decline this assignment?" subtitle={`${modal.workerName} · ${modal.subtitle}`} onClose={onClose} />
      <div className="space-y-3 px-5 py-4">
        <p className="text-xs text-[#64748B]">
          Your staffing team will propose another worker. The worker isn&apos;t told your reason.
        </p>
        <label className="block text-xs font-semibold text-[#334155]">
          Reason
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
          >
            <option>Prefer a worker who knows this unit</option>
            <option>Credential concern</option>
            <option>Past performance</option>
            <option>Other</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-[#334155]">
          Note to agency (optional)
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#CBD5E1] p-2.5 text-sm font-normal"
          />
        </label>
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Keep
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#B91C1C] px-4 text-sm font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
        >
          {busy ? "Declining…" : "Decline"}
        </button>
      </div>
    </>
  );
}

function FlagModalBody({
  shift,
  defaultType,
  onClose,
  onSuccess,
}: {
  shift: ClientScheduleShift;
  defaultType?: "late" | "noshow" | "early";
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [flagType, setFlagType] = useState<"late" | "noshow" | "early">(defaultType || "late");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "flag",
          shiftId: shift.id,
          flagType,
          note: note.trim() || null,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not send attendance flag.");
      toast.success("Attendance flagged. Your staffing agency has been notified.");
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send attendance flag.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader
        title="Flag attendance"
        subtitle={`${shift.worker_name ?? "Worker"} · ${shortShiftRange(shift.start_time, shift.end_time)} · ${shift.department_name || shift.facility_name}`}
        onClose={onClose}
      />
      <div className="space-y-3 px-5 py-4">
        <div className="space-y-2 text-sm">
          {(
            [
              ["late", "Arrived late"],
              ["noshow", "No-show"],
              ["early", "Left early"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="client-att-flag"
                checked={flagType === value}
                onChange={() => setFlagType(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        <label className="block text-xs font-semibold text-[#334155]">
          Note (optional)
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#CBD5E1] p-2.5 text-sm font-normal"
          />
        </label>
        <p className="text-xs text-[#64748B]">
          Your staffing agency is notified right away and the flag appears on the shift.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#155DFC] px-4 text-sm font-semibold text-white hover:bg-[#0F4FD8] disabled:opacity-50"
        >
          {busy ? "Sending…" : "Send flag"}
        </button>
      </div>
    </>
  );
}

function RateModalBody({
  shift,
  onClose,
  onSuccess,
}: {
  shift: ClientScheduleShift;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [rating, setRating] = useState(shift.client_rating || 0);
  const [note, setNote] = useState("");
  const [doNotReturn, setDoNotReturn] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!rating) return;
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rate",
          shiftId: shift.id,
          rating,
          note: note.trim() || null,
          doNotReturn,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not send rating.");
      toast.success(
        `Rating sent to your staffing agency${doNotReturn ? " · marked Do Not Return" : ""}.`
      );
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send rating.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader
        title={`Rate ${shift.worker_name ?? "worker"}`}
        subtitle={`${shift.title} · ${shift.work_date}`}
        onClose={onClose}
      />
      <div className="space-y-3 px-5 py-4">
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setRating(value)}
              aria-label={`${value} stars`}
              className="p-1"
            >
              <Star
                className={`h-7 w-7 ${
                  value <= rating ? "fill-[#BC8B41] text-[#BC8B41]" : "text-[#94A3B8]"
                }`}
              />
            </button>
          ))}
        </div>
        <label className="block text-xs font-semibold text-[#334155]">
          Comment for the agency (optional)
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#CBD5E1] p-2.5 text-sm font-normal"
          />
        </label>
        <label className="flex items-center gap-2 text-xs font-medium text-[#334155]">
          <input
            type="checkbox"
            checked={doNotReturn}
            onChange={(e) => setDoNotReturn(e.target.checked)}
          />
          Do not send this worker back to our locations
        </label>
        <p className="text-xs text-[#64748B]">
          Ratings go to your staffing agency only. Workers don&apos;t see individual ratings.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Cancel
        </button>
        <button
          type="button"
          disabled={!rating || busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#155DFC] px-4 text-sm font-semibold text-white hover:bg-[#0F4FD8] disabled:opacity-50"
        >
          {busy ? "Sending…" : "Send rating"}
        </button>
      </div>
    </>
  );
}

function DnrModalBody({
  shift,
  onClose,
  onSuccess,
}: {
  shift: ClientScheduleShift;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [reason, setReason] = useState("Performance");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/client-portal/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "dnr",
          shiftId: shift.id,
          reason,
          note: note.trim() || null,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not mark Do Not Return.");
      toast.success(`${shift.worker_name ?? "Worker"} won't be sent to your locations again.`);
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark Do Not Return.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ModalHeader title={`Do not return: ${shift.worker_name ?? "Worker"}?`} onClose={onClose} />
      <div className="space-y-3 px-5 py-4">
        <p className="text-xs text-[#64748B]">
          This worker won&apos;t be offered or proposed for any shift at your locations. Their future
          confirmed shifts here return to the agency to refill.
        </p>
        <label className="block text-xs font-semibold text-[#334155]">
          Reason (shared with agency only)
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1 block h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm font-normal"
          >
            <option>Performance</option>
            <option>Conduct</option>
            <option>Clinical concern</option>
            <option>Other</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-[#334155]">
          Note
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 block w-full rounded-lg border border-[#CBD5E1] p-2.5 text-sm font-normal"
          />
        </label>
      </div>
      <div className="flex justify-end gap-2 border-t border-[#F1F5F9] px-5 py-3.5">
        <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#CBD5E1] px-3.5 text-sm font-medium">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="h-9 rounded-lg bg-[#B91C1C] px-4 text-sm font-semibold text-white hover:bg-[#991B1B] disabled:opacity-50"
        >
          {busy ? "Saving…" : "Mark do not return"}
        </button>
      </div>
    </>
  );
}

export function ClientApprovalsDrawer({
  open,
  approvals,
  loading,
  canAct,
  autoApproveHours,
  showCreds,
  onClose,
  onApprove,
  onDecline,
}: {
  open: boolean;
  approvals: ClientPendingApprovalItem[];
  loading: boolean;
  canAct: boolean;
  autoApproveHours: number;
  showCreds: boolean;
  onClose: () => void;
  onApprove: (shiftIds: string[]) => Promise<void>;
  onDecline: (item: ClientPendingApprovalItem) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  if (!open) return null;
  const verifiedIds = approvals.filter((a) => a.credentialOk).map((a) => a.shiftId);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Assignments to approve"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[440px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div
          className="border-b border-white/10 px-5 py-4 text-white"
          style={{ backgroundColor: BRAND_SECONDARY }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold !text-white">Assignments to approve</h2>
              <p className="mt-0.5 text-xs text-white/75">
                Proposed workers for your shifts
                {autoApproveHours > 0 ? ` · auto-approves after ${autoApproveHours} h` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/12 text-white hover:bg-white/25"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {loading ? (
            <p className="text-sm text-[#64748B]">Loading pending approvals…</p>
          ) : approvals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] p-8 text-center text-sm text-[#64748B]">
              Nothing waiting on you.
            </div>
          ) : (
            <>
              {approvals.length > 1 && canAct ? (
                <div className="flex items-center justify-between gap-3 rounded-xl bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-semibold text-[#047857]">
                  <span>{verifiedIds.length} assignment(s) with credentials verified</span>
                  <button
                    type="button"
                    disabled={verifiedIds.length === 0 || busyId !== null}
                    onClick={async () => {
                      setBusyId("bulk");
                      try {
                        await onApprove(verifiedIds);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="rounded-lg bg-[#155DFC] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F4FD8] disabled:opacity-50"
                  >
                    Approve {verifiedIds.length}
                  </button>
                </div>
              ) : null}

              {approvals.map((item) => (
                <div key={item.shiftId} className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: workerAvatarColor(item.workerId) }}
                    >
                      {workerInitials(item.workerName)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-[#0F172A]">{item.workerName}</div>
                      <div className="truncate text-xs text-[#64748B]">
                        {item.position} · {formatEastern(item.workDate, { weekday: "short", month: "short", day: "numeric" })}{" "}
                        {shortShiftRange(item.startTime, item.endTime)} · {item.facilityName}
                        {item.departmentName ? ` · ${item.departmentName}` : ""}
                      </div>
                    </div>
                  </div>

                  {showCreds ? (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {item.credentialOk ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
                          <Check className="h-3 w-3" /> Credentials verified
                        </span>
                      ) : (
                        <>
                          {item.missingCredentials.map((c) => (
                            <span key={c} className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
                              {c} missing
                            </span>
                          ))}
                          {item.expiredCredentials.map((c) => (
                            <span key={c} className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">
                              {c} expired
                            </span>
                          ))}
                        </>
                      )}
                      {item.reliabilityScore != null ? (
                        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                          {item.reliabilityScore}% reliability
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="mt-3 flex items-center gap-2">
                    {canAct ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={async () => {
                            setBusyId(item.shiftId);
                            try {
                              await onApprove([item.shiftId]);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#155DFC] px-3 text-xs font-semibold text-white hover:bg-[#0F4FD8] disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => onDecline(item)}
                          className="inline-flex h-8 items-center rounded-lg border border-[#CBD5E1] px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
                        <Lock className="h-3 w-3" /> View only
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

export function ClientNotificationsDrawer({
  open,
  notifications,
  onClose,
  onSelectShift,
}: {
  open: boolean;
  notifications: ClientNotificationItem[];
  onClose: () => void;
  onSelectShift: (shiftId: string) => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Schedule notifications"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[420px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-[#0F172A]">Schedule notifications</h2>
            <p className="text-xs text-[#64748B]">{notifications.length} recent update(s)</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="flex-1 divide-y divide-[#F1F5F9] overflow-y-auto px-5 py-2">
          {notifications.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#64748B]">No recent schedule alerts.</p>
          ) : (
            notifications.map((n) => (
              <div key={n.id} className="flex items-start gap-3 py-3">
                <span
                  className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                    n.kind === "assign"
                      ? "bg-[#FDF6E7] text-[#7A5719]"
                      : n.kind === "callout"
                        ? "bg-[#FEF2F2] text-[#B91C1C]"
                        : "bg-[#EFF6FF] text-[#155DFC]"
                  }`}
                >
                  {n.kind === "assign" ? (
                    <User className="h-3.5 w-3.5" />
                  ) : n.kind === "callout" ? (
                    <Flag className="h-3.5 w-3.5" />
                  ) : (
                    <Bell className="h-3.5 w-3.5" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#0F172A]">{n.title}</div>
                  <div className="mt-0.5 text-xs text-[#64748B]">{n.sub}</div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectShift(n.shiftId);
                      onClose();
                    }}
                    className="mt-1.5 inline-flex items-center rounded-md border border-[#CBD5E1] px-2 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    View shift
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
