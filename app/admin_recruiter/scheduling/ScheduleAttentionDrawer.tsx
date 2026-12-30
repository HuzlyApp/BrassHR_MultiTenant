"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, Send, Wand2, X } from "lucide-react";
import {
  type ScheduleAttentionCategory,
  type ScheduleAttentionItem,
} from "@/lib/scheduling/schedule-coverage";
import { positionBadgeTheme } from "@/lib/scheduling/schedule-match";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";
import type { PendingCredentialReviewItem } from "@/lib/scheduling/credential-review-queue";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";

type FilterTab = "all" | ScheduleAttentionCategory | "credential_review";

type ScheduleAttentionDrawerProps = {
  items: ScheduleAttentionItem[];
  credentialReviews?: PendingCredentialReviewItem[];
  initialTab?: FilterTab;
  isSmb?: boolean;
  unfilledCount?: number;
  busy?: boolean;
  onClose: () => void;
  onOpenShiftCell: (shift: EmployeeScheduleShift, findOpen: boolean) => void;
  onRequestConfirmation: (shift: EmployeeScheduleShift) => Promise<void>;
  onApproveClaim?: (claimId: string) => Promise<void>;
  onApproveAllClaims?: () => void;
  onAutoFillUnfilled?: () => void;
  onRequestAllConfirmations?: () => void;
  onKeepAssigned?: (shift: EmployeeScheduleShift) => Promise<void>;
  onReviewCredential?: (
    id: string,
    decision: "approved" | "needs_revision",
    reason?: string,
  ) => Promise<void>;
};

const FILTERS: Array<{ id: FilterTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "callout", label: "Call-outs" },
  { id: "claim", label: "Claims to approve" },
  { id: "credential_review", label: "Credential reviews" },
  { id: "unfilled_urgent", label: "Unfilled · next 48h" },
  { id: "conflict", label: "Conflicts" },
  { id: "unconfirmed_urgent", label: "Unconfirmed · next 48h" },
  { id: "availability_conflict", label: "Availability conflicts" },
];

const BAR_COLOR: Record<ScheduleAttentionCategory, string> = {
  callout: "#EF4444",
  claim: "#D97706",
  unfilled_urgent: "#F59E0B",
  conflict: "#EF4444",
  unconfirmed_urgent: "#3B82F6",
  availability_conflict: "#EA580C",
};

