"use client";

import { useEffect, useMemo, useState } from "react";
import { Smartphone } from "lucide-react";
import { ListTableCheckbox } from "@/app/admin_recruiter/components/ListTableCheckbox";
import { shortShiftRange } from "@/lib/scheduling/schedule-coverage";
import { effectiveShiftStatus, type EmployeeScheduleEmployee, type EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";

export { ScheduleAppPreviewModal } from "@/app/admin_recruiter/scheduling/ScheduleAppPreviewModal";

export type ScheduleDisplayPrefs = {
  hideEmptyWorkers: boolean;
  highlightUnconfirmed: boolean;
  showCosts: boolean;
  compact: boolean;
};

export type AutoFillProposal = {
  shift: EmployeeScheduleShift;
  workerId: string | null;
  workerName: string;
};

export const DEFAULT_SCHEDULE_DISPLAY: ScheduleDisplayPrefs = {
  hideEmptyWorkers: false,
  highlightUnconfirmed: true,
  showCosts: false,
  compact: false,
};

const DISPLAY_KEY = "brasshr.schedule.display";

export function readScheduleDisplayPrefs(): ScheduleDisplayPrefs {
  try {
    const raw = localStorage.getItem(DISPLAY_KEY);
    if (!raw) return DEFAULT_SCHEDULE_DISPLAY;
    return { ...DEFAULT_SCHEDULE_DISPLAY, ...(JSON.parse(raw) as Partial<ScheduleDisplayPrefs>) };
  } catch {
    return DEFAULT_SCHEDULE_DISPLAY;
  }
}

export function writeScheduleDisplayPrefs(prefs: ScheduleDisplayPrefs) {
  localStorage.setItem(DISPLAY_KEY, JSON.stringify(prefs));
}

type SwapDropState = {
  swaps: Array<{ id: string; requester_worker_id: string; target_worker_id: string; reason: string; status: string }>;
  drops: Array<{ id: string; worker_id: string; shift_id: string; reason: string; status: string }>;
};

export function ScheduleOpenShiftsPanel({
  shifts,
  employees,
  isSmb = false,
  onClose,
  onOpenShift,
  onOpenAppPreview,
  onReviewed,
}: {
  shifts: EmployeeScheduleShift[];
  employees: EmployeeScheduleEmployee[];
  isSmb?: boolean;
  onClose: () => void;
  onOpenShift: (shift: EmployeeScheduleShift) => void;
  onOpenAppPreview?: (shift?: EmployeeScheduleShift) => void;
  onReviewed?: () => void;
}) {
  const nameById = new Map(employees.map((employee) => [employee.id, employee.name]));
  const callouts = shifts.filter((shift) => effectiveShiftStatus(shift) === "callout");
  const openShifts = shifts.filter((shift) => !shift.workerId?.trim() && effectiveShiftStatus(shift) !== "callout");
  const shiftById = new Map(shifts.map((shift) => [shift.id, shift]));
  const [requests, setRequests] = useState<SwapDropState>({ swaps: [], drops: [] });
  const [claims, setClaims] = useState<
    Array<{ id: string; shiftId: string; workerId: string; workerName: string; note: string | null }>
  >(() =>
    shifts.flatMap((s) =>
      (s.pendingClaims ?? []).map((c) => ({
        id: c.id,
        shiftId: s.id,
        workerId: c.workerId,
        workerName: c.workerName,
        note: c.note,
      })),
    ),
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const reloadClaimsAndRequests = () => {
    void fetch("/api/admin/scheduling/swap-drop")
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as SwapDropState;
        if (response.ok) setRequests({ swaps: data.swaps ?? [], drops: data.drops ?? [] });
      })
      .catch(() => undefined);
    void fetch("/api/admin/scheduling/claims")
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          claims?: Array<{ id: string; shiftId: string; workerId: string; workerName: string; note: string | null }>;
        };
        if (response.ok && Array.isArray(data.claims)) setClaims(data.claims);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    reloadClaimsAndRequests();
  }, []);

  const pendingSwaps = requests.swaps.filter((item) => item.status === "pending");
  const pendingDrops = requests.drops.filter((item) => item.status === "pending");

  const review = (kind: "swap" | "drop", id: string, decision: "approved" | "rejected") => {
    void fetch("/api/admin/scheduling/swap-drop", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, kind, decision }),
    }).then(async (response) => {
      if (!response.ok) return;
      reloadClaimsAndRequests();
      onReviewed?.();
    });
  };

  const reviewClaim = (claimId: string, decision: "approved" | "declined") => {
    setBusyId(claimId);
    void fetch(`/api/admin/scheduling/claims/${encodeURIComponent(claimId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    })
      .then(async (response) => {
        if (!response.ok) return;
        reloadClaimsAndRequests();
        onReviewed?.();
      })
      .finally(() => setBusyId(null));
  };

  const approveAllClaims = () => {
    setBusyId("__all__");
    void fetch("/api/admin/scheduling/claims", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve_all" }),
    })
      .then(async (response) => {
        if (!response.ok) return;
        reloadClaimsAndRequests();
        onReviewed?.();
      })
      .finally(() => setBusyId(null));
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/20" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Open shifts and requests"
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-[420px] flex-col bg-white shadow-2xl"
      >
        <div className="bg-[color:var(--brand-secondary,#012352)] px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-bold text-white" style={{ color: "#ffffff" }}>
                Open shifts
              </h2>
              <p className="mt-0.5 text-xs text-white" style={{ color: "#ffffff" }}>
                {openShifts.length} open · {claims.length} claim{claims.length === 1 ? "" : "s"} · {callouts.length} call-out{callouts.length === 1 ? "" : "s"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onOpenAppPreview ? (
                <button
                  type="button"
                  onClick={() => onOpenAppPreview(openShifts[0])}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-white/25 bg-white/15 px-2 text-[11px] font-semibold text-white hover:bg-white/25"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden />
                  {isSmb ? "Employee app" : "Worker app"}
                </button>
              ) : null}
              <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer text-white">
                ×
              </button>
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {claims.length > 0 ? (
            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#B45309]">
                  Claims awaiting approval · {claims.length}
                </h3>
                <button
                  type="button"
                  disabled={busyId === "__all__"}
                  onClick={approveAllClaims}
                  className="h-6 cursor-pointer rounded bg-[#047857] px-2 text-[10.5px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                >
                  Approve all
                </button>
              </div>
              {claims.map((claim) => {
                const shift = shiftById.get(claim.shiftId);
                return (
                  <div key={claim.id} className="mb-2 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <b className="truncate text-xs text-[#0F172A]">{claim.workerName}</b>
                      {shift ? (
                        <button
                          type="button"
                          onClick={() => onOpenShift(shift)}
                          className="cursor-pointer text-[11px] font-semibold text-[#1D4ED8] hover:underline"
                        >
                          View shift
                        </button>
                      ) : null}
                    </div>
                    {shift ? (
                      <span className="block text-[11px] text-[#475569]">
                        {shift.title} · {shift.workDate.slice(0, 10)} · {shortShiftRange(shift.startTime, shift.endTime)}
                      </span>
                    ) : null}
                    {claim.note ? <span className="block text-[11px] text-[#64748B]">{claim.note}</span> : null}
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === claim.id}
                        onClick={() => reviewClaim(claim.id, "approved")}
                        className="h-7 cursor-pointer rounded-[6px] bg-[#047857] px-2.5 text-[11px] font-semibold text-white disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === claim.id}
                        onClick={() => reviewClaim(claim.id, "declined")}
                        className="h-7 cursor-pointer rounded-[6px] border border-[#E2E8F0] bg-white px-2.5 text-[11px] font-semibold disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          ) : null}

          <section>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#64748B]">Open shifts · {openShifts.length}</h3>
            {openShifts.length === 0 ? (
              <p className="text-xs text-[#64748B]">No open shifts in this range.</p>
            ) : (
              openShifts.map((shift) => {
                const openState = shift.openShift?.state;
                const offersCount = shift.activeOffers?.filter((o) => o.status === "sent").length ?? 0;
                return (
                  <button
                    key={shift.id}
                    type="button"
                    onClick={() => onOpenShift(shift)}
                    className="mb-2 flex w-full cursor-pointer flex-col rounded-[10px] border border-[#E2E8F0] px-3 py-2 text-left hover:bg-[#F8FAFC]"
                  >
                    <div className="flex w-full items-center gap-1.5">
                      <b className="truncate text-xs text-[#0F172A]">
                        {shift.title} · {shortShiftRange(shift.startTime, shift.endTime)}
                      </b>
                      {openState ? (
                        <span className="ml-auto shrink-0 rounded-full bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-bold capitalize text-[#1D4ED8]">
                          {openState}
                        </span>
                      ) : null}
                      {shift.openShift?.incentiveLabel ? (
                        <span className="shrink-0 rounded-full bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                          {shift.openShift.incentiveLabel}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-[#64748B]">
                      {shift.workDate.slice(0, 10)} · {shift.facility || "No location"}
                      {offersCount > 0 ? ` · ${offersCount} offer${offersCount === 1 ? "" : "s"} sent` : ""}
                    </span>
                  </button>
                );
              })
            )}
          </section>
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#64748B]">Needs direct cover · {callouts.length}</h3>
            {callouts.length === 0 ? (
              <p className="text-xs text-[#64748B]">No call-outs need cover.</p>
            ) : (
              callouts.map((shift) => (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => onOpenShift(shift)}
                  className="mb-2 flex w-full cursor-pointer flex-col rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-left"
                >
                  <b className="text-xs text-[#0F172A]">
                    {shift.title} · {shortShiftRange(shift.startTime, shift.endTime)}
                  </b>
                  <span className="text-[11px] text-[#64748B]">
                    {shift.calloutBy ? `${nameById.get(shift.calloutBy) ?? "Worker"} called out` : "Call-out"} · {shift.facility || "No location"}
                  </span>
                </button>
              ))
            )}
          </section>
          <section>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#64748B]">
              Requests · {pendingSwaps.length + pendingDrops.length}
            </h3>
            {pendingSwaps.length + pendingDrops.length === 0 ? (
              <p className="text-xs text-[#64748B]">No swap or drop requests waiting for review.</p>
            ) : (
              <>
                {pendingSwaps.map((item) => (
                  <div key={item.id} className="mb-2 rounded-[10px] border border-[#E2E8F0] px-3 py-2">
                    <b className="block text-xs text-[#0F172A]">
                      {nameById.get(item.requester_worker_id) ?? "Worker"} ⇄ {nameById.get(item.target_worker_id) ?? "Worker"}
                    </b>
                    <span className="text-[11px] text-[#64748B]">{item.reason}</span>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => review("swap", item.id, "approved")} className="h-7 cursor-pointer rounded-[6px] bg-[#047857] px-2 text-[11px] font-semibold text-white">
                        Approve swap
                      </button>
                      <button type="button" onClick={() => review("swap", item.id, "rejected")} className="h-7 cursor-pointer rounded-[6px] border border-[#E2E8F0] px-2 text-[11px] font-semibold">
                        Deny
                      </button>
                    </div>
                  </div>
                ))}
                {pendingDrops.map((item) => (
                  <div key={item.id} className="mb-2 rounded-[10px] border border-[#E2E8F0] px-3 py-2">
                    <b className="block text-xs text-[#0F172A]">{nameById.get(item.worker_id) ?? "Worker"} asked to drop a shift</b>
                    <span className="text-[11px] text-[#64748B]">{item.reason}</span>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => review("drop", item.id, "approved")} className="h-7 cursor-pointer rounded-[6px] bg-[#047857] px-2 text-[11px] font-semibold text-white">
                        Approve · reopen shift
                      </button>
                      <button type="button" onClick={() => review("drop", item.id, "rejected")} className="h-7 cursor-pointer rounded-[6px] border border-[#E2E8F0] px-2 text-[11px] font-semibold">
                        Deny
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

export function ScheduleAutoFillReview({
  proposals,
  busy,
  onClose,
  onApply,
}: {
  proposals: AutoFillProposal[];
  busy: boolean;
  onClose: () => void;
  onApply: (selected: AutoFillProposal[]) => void;
}) {
  const matched = useMemo(() => proposals.filter((item) => item.workerId), [proposals]);
  const [selectedIds, setSelectedIds] = useState(() => new Set(matched.map((item) => item.shift.id)));
  const selected = matched.filter((item) => selectedIds.has(item.shift.id));
  const unmatched = proposals.length - matched.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Auto-fill open shifts"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        <div className="border-b border-[#E2E8F0] px-5 py-4">
          <h2 className="text-base font-bold text-[#0F172A]">Auto-fill open shifts</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Best-fit proposals using role match and double-booking. Nothing is saved until you apply.
          </p>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {proposals.length === 0 ? (
            <p className="text-sm text-[#64748B]">No open shifts in this range.</p>
          ) : (
            proposals.map((item) => (
              <label key={item.shift.id} className="flex cursor-pointer items-start gap-2 rounded-[10px] border border-[#E2E8F0] px-3 py-2 text-xs">
                {item.workerId ? (
                  <ListTableCheckbox
                    checked={selectedIds.has(item.shift.id)}
                    onChange={(event) => {
                      setSelectedIds((current) => {
                        const next = new Set(current);
                        if (event.target.checked) next.add(item.shift.id);
                        else next.delete(item.shift.id);
                        return next;
                      });
                    }}
                  />
                ) : (
                  <span className="w-4" />
                )}
                <span>
                  <b className="block text-[#0F172A]">
                    {item.shift.title} · {item.shift.workDate.slice(0, 10)} · {shortShiftRange(item.shift.startTime, item.shift.endTime)}
                  </b>
                  <span className="mt-0.5 block text-[#64748B]">
                    {item.workerId ? `Assign ${item.workerName}` : "No free matching worker · stays open"}
                  </span>
                </span>
              </label>
            ))
          )}
          {unmatched > 0 ? (
            <p className="text-xs text-[#64748B]">
              {unmatched} shift{unmatched === 1 ? "" : "s"} could not be matched and will stay open.
            </p>
          ) : null}
        </div>
        <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-3 text-sm font-semibold text-[#475569]">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={() => onApply(selected)}
            className="h-9 cursor-pointer rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            Apply {selected.length} assignment{selected.length === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ScheduleClearModal({
  count,
  keepConfirmed,
  busy,
  rangeLabel,
  onKeepConfirmed,
  onClose,
  onConfirm,
}: {
  count: number;
  keepConfirmed: boolean;
  busy: boolean;
  rangeLabel: string;
  onKeepConfirmed: (value: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Clear schedule"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
      >
        <h2 className="text-base font-bold text-[#0F172A]">Clear schedule</h2>
        <p className="mt-2 text-sm text-[#475569]">
          Unassigns people in {rangeLabel} (current filters). Shifts stay as open shifts.
        </p>
        <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-[#0F172A]">
          <ListTableCheckbox checked={keepConfirmed} onChange={(event) => onKeepConfirmed(event.target.checked)} />
          Keep confirmed shifts
        </label>
        <p className="mt-3 text-sm font-semibold text-[#0F172A]">
          {count} shift{count === 1 ? "" : "s"} will be unassigned.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-3 text-sm font-semibold text-[#475569]">
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || count === 0}
            onClick={onConfirm}
            className="h-9 cursor-pointer rounded-[8px] bg-[#B91C1C] px-3 text-sm font-semibold text-white disabled:opacity-50"
          >
            Clear {count} shift{count === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ScheduleDisplayOptions({
  prefs,
  isSmb,
  onChange,
  onClose,
}: {
  prefs: ScheduleDisplayPrefs;
  isSmb: boolean;
  onChange: (next: ScheduleDisplayPrefs) => void;
  onClose: () => void;
}) {
  const row = (key: keyof ScheduleDisplayPrefs, label: string) => (
    <label className="flex cursor-pointer items-center gap-2 px-1 py-1.5 text-xs font-medium text-[#0F172A]">
      <ListTableCheckbox checked={prefs[key]} onChange={(event) => onChange({ ...prefs, [key]: event.target.checked })} />
      {label}
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Display options"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl"
      >
        <h2 className="mb-2 text-sm font-bold text-[#0F172A]">Display options</h2>
        {row("hideEmptyWorkers", `Hide ${isSmb ? "employees" : "workers"} with no shifts`)}
        {row("highlightUnconfirmed", "Highlight unconfirmed shifts")}
        {row("showCosts", "Show costs")}
        {row("compact", "Compact density")}
        <div className="mt-3 flex justify-end">
          <button type="button" onClick={onClose} className="h-8 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-3 text-xs font-semibold text-[#475569]">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function ScheduleShortcutsModal({ onClose, isSmb = false }: { onClose: () => void; isSmb?: boolean }) {
  const rows: Array<[string, string]> = [
    ["N", "New shift (quick add)"],
    ["T", "Go to today"],
    ["← →", "Previous / next period"],
    ["D W M", "Day, week, or month view"],
    ["I", "Needs attention inbox"],
    ["/", "Search people and shifts"],
    ["C", "Copy selected cells"],
    ["V", "Paste copied cells"],
    ["P", "Review and publish"],
    ["G", "Show only gaps / open shifts"],
    ["S", "Select mode"],
    ["Ctrl Z", "Undo last change"],
    ["Esc", "Close panel or menu"],
    ["?", "This cheat sheet"],
  ];
  const mouseRows: Array<[string, string]> = [
    ["Drag", "Across empty cells to add shifts on several days"],
    ["Right-click", "Actions for a cell or shift"],
    ["Hover", "Quick actions on any cell"],
    ["Drag card", `Move or reassign in the ${isSmb ? "Employees" : "Workers"} view`],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
      >
        <h2 className="text-base font-bold text-[#0F172A]">Keyboard shortcuts</h2>
        <p className="mt-0.5 text-xs text-[#64748B]">Work the schedule without the mouse. Shortcuts pause while you type in a field.</p>
        <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {rows.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[#475569]">{label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {key.split(" ").map((token) => (
                  <kbd key={token} className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#334155]">
                    {token}
                  </kbd>
                ))}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-4 border-t border-[#F1F5F9] pt-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">Mouse</div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            {mouseRows.map(([key, label]) => (
              <div key={key} className="flex items-start justify-between gap-2 text-xs">
                <kbd className="shrink-0 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#334155]">
                  {key}
                </kbd>
                <span className="text-right text-[#475569]">{label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className="h-9 cursor-pointer rounded-[8px] bg-[color:var(--brand-secondary,#012352)] px-3 text-sm font-semibold text-white">
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

export function SchedulePrintExportModal({
  onClose,
  onPrint,
  onExportCsv,
}: {
  onClose: () => void;
  onPrint: () => void;
  onExportCsv: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Print or export"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl"
      >
        <h2 className="text-base font-bold text-[#0F172A]">Print or export</h2>
        <div className="mt-3 space-y-1">
          <button type="button" onClick={onPrint} className="flex w-full cursor-pointer rounded-[8px] px-3 py-2 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]">
            Print schedule
          </button>
          <button type="button" onClick={onExportCsv} className="flex w-full cursor-pointer rounded-[8px] px-3 py-2 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]">
            Export CSV
          </button>
        </div>
      </div>
    </div>
  );
}
