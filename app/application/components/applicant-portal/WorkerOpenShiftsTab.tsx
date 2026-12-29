"use client";

import { useState } from "react";
import { Award, CheckCircle2, ChevronDown, ChevronRight, Clock, Sparkles, XCircle } from "lucide-react";
import { formatShiftRange } from "@/lib/scheduling/employee-schedule";
import type { WorkerOfferCard, WorkerOpenShiftCard } from "@/lib/scheduling/open-shifts-service";

function formatDateBadge(workDate: string): { dow: string; monthDay: string } {
  const [y, m, d] = workDate.split("-").map(Number);
  if (!y || !m || !d) return { dow: "", monthDay: workDate };
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return {
    dow: new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(date),
    monthDay: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(date),
  };
}

function shiftHours(startTime: string, endTime: string): number {
  const toMin = (v: string) => {
    const [h, m] = v.slice(0, 5).split(":").map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  const s = toMin(startTime);
  let e = toMin(endTime);
  if (e <= s) e += 24 * 60;
  return Math.round(((e - s) / 60) * 100) / 100;
}

export function WorkerOpenShiftsTab({
  edition,
  openShifts,
  offers,
  loading,
  busyId,
  onAcceptOffer,
  onDeclineOffer,
  onClaimOpenShift,
}: {
  edition: "smb" | "staffing";
  openShifts: WorkerOpenShiftCard[];
  offers: WorkerOfferCard[];
  loading: boolean;
  busyId: string | null;
  onAcceptOffer: (offerId: string) => Promise<void>;
  onDeclineOffer: (offerId: string) => Promise<void>;
  onClaimOpenShift: (shiftId: string) => Promise<void>;
}) {
  const [showIneligible, setShowIneligible] = useState(false);

  if (loading) {
    return (
      <div className="mt-4 rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-12 text-center text-sm text-[#64748B]">
        Loading {edition === "staffing" ? "shift offers" : "open shifts"}…
      </div>
    );
  }

  const eligibleOpen = openShifts.filter((s) => s.eligible || s.myClaimStatus != null);
  const ineligibleOpen = openShifts.filter((s) => !s.eligible && s.myClaimStatus == null);

  return (
    <div className="mt-4 space-y-5">
      {(edition === "staffing" || offers.length > 0) ? (
        <section className="space-y-3">
          <div>
            <h2 className="text-[15px] font-bold text-[#012352]">Shift offers</h2>
            <p className="text-xs text-[#64748B]">
              Direct shift offers sent to you. Accept to claim the shift or decline to pass.
            </p>
          </div>
          {offers.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-8 text-center text-sm text-[#64748B]">
              No shift offers right now. New offers appear here when your coordinator sends them.
            </div>
          ) : (
            <div className="space-y-2.5">
              {offers.map((offer) => {
                const s = offer.employee_schedule_shifts;
                const d = formatDateBadge(s.work_date);
                const hrs = shiftHours(s.start_time, s.end_time);
                const pathParts = [offer.clientName, offer.facilityName, offer.departmentName].filter(Boolean);
                return (
                  <div
                    key={offer.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-white p-4"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-[#EFF6FF] text-[#012352]">
                        <span className="text-[10px] font-bold uppercase text-[#1D4ED8]">{d.dow}</span>
                        <span className="text-xs font-bold">{d.monthDay}</span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#0F172A]">
                            {formatShiftRange(s.start_time, s.end_time)} · {hrs} h
                          </span>
                          <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                            {s.title}
                          </span>
                          {s.rate_per_hour != null ? (
                            <span className="text-xs font-semibold text-[#047857]">
                              ${Number(s.rate_per_hour).toFixed(2)}/hr
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          {pathParts.length > 0 ? pathParts.join(" › ") : "Assigned facility"}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#64748B]">
                          {offer.clientApprovalRequired
                            ? `${offer.clientName ?? "Client"} approves after you accept`
                            : "Confirmed as soon as you accept"}
                          {offer.message ? ` · "${offer.message}"` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === offer.id}
                        onClick={() => void onDeclineOffer(offer.id)}
                        className="h-9 cursor-pointer rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        disabled={busyId === offer.id}
                        onClick={() => void onAcceptOffer(offer.id)}
                        className="h-9 cursor-pointer rounded-lg bg-[#012352] px-4 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
                      >
                        {busyId === offer.id ? "Accepting…" : "Accept shift"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {(edition === "smb" || openShifts.length > 0) ? (
        <section className="space-y-3">
          <div>
            <h2 className="text-[15px] font-bold text-[#012352]">Open shifts</h2>
            <p className="text-xs text-[#64748B]">
              Open shifts posted at your locations. Eligible shifts can be picked up directly or requested for approval.
            </p>
          </div>
          {eligibleOpen.length === 0 ? (
            <div className="rounded-[12px] border border-[#E5E7EB] bg-white px-4 py-8 text-center text-sm text-[#64748B]">
              No open shifts you can pick up right now.
            </div>
          ) : (
            <div className="space-y-2.5">
              {eligibleOpen.map((item) => {
                const s = item.employee_schedule_shifts;
                const d = formatDateBadge(s.work_date);
                const hrs = shiftHours(s.start_time, s.end_time);
                const requiresApproval = item.pickup_rule === "approval";
                const pathParts = [item.clientName, item.facilityName, item.departmentName].filter(Boolean);
                const incentiveText =
                  item.incentive_label ||
                  (item.incentive_amount != null && item.incentive_amount > 0
                    ? `+$${item.incentive_amount}/hr bonus`
                    : null);
                const noteText = item.notes || s.notes;

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E5E7EB] bg-white p-4"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-12 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-[#FDF6E7] text-[#7A5719]">
                        <span className="text-[10px] font-bold uppercase">{d.dow}</span>
                        <span className="text-xs font-bold">{d.monthDay}</span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#0F172A]">
                            {formatShiftRange(s.start_time, s.end_time)} · {hrs} h
                          </span>
                          <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-semibold text-[#334155]">
                            {s.title}
                          </span>
                          {incentiveText ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF6E7] px-2 py-0.5 text-[11px] font-bold text-[#7A5719]">
                              <Sparkles className="h-3 w-3" aria-hidden />
                              {incentiveText}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          {pathParts.length > 0 ? pathParts.join(" › ") : "Facility"}
                          {s.rate_per_hour != null ? ` · $${Number(s.rate_per_hour).toFixed(2)}/hr` : ""}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                          <span className="inline-flex items-center gap-1 text-[#047857]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden />
                            You’re eligible · {requiresApproval ? "Coordinator confirms" : "Instant pickup"}
                          </span>
                          {item.claim_deadline ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" aria-hidden />
                              Claim by {new Date(item.claim_deadline).toLocaleString()}
                            </span>
                          ) : null}
                        </div>
                        {noteText ? <p className="mt-1 text-xs text-[#475569]">{noteText}</p> : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {item.myClaimStatus === "pending" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-3 py-1 text-xs font-semibold text-[#92400E]">
                          <Clock className="h-3.5 w-3.5" aria-hidden />
                          Requested · awaiting approval
                        </span>
                      ) : item.myClaimStatus === "approved" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-3 py-1 text-xs font-semibold text-[#047857]">
                          <Award className="h-3.5 w-3.5" aria-hidden />
                          Yours
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === item.shift_id}
                          onClick={() => void onClaimOpenShift(item.shift_id)}
                          className="h-9 cursor-pointer rounded-lg bg-[#012352] px-4 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
                        >
                          {busyId === item.shift_id
                            ? "Submitting…"
                            : requiresApproval
                              ? "Request this shift"
                              : "Pick up shift"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {ineligibleOpen.length > 0 ? (
            <div>
              <button
                type="button"
                onClick={() => setShowIneligible((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                {showIneligible ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                {ineligibleOpen.length} open shift{ineligibleOpen.length === 1 ? "" : "s"} you can’t pick up ·{" "}
                {showIneligible ? "hide" : "see why"}
              </button>
              {showIneligible ? (
                <div className="mt-2 space-y-2">
                  {ineligibleOpen.map((item) => {
                    const s = item.employee_schedule_shifts;
                    const d = formatDateBadge(s.work_date);
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 opacity-80"
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex h-11 w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-[#E2E8F0] text-[#475569]">
                            <span className="text-[10px] font-bold uppercase">{d.dow}</span>
                            <span className="text-xs font-bold">{d.monthDay}</span>
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-[#334155]">
                              {formatShiftRange(s.start_time, s.end_time)} · {s.title}
                            </div>
                            <div className="text-xs text-[#64748B]">
                              {[item.clientName, item.facilityName, item.departmentName].filter(Boolean).join(" › ") || "Facility"}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {item.ineligibleReasons.map((reason) => (
                                <span
                                  key={reason}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C]"
                                >
                                  <XCircle className="h-3 w-3" aria-hidden />
                                  {reason}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