export default function ScheduleAttentionDrawer({
  items,
  credentialReviews = [],
  initialTab = "all",
  isSmb = false,
  unfilledCount = 0,
  busy = false,
  onClose,
  onOpenShiftCell,
  onRequestConfirmation,
  onApproveClaim,
  onApproveAllClaims,
  onAutoFillUnfilled,
  onRequestAllConfirmations,
  onKeepAssigned,
  onReviewCredential,
}: ScheduleAttentionDrawerProps) {
  const [tab, setTab] = useState<FilterTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [sendBackId, setSendBackId] = useState<string | null>(null);
  const [sendBackReason, setSendBackReason] = useState("");
  const [sendBackError, setSendBackError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const counts = useMemo(() => {
    const next: Record<FilterTab, number> = {
      all: items.length + credentialReviews.length,
      callout: 0,
      claim: 0,
      credential_review: credentialReviews.length,
      unfilled_urgent: 0,
      conflict: 0,
      unconfirmed_urgent: 0,
      availability_conflict: 0,
    };
    for (const item of items) next[item.category] += 1;
    return next;
  }, [credentialReviews.length, items]);

  const visibleReviews = useMemo(() => {
    if (tab !== "all" && tab !== "credential_review") return [];
    return credentialReviews.slice(0, visibleLimit);
  }, [credentialReviews, tab, visibleLimit]);

  const visibleItems = useMemo(() => {
    if (tab === "credential_review") return [];
    const filtered = tab === "all" ? items : items.filter((item) => item.category === tab);
    return filtered.slice(0, visibleLimit);
  }, [items, tab, visibleLimit]);

  const hiddenCount =
    tab === "credential_review"
      ? Math.max(0, credentialReviews.length - visibleReviews.length)
      : (tab === "all" ? items.length : counts[tab]) - visibleItems.length;
  const claimCount = counts.claim;
  const unconfirmedCount = counts.unconfirmed_urgent;
  const showBulk = claimCount > 0 || unfilledCount > 0 || unconfirmedCount > 0;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/20" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Needs attention inbox"
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-[420px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div
          className="shrink-0 px-5 pb-4 pt-4"
          style={{
            background: `linear-gradient(135deg, ${BRAND_SECONDARY}, color-mix(in srgb, ${BRAND_SECONDARY} 82%, #000000))`,
          }}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-bold leading-snug text-white" style={{ color: "#ffffff" }}>
                Needs attention
              </h2>
              <p className="mt-0.5 text-xs text-white" style={{ color: "#ffffff" }}>
                Next 7 days · all {isSmb ? "locations" : "clients"} · most urgent first
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-white transition hover:bg-white/15"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((option) => {
              const active = tab === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setTab(option.id);
                    setVisibleLimit(60);
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "border-transparent text-white"
                      : "border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                  }`}
                  style={active ? { backgroundColor: BRAND_SECONDARY, color: "#ffffff" } : undefined}
                >
                  {option.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                      active ? "bg-white/20 text-white" : "bg-[#F1F5F9] text-[#475569]"
                    }`}
                  >
                    {counts[option.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {showBulk ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {claimCount > 0 && onApproveAllClaims ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onApproveAllClaims}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[#047857] px-2.5 text-[11.5px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden />
                  Approve {claimCount} claim{claimCount === 1 ? "" : "s"}
                </button>
              ) : null}
              {unfilledCount > 0 && onAutoFillUnfilled ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onAutoFillUnfilled}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#E2E8F0] bg-white px-2.5 text-[11.5px] font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
                >
                  <Wand2 className="h-3.5 w-3.5" aria-hidden />
                  Auto-fill {unfilledCount} unfilled
                </button>
              ) : null}
              {unconfirmedCount > 0 && onRequestAllConfirmations ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRequestAllConfirmations}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#E2E8F0] bg-white px-2.5 text-[11.5px] font-semibold text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden />
                  Request all confirmations
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3 space-y-2">
            {visibleItems.length === 0 && visibleReviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-4 py-8 text-center">
                <Check className="mx-auto h-5 w-5 text-[#10B981]" aria-hidden />
                <div className="mt-2 text-sm font-semibold text-[#0F172A]">All caught up.</div>
                <p className="mt-1 text-xs text-[#64748B]">Nothing here needs you right now.</p>
              </div>
            ) : (
              <>
                {visibleReviews.map((review) => {
                  const sendingThis = sendBackId === review.id;
                  return (
                    <article
                      key={`cr:${review.id}`}
                      className="flex overflow-hidden rounded-[10px] border border-[#E2E8F0] bg-white"
                    >
                      <span className="w-1 shrink-0 bg-[#2563EB]" aria-hidden />
                      <div className="min-w-0 flex-1 px-3 py-2.5">
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex h-5 items-center rounded-[5px] bg-[#EFF6FF] px-1.5 text-[10px] font-bold text-[#1D4ED8]">
                                CRED
                              </span>
                              <b className="text-[12.5px] text-[#0F172A]">
                                Credential review · {review.workerName}
                              </b>
                            </div>
                            <div className="mt-1 text-[12.5px] font-semibold text-[#0F172A]">
                              {review.credentialName}
                            </div>
                            <p className="mt-0.5 text-[11.5px] leading-snug text-[#64748B]">
                              {review.originalFileName || "Uploaded credential"}
                              {review.expiryDate ? ` · expires ${review.expiryDate}` : ""}
                              {review.jobRole ? ` · ${review.jobRole}` : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1.5">
                            {onReviewCredential ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void onReviewCredential(review.id, "approved")}
                                  className="inline-flex h-7 cursor-pointer items-center rounded-[7px] bg-[#047857] px-2.5 text-[11.5px] font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setSendBackId(sendingThis ? null : review.id);
                                    setSendBackReason("");
                                    setSendBackError(null);
                                  }}
                                  className="inline-flex h-7 cursor-pointer items-center rounded-[7px] border border-[#E2E8F0] bg-white px-2.5 text-[11.5px] font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC] disabled:opacity-50"
                                >
                                  Send back
                                </button>
                              </div>
                            ) : null}
                            <Link
                              href={`/admin_recruiter/candidates/${encodeURIComponent(review.workerId)}/hire-journey`}
                              className="text-[11.5px] font-semibold text-[#2563EB] hover:underline"
                            >
                              View profile
                            </Link>
                          </div>
                        </div>

                        {sendingThis && onReviewCredential ? (
                          <div className="mt-2.5 rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                            <label className="block text-[11px] font-semibold text-[#334155]">
                              Send credential back (the {isSmb ? "employee" : "worker"} sees your reason on Documents)
                              <textarea
                                rows={2}
                                value={sendBackReason}
                                onChange={(e) => {
                                  setSendBackReason(e.target.value);
                                  setSendBackError(null);
                                }}
                                placeholder="e.g. The expiry date is not readable"
                                className="mt-1 w-full rounded-[7px] border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs text-[#0F172A] outline-none focus:border-[#2563EB]"
                              />
                            </label>
                            {sendBackError ? (
                              <p className="mt-1 text-[11px] font-medium text-[#B91C1C]">{sendBackError}</p>
                            ) : null}
                            <div className="mt-2 flex justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSendBackId(null);
                                  setSendBackReason("");
                                  setSendBackError(null);
                                }}
                                className="h-7 cursor-pointer rounded-[6px] border border-[#E2E8F0] bg-white px-2.5 text-[11px] font-semibold text-[#475569]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  const clean = sendBackReason.trim();
                                  if (clean.length < 3) {
                                    setSendBackError(`Add a reason the ${isSmb ? "employee" : "worker"} will see.`);
                                    return;
                                  }
                                  await onReviewCredential(review.id, "needs_revision", clean);
                                  setSendBackId(null);
                                  setSendBackReason("");
                                }}
                                className="h-7 cursor-pointer rounded-[6px] bg-[#B91C1C] px-2.5 text-[11px] font-semibold text-white hover:brightness-95 disabled:opacity-50"
                              >
                                Send back
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
                {visibleItems.map((item) => {
                const badge = positionBadgeTheme(item.positionAbbr);
                const primaryBlue = item.category === "callout" || item.category === "claim";
                return (
                  <article
                    key={item.id}
                    className="flex overflow-hidden rounded-[10px] border border-[#E2E8F0] bg-white"
                  >
                    <span className="w-1 shrink-0" style={{ backgroundColor: BAR_COLOR[item.category] }} aria-hidden />
                    <div className="flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="inline-flex h-5 items-center rounded-[5px] px-1.5 text-[10px] font-bold"
                            style={{ backgroundColor: badge.bg, color: badge.text }}
                          >
                            {item.positionAbbr}
                          </span>
                          <b className="text-[12.5px] text-[#0F172A]">{item.whenLabel}</b>
                        </div>
                        <div className="mt-1 text-[12.5px] font-semibold text-[#0F172A]">{item.title}</div>
                        <p className="mt-0.5 text-[11.5px] leading-snug text-[#64748B]">
                          {item.reason}
                          {item.placeLabel ? ` · ${item.placeLabel}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (item.primaryAction === "request_confirmation") {
                              void onRequestConfirmation(item.shift);
                              return;
                            }
                            if (item.primaryAction === "approve" && onApproveClaim && item.id.startsWith("claim:")) {
                              void onApproveClaim(item.id.slice("claim:".length));
                              return;
                            }
                            onOpenShiftCell(
                              item.shift,
                              item.primaryAction === "find" || item.primaryAction === "notify",
                            );
                          }}
                          className={`inline-flex h-7 cursor-pointer items-center rounded-[7px] px-2.5 text-[11.5px] font-semibold transition disabled:opacity-50 ${
                            primaryBlue
                              ? "bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
                              : "border border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
                          }`}
                        >
                          {item.primaryLabel}
                        </button>
                        {item.category === "availability_conflict" && onKeepAssigned ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onKeepAssigned(item.shift)}
                            className="cursor-pointer text-[11.5px] font-semibold text-[#C2410C] hover:underline disabled:opacity-50"
                          >
                            Keep assigned
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onOpenShiftCell(item.shift, false)}
                          className="cursor-pointer text-[11.5px] font-semibold text-[#2563EB] hover:underline"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
              </>
            )}
            {hiddenCount > 0 ? (
              <button
                type="button"
                onClick={() => setVisibleLimit((limit) => limit + 60)}
                className="w-full cursor-pointer rounded-[8px] border border-[#E2E8F0] py-2 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
              >
                Show more
              </button>
            ) : null}
          </div>
        </div>
      </aside>
    </div>
  );
}
