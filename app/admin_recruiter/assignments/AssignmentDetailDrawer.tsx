"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { Calendar, Clock, Edit3, ExternalLink, Repeat, X } from "lucide-react";
import {
  addIsoDays,
  formatAssignmentDateRange,
  formatShortDate,
  SHIFT_PATTERN_OPTIONS,
  SMB_ASSIGNMENT_SOURCES,
  STAFFING_ASSIGNMENT_SOURCES,
  todayEasternIso,
} from "@/lib/assignments/status";
import type {
  AssignmentDisplayStatus,
  AssignmentRecord,
  AssignmentsMetadataPayload,
} from "@/lib/assignments/types";

type Props = {
  assignment: AssignmentRecord | null;
  edition: "staffing" | "smb";
  metadata: AssignmentsMetadataPayload;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: () => void | Promise<void>;
  onRedeploy: (assignment: AssignmentRecord) => void;
  onOpenBecomingAvailable: () => void;
};

export function statusBadgeStyle(status: AssignmentDisplayStatus): string {
  switch (status) {
    case "Active":
      return "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]";
    case "Starting soon":
      return "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]";
    case "Ending soon":
      return "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]";
    default:
      return "bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]";
  }
}

export default function AssignmentDetailDrawer({
  assignment,
  edition,
  metadata,
  canEdit,
  onClose,
  onUpdated,
  onRedeploy,
  onOpenBecomingAvailable,
}: Props) {
  const isSmb = edition === "smb";
  const today = useMemo(() => todayEasternIso(), []);
  const sourceOptions = isSmb ? SMB_ASSIGNMENT_SOURCES : STAFFING_ASSIGNMENT_SOURCES;

  const [extendDate, setExtendDate] = useState("");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDeptId, setEditDeptId] = useState("");
  const [editPosition, setEditPosition] = useState("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editShiftPattern, setEditShiftPattern] = useState("");
  const [editSource, setEditSource] = useState("");
  const [editPayRate, setEditPayRate] = useState("");
  const [editBillRate, setEditBillRate] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!assignment) return;
    setExtendDate(
      assignment.endDate ? addIsoDays(assignment.endDate, 28) : addIsoDays(today, 90)
    );
    setConfirmEnd(false);
    setEditing(false);
    setEditDeptId(assignment.departmentId || "");
    setEditPosition(assignment.position || "");
    setEditStartDate(assignment.startDate || "");
    setEditEndDate(assignment.endDate || "");
    setEditShiftPattern(assignment.shiftPattern || SHIFT_PATTERN_OPTIONS[0]);
    setEditSource(assignment.source || sourceOptions[0]);
    setEditPayRate(assignment.payRate != null ? String(assignment.payRate) : "");
    setEditBillRate(assignment.billRate != null ? String(assignment.billRate) : "");
    setEditNotes(assignment.notes || "");
    setError(null);
  }, [assignment, today, sourceOptions]);

  useEffect(() => {
    if (!assignment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [assignment, onClose]);

  if (!assignment) return null;

  const isEnded = assignment.displayStatus === "Ended";

  async function runAction(payload: Record<string, unknown>, successMsg: string) {
    if (!assignment) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/assignments/${encodeURIComponent(assignment.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not update assignment.");
      toast.success(successMsg);
      setEditing(false);
      setConfirmEnd(false);
      await onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update assignment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-60 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Assignment details for ${assignment.workerName}`}
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col bg-white shadow-[-16px_0_40px_rgba(15,23,42,0.16)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-lg font-semibold text-[#0F172A]">
                {assignment.workerName}
              </h2>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeStyle(assignment.displayStatus)}`}
              >
                {assignment.displayStatus}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
              {[
                !isSmb ? assignment.clientName : null,
                assignment.facilityName,
                assignment.departmentName,
                assignment.position,
              ]
                .filter(Boolean)
                .join(" › ")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assignment drawer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
            <div className="flex items-center gap-2 text-sm text-[#334155]">
              <Calendar className="h-4 w-4 text-[color:var(--brand-primary)]" />
              <span className="font-medium">
                {formatAssignmentDateRange(assignment.startDate, assignment.endDate)}
              </span>
            </div>
            <Link
              href={`/admin_recruiter/new/profile/${encodeURIComponent(assignment.workerId)}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--brand-primary)] hover:underline"
            >
              View profile
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          {!editing ? (
            <div className="divide-y divide-[#F1F5F9] rounded-xl border border-[#E2E8F0] bg-white">
              <div className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="text-[#64748B]">Department</span>
                <span className="font-medium text-[#0F172A]">{assignment.departmentName || "—"}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="text-[#64748B]">Position</span>
                <span className="font-medium text-[#0F172A]">{assignment.position || "—"}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="text-[#64748B]">Shift pattern</span>
                <span className="font-medium text-[#0F172A]">{assignment.shiftPattern || "—"}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="text-[#64748B]">Source</span>
                <span className="font-medium text-[#0F172A]">{assignment.source}</span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="text-[#64748B]">Start date</span>
                <span className="font-medium text-[#0F172A]">
                  {assignment.startDate ? formatShortDate(assignment.startDate) : formatShortDate(assignment.assignedAt)}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="text-[#64748B]">End date</span>
                <span className="font-medium text-[#0F172A]">
                  {assignment.endDate ? formatShortDate(assignment.endDate) : "Ongoing"}
                </span>
              </div>
              {assignment.payRate != null ? (
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-[#64748B]">Pay rate</span>
                  <span className="font-medium text-[#0F172A]">${assignment.payRate.toFixed(2)}/hr</span>
                </div>
              ) : null}
              {!isSmb && assignment.billRate != null ? (
                <div className="flex items-center justify-between px-4 py-3 text-sm">
                  <span className="text-[#64748B]">Bill rate</span>
                  <span className="font-medium text-[#0F172A]">${assignment.billRate.toFixed(2)}/hr</span>
                </div>
              ) : null}
              {assignment.notes ? (
                <div className="px-4 py-3 text-sm">
                  <div className="text-xs font-medium text-[#64748B]">Notes</div>
                  <p className="mt-1 text-[#0F172A]">{assignment.notes}</p>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="text-sm font-semibold text-[#0F172A]">Edit Assignment Details</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#334155]">
                  Department
                  <select
                    value={editDeptId}
                    onChange={(e) => setEditDeptId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  >
                    <option value="">None</option>
                    {metadata.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-[#334155]">
                  Position
                  <input
                    type="text"
                    value={editPosition}
                    onChange={(e) => setEditPosition(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#334155]">
                  Start date
                  <input
                    type="date"
                    value={editStartDate}
                    onChange={(e) => setEditStartDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  />
                </label>
                <label className="block text-xs font-medium text-[#334155]">
                  End date
                  <input
                    type="date"
                    value={editEndDate}
                    onChange={(e) => setEditEndDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[#334155]">
                  Shift pattern
                  <select
                    value={editShiftPattern}
                    onChange={(e) => setEditShiftPattern(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  >
                    {SHIFT_PATTERN_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-[#334155]">
                  Source
                  <select
                    value={editSource}
                    onChange={(e) => setEditSource(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  >
                    {sourceOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className={`grid grid-cols-1 gap-3 ${isSmb ? "" : "sm:grid-cols-2"}`}>
                <label className="block text-xs font-medium text-[#334155]">
                  Pay rate ($/hr)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editPayRate}
                    onChange={(e) => setEditPayRate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  />
                </label>
                {isSmb ? null : (
                  <label className="block text-xs font-medium text-[#334155]">
                    Bill rate ($/hr)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={editBillRate}
                      onChange={(e) => setEditBillRate(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                    />
                  </label>
                )}
              </div>
              <label className="block text-xs font-medium text-[#334155]">
                Notes
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEditing(false)}
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      {
                        action: "update",
                        departmentId: editDeptId || null,
                        position: editPosition.trim() || undefined,
                        startDate: editStartDate || null,
                        endDate: editEndDate || null,
                        shiftPattern: editShiftPattern || null,
                        source: editSource || null,
                        payRate: editPayRate !== "" ? Number(editPayRate) : null,
                        billRate: !isSmb && editBillRate !== "" ? Number(editBillRate) : null,
                        notes: editNotes.trim() || null,
                      },
                      "Assignment updated."
                    )
                  }
                  className="h-9 rounded-lg bg-[color:var(--brand-primary)] px-4 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {busy ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>
          )}

          {/* Lifecycle Controls */}
          {canEdit && !isEnded && !editing ? (
            <div className="space-y-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="flex flex-wrap items-end gap-2.5">
                <label className="min-w-[160px] flex-1 text-xs font-medium text-[#334155]">
                  New end date
                  <input
                    type="date"
                    value={extendDate}
                    min={assignment.startDate || undefined}
                    onChange={(e) => setExtendDate(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-sm text-[#0F172A]"
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !extendDate}
                  onClick={() =>
                    void runAction(
                      { action: "extend", endDate: extendDate },
                      `Assignment extended through ${formatShortDate(extendDate)}.`
                    )
                  }
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50"
                >
                  Extend
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setEditing(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  Edit details
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRedeploy(assignment)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-3.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Repeat className="h-3.5 w-3.5" />
                  Redeploy…
                </button>

                {!confirmEnd ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmEnd(true)}
                    className="ml-auto inline-flex h-9 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    End today
                  </button>
                ) : (
                  <div className="flex w-full items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    <span>End {assignment.workerName}&apos;s assignment today?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmEnd(false)}
                        className="rounded px-2 py-1 font-medium hover:bg-red-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction({ action: "end_today" }, "Assignment ended.")
                        }
                        className="rounded bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {error ? (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          ) : null}

          <div className="space-y-2 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={onOpenBecomingAvailable}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--brand-primary)] hover:underline"
            >
              <Clock className="h-3.5 w-3.5" />
              See Becoming available
            </button>
            <p className="text-xs text-[#64748B]">
              BrassHR tracks assignments and time only. Payroll is processed in ADP / Paychex from
              approved timesheets.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}
