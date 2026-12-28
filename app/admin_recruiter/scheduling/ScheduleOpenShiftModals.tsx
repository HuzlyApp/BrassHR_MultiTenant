"use client";

import { useEffect, useState } from "react";
import { Award, Bell, Check, ShieldCheck, Smartphone, Trash2, Users, X } from "lucide-react";
import { formatEastern } from "@/lib/datetime/eastern";
import {
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type OpenShiftPickupRule,
  type PositionRequiredCredential,
  type WorkerQualificationRecord,
} from "@/lib/scheduling/employee-schedule";
import { shortShiftRange } from "@/lib/scheduling/schedule-coverage";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

export function SchedulePostOpenShiftModal({
  shift,
  busy = false,
  onClose,
  onSubmit,
}: {
  shift: EmployeeScheduleShift;
  busy?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    shiftId: string;
    action: "post" | "draft";
    pickupRule: OpenShiftPickupRule;
    incentiveAmount: number | null;
    incentiveLabel: string | null;
    claimDeadline: string | null;
    notes: string | null;
  }) => Promise<void>;
}) {
  const [pickupRule, setPickupRule] = useState<OpenShiftPickupRule>(
    shift.openShift?.pickupRule ?? "approval",
  );
  const [incentiveAmount, setIncentiveAmount] = useState<string>(
    shift.openShift?.incentiveAmount != null ? String(shift.openShift.incentiveAmount) : "",
  );
  const [incentiveLabel, setIncentiveLabel] = useState<string>(
    shift.openShift?.incentiveLabel ?? "",
  );
  const [claimDeadline, setClaimDeadline] = useState<string>(
    shift.openShift?.claimDeadline ? shift.openShift.claimDeadline.slice(0, 16) : "",
  );
  const [notes, setNotes] = useState<string>(shift.openShift?.notes ?? "");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Post open shift settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div
          className="flex items-start justify-between gap-3 px-5 py-4 text-white"
          style={{ backgroundColor: BRAND_SECONDARY }}
        >
          <div>
            <h2 className="text-base font-bold text-white" style={{ color: "#ffffff" }}>
              Open shift pickup rules
            </h2>
            <p className="mt-0.5 text-xs text-white/90" style={{ color: "#ffffff" }}>
              {shift.title} · {formatEastern(shift.workDate.slice(0, 10), { weekday: "short", month: "short", day: "numeric" })} ·{" "}
              {shortShiftRange(shift.startTime, shift.endTime)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            const parsedNum = incentiveAmount.trim() ? Number(incentiveAmount) : null;
            void onSubmit({
              shiftId: shift.id,
              action: "post",
              pickupRule,
              incentiveAmount: parsedNum != null && Number.isFinite(parsedNum) ? parsedNum : null,
              incentiveLabel: incentiveLabel.trim() || null,
              claimDeadline: claimDeadline ? new Date(claimDeadline).toISOString() : null,
              notes: notes.trim() || null,
            });
          }}
        >
          <div>
            <span className="block text-xs font-bold uppercase tracking-wide text-[#475569]">
              Pickup rule
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPickupRule("approval")}
                className={`cursor-pointer rounded-xl border p-3 text-left transition ${
                  pickupRule === "approval"
                    ? "border-[color:var(--brand-primary,#BC8B41)] bg-[#FFFBEB]"
                    : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
                }`}
              >
                <b className="block text-xs text-[#0F172A]">Admin approval</b>
                <span className="mt-0.5 block text-[11px] text-[#64748B]">
                  Worker claims wait in inbox for approval.
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPickupRule("auto_confirm")}
                className={`cursor-pointer rounded-xl border p-3 text-left transition ${
                  pickupRule === "auto_confirm"
                    ? "border-[color:var(--brand-primary,#BC8B41)] bg-[#FFFBEB]"
                    : "border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]"
                }`}
              >
                <b className="block text-xs text-[#0F172A]">Auto-confirm</b>
                <span className="mt-0.5 block text-[11px] text-[#64748B]">
                  First eligible worker confirms immediately.
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[#334155]">
              Incentive ($/hr bonus)
              <input
                type="number"
                min="0"
                step="0.5"
                value={incentiveAmount}
                onChange={(e) => setIncentiveAmount(e.target.value)}
                placeholder="e.g. 5"
                className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
              />
            </label>
            <label className="block text-xs font-semibold text-[#334155]">
              Incentive label
              <input
                type="text"
                maxLength={80}
                value={incentiveLabel}
                onChange={(e) => setIncentiveLabel(e.target.value)}
                placeholder="e.g. +$5/hr critical"
                className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
              />
            </label>
          </div>

          <label className="block text-xs font-semibold text-[#334155]">
            Claim deadline (optional)
            <input
              type="datetime-local"
              value={claimDeadline}
              onChange={(e) => setClaimDeadline(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] px-2.5 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
            />
          </label>

          <label className="block text-xs font-semibold text-[#334155]">
            Notes for eligible staff (optional)
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Parking, check-in desk, or floating details…"
              className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-2.5 py-2 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-secondary,#012352)]"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const parsedNum = incentiveAmount.trim() ? Number(incentiveAmount) : null;
                void onSubmit({
                  shiftId: shift.id,
                  action: "draft",
                  pickupRule,
                  incentiveAmount: parsedNum != null && Number.isFinite(parsedNum) ? parsedNum : null,
                  incentiveLabel: incentiveLabel.trim() || null,
                  claimDeadline: claimDeadline ? new Date(claimDeadline).toISOString() : null,
                  notes: notes.trim() || null,
                });
              }}
              className="h-9 cursor-pointer rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              Save draft
            </button>
            <button
              type="submit"
              disabled={busy}
              style={{ backgroundColor: BRAND_PRIMARY }}
              className="h-9 cursor-pointer rounded-lg px-4 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50"
            >
              {busy ? "Saving…" : "Post open shift"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

type NotifyPreviewWorker = {
  workerId: string;
  name: string;
  jobRole: string;
  score: number;
  weeklyHours: number;
  projectedOvertime: number;
  qualificationLabel: string;
  credentialLabel: string;
};

type NotifyPreviewResponse = {
  eligibleWorkers: NotifyPreviewWorker[];
  excluded: {
    onTimeOff: number;
    conflict: number;
    missingQualification: number;
    missingCredential: number;
    roleMismatch: number;
  };
};

export function ScheduleNotifyEligibleModal({
  shift,
  busy = false,
  onClose,
  onPreviewAlert,
  onSend,
}: {
  shift: EmployeeScheduleShift;
  busy?: boolean;
  onClose: () => void;
  onPreviewAlert?: (shift: EmployeeScheduleShift) => void;
  onSend: (shiftId: string, workerIds: string[]) => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<NotifyPreviewResponse | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetch(`/api/admin/scheduling/open-shifts?action=preview&shiftId=${encodeURIComponent(shift.id)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as NotifyPreviewResponse & { error?: string };
        if (!active) return;
        if (!res.ok) {
          setError(data.error || "Failed to load eligible workers.");
          setLoading(false);
          return;
        }
        setPreview(data);
        setSelectedIds(new Set((data.eligibleWorkers ?? []).map((w) => w.workerId)));
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Failed to load eligible workers.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shift.id]);

  const toggle = (id: string) => {
    setSelectedIds((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notify eligible workers"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div
          className="flex items-start justify-between gap-3 px-5 py-4 text-white"
          style={{ backgroundColor: BRAND_SECONDARY }}
        >
          <div>
            <h2 className="text-base font-bold text-white" style={{ color: "#ffffff" }}>
              Notify eligible staff
            </h2>
            <p className="mt-0.5 text-xs text-white/90" style={{ color: "#ffffff" }}>
              {shift.title} · {formatEastern(shift.workDate.slice(0, 10), { weekday: "short", month: "short", day: "numeric" })} ·{" "}
              {shortShiftRange(shift.startTime, shift.endTime)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {loading ? (
            <p className="py-6 text-center text-sm text-[#64748B]">Checking availability, clearances, and credentials…</p>
          ) : error ? (
            <p className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">{error}</p>
          ) : preview ? (
            <>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 font-semibold text-[#047857]">
                  {preview.eligibleWorkers.length} eligible
                </span>
                {preview.excluded.conflict > 0 ? (
                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[#475569]">
                    {preview.excluded.conflict} shift conflict
                  </span>
                ) : null}
                {preview.excluded.onTimeOff > 0 ? (
                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[#475569]">
                    {preview.excluded.onTimeOff} time off
                  </span>
                ) : null}
                {preview.excluded.missingQualification > 0 ? (
                  <span className="rounded-full bg-[#FFFBEB] px-2 py-0.5 text-[#B45309]">
                    {preview.excluded.missingQualification} uncleared
                  </span>
                ) : null}
                {preview.excluded.missingCredential > 0 ? (
                  <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[#B91C1C]">
                    {preview.excluded.missingCredential} missing credential
                  </span>
                ) : null}
              </div>

              <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {preview.eligibleWorkers.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#E2E8F0] p-4 text-center text-xs text-[#64748B]">
                    No fully eligible workers match all constraints for this shift. You can still assign or override from the shift drawer.
                  </p>
                ) : (
                  preview.eligibleWorkers.map((worker) => {
                    const checked = selectedIds.has(worker.workerId);
                    return (
                      <label
                        key={worker.workerId}
                        className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition ${
                          checked ? "border-[color:var(--brand-primary,#BC8B41)] bg-[#FFFBEB]/50" : "border-[#E2E8F0] bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(worker.workerId)}
                          className="h-4 w-4 accent-[color:var(--brand-primary,#BC8B41)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-bold text-[#0F172A]">{worker.name}</span>
                            <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-bold text-[#047857]">
                              {worker.score}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-[#64748B]">
                            {worker.jobRole} · {worker.weeklyHours}h week · {worker.qualificationLabel}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-[#F1F5F9] pt-3">
            {onPreviewAlert ? (
              <button
                type="button"
                onClick={() => onPreviewAlert(shift)}
                className="mr-auto inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden />
                Preview alert
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="h-9 cursor-pointer rounded-lg border border-[#E2E8F0] px-3 text-xs font-semibold text-[#334155]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || loading || selectedIds.size === 0}
              onClick={() => void onSend(shift.id, Array.from(selectedIds))}
              style={{ backgroundColor: BRAND_PRIMARY }}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden />
              {busy ? "Sending…" : `Notify ${selectedIds.size} worker${selectedIds.size === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ScheduleEligibilityConfigModal({
  isSmb,
  employees,
  clients,
  facilities,
  positions,
  qualifications,
  requiredCredentials,
  onClose,
  onChanged,
}: {
  isSmb: boolean;
  employees: EmployeeScheduleEmployee[];
  clients: Array<{ id: string; name: string }>;
  facilities: Array<{ id: string; name: string; clientId: string | null }>;
  positions: string[];
  qualifications: WorkerQualificationRecord[];
  requiredCredentials: PositionRequiredCredential[];
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [tab, setTab] = useState<"qual" | "cred">("qual");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Qualification form
  const [qualWorkerId, setQualWorkerId] = useState(employees[0]?.id ?? "");
  const [qualTargetId, setQualTargetId] = useState(
    isSmb ? (facilities[0]?.id ?? "") : (clients[0]?.id ?? facilities[0]?.id ?? ""),
  );
  const [qualStatus, setQualStatus] = useState<"cleared" | "pending" | "revoked">("cleared");

  // Credential rule form
  const [rulePosition, setRulePosition] = useState(positions[0] ?? "");
  const [ruleFacilityId, setRuleFacilityId] = useState("");
  const [ruleCredName, setRuleCredName] = useState("");
  const [ruleMandatory, setRuleMandatory] = useState(true);

  const workerNameById = new Map(employees.map((e) => [e.id, e.name]));
  const clientNameById = new Map(clients.map((c) => [c.id, c.name]));
  const facilityNameById = new Map(facilities.map((f) => [f.id, f.name]));

  const handleSaveQual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qualWorkerId || !qualTargetId) return;
    setBusy(true);
    setError(null);
    try {
      const payload = isSmb
        ? { workerId: qualWorkerId, facilityId: qualTargetId, status: qualStatus }
        : clients.some((c) => c.id === qualTargetId)
          ? { workerId: qualWorkerId, clientId: qualTargetId, status: qualStatus }
          : { workerId: qualWorkerId, facilityId: qualTargetId, status: qualStatus };
      const res = await fetch("/api/admin/scheduling/qualifications", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to save qualification.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save qualification.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteQual = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/scheduling/qualifications?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to delete qualification.");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete qualification.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rulePosition.trim() || !ruleCredName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/scheduling/credentials-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          positionTitle: rulePosition.trim(),
          facilityId: ruleFacilityId || null,
          credentialName: ruleCredName.trim(),
          isMandatory: ruleMandatory,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to save credential rule.");
      setRuleCredName("");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save credential rule.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/scheduling/credentials-config?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to delete credential rule.");
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete credential rule.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scheduling eligibility and credentials"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div
          className="flex items-start justify-between gap-3 px-5 py-4 text-white"
          style={{ backgroundColor: BRAND_SECONDARY }}
        >
          <div>
            <h2 className="text-base font-bold text-white" style={{ color: "#ffffff" }}>
              {isSmb ? "Location training & credentials" : "Client clearances & credentials"}
            </h2>
            <p className="mt-0.5 text-xs text-white/90" style={{ color: "#ffffff" }}>
              Controls shift match ranking, open-shift notifications, and credential enforcement.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-white hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="flex gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 pt-3">
          <button
            type="button"
            onClick={() => setTab("qual")}
            className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 text-xs font-bold transition ${
              tab === "qual"
                ? "border-[color:var(--brand-primary,#BC8B41)] text-[#0F172A]"
                : "border-transparent text-[#64748B]"
            }`}
          >
            <Users className="h-3.5 w-3.5" aria-hidden />
            {isSmb ? "Location training" : "Client clearances"} ({qualifications.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("cred")}
            className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 pb-2.5 text-xs font-bold transition ${
              tab === "cred"
                ? "border-[color:var(--brand-primary,#BC8B41)] text-[#0F172A]"
                : "border-transparent text-[#64748B]"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            Position required credentials ({requiredCredentials.length})
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {error ? (
            <div className="mb-3 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#B91C1C]">
              {error}
            </div>
          ) : null}

          {tab === "qual" ? (
            <div className="space-y-4">
              <form onSubmit={handleSaveQual} className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-4">
                <select
                  aria-label="Worker"
                  value={qualWorkerId}
                  onChange={(e) => setQualWorkerId(e.target.value)}
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={isSmb ? "Location" : "Client"}
                  value={qualTargetId}
                  onChange={(e) => setQualTargetId(e.target.value)}
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs"
                >
                  {!isSmb &&
                    clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Status"
                  value={qualStatus}
                  onChange={(e) => setQualStatus(e.target.value as "cleared" | "pending" | "revoked")}
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs"
                >
                  <option value="cleared">Cleared / Trained</option>
                  <option value="pending">Pending</option>
                  <option value="revoked">Revoked</option>
                </select>
                <button
                  type="submit"
                  disabled={busy || !qualWorkerId || !qualTargetId}
                  style={{ backgroundColor: BRAND_PRIMARY }}
                  className="inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-lg px-3 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  Save
                </button>
              </form>

              <div className="space-y-1.5">
                {qualifications.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#E2E8F0] p-5 text-center text-xs text-[#64748B]">
                    No {isSmb ? "location training" : "client clearance"} restrictions configured yet. All matching workers are eligible.
                  </p>
                ) : (
                  qualifications.map((q) => {
                    const targetName =
                      (q.clientId ? clientNameById.get(q.clientId) : null) ||
                      (q.facilityId ? facilityNameById.get(q.facilityId) : null) ||
                      "Location / Client";
                    return (
                      <div
                        key={q.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <b className="block truncate text-xs text-[#0F172A]">
                            {workerNameById.get(q.workerId) ?? "Worker"} → {targetName}
                          </b>
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              q.status === "cleared"
                                ? "bg-[#ECFDF5] text-[#047857]"
                                : q.status === "pending"
                                  ? "bg-[#FFFBEB] text-[#B45309]"
                                  : "bg-[#FEF2F2] text-[#B91C1C]"
                            }`}
                          >
                            {q.status}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteQual(q.id)}
                          aria-label="Remove qualification"
                          className="cursor-pointer rounded-lg p-1.5 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleSaveRule} className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-4">
                <input
                  list="sched-positions-list"
                  value={rulePosition}
                  onChange={(e) => setRulePosition(e.target.value)}
                  placeholder="Position (e.g. RN)"
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                />
                <datalist id="sched-positions-list">
                  {positions.map((pos) => (
                    <option key={pos} value={pos} />
                  ))}
                </datalist>
                <input
                  value={ruleCredName}
                  onChange={(e) => setRuleCredName(e.target.value)}
                  placeholder="Credential (e.g. BLS)"
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                />
                <select
                  aria-label="Location scope"
                  value={ruleFacilityId}
                  onChange={(e) => setRuleFacilityId(e.target.value)}
                  className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs"
                >
                  <option value="">All locations</option>
                  {facilities.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-[11px] font-medium text-[#334155]">
                    <input
                      type="checkbox"
                      checked={ruleMandatory}
                      onChange={(e) => setRuleMandatory(e.target.checked)}
                    />
                    Gate
                  </label>
                  <button
                    type="submit"
                    disabled={busy || !rulePosition.trim() || !ruleCredName.trim()}
                    style={{ backgroundColor: BRAND_PRIMARY }}
                    className="ml-auto inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white hover:brightness-95 disabled:opacity-50"
                  >
                    <Award className="h-3.5 w-3.5" aria-hidden />
                    Add
                  </button>
                </div>
              </form>

              <div className="space-y-1.5">
                {requiredCredentials.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#E2E8F0] p-5 text-center text-xs text-[#64748B]">
                    No position credential rules configured yet.
                  </p>
                ) : (
                  requiredCredentials.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] px-3 py-2"
                    >
                      <div>
                        <b className="text-xs text-[#0F172A]">
                          {rule.positionTitle} → {rule.credentialName}
                        </b>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#64748B]">
                          <span>{rule.facilityId ? facilityNameById.get(rule.facilityId) ?? "Location" : "All locations"}</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              rule.isMandatory ? "bg-[#FEF2F2] text-[#B91C1C]" : "bg-[#F1F5F9] text-[#475569]"
                            }`}
                          >
                            {rule.isMandatory ? "Required (gate)" : "Recommended"}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteRule(rule.id)}
                        aria-label="Delete rule"
                        className="cursor-pointer rounded-lg p-1.5 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
