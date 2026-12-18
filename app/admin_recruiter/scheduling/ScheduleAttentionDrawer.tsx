"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, PhoneOff, Search, X } from "lucide-react";
import { shortShiftRange, type ScheduleAttentionCategory, type ScheduleAttentionItem } from "@/lib/scheduling/schedule-coverage";
import type { EmployeeScheduleShift } from "@/lib/scheduling/employee-schedule";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

type FilterTab = "all" | "callout" | "coverage" | "unconfirmed";

type ScheduleAttentionDrawerProps = {
  items: ScheduleAttentionItem[];
  busy?: boolean;
  onClose: () => void;
  onOpenShiftCell: (shift: EmployeeScheduleShift, findOpen: boolean) => void;
  onConfirmShift: (shift: EmployeeScheduleShift) => Promise<void>;
};

function categoryBadge(category: ScheduleAttentionCategory): { label: string; className: string } {
  switch (category) {
    case "callout":
      return { label: "Call-out", className: "bg-[#FEF2F2] text-[#B91C1C]" };
    case "conflict":
      return { label: "Conflict", className: "bg-[#FFF7ED] text-[#C2410C]" };
    case "unfilled_urgent":
      return { label: "Open <=48h", className: "bg-[#FEF2F2] text-[#B91C1C]" };
    case "unconfirmed_urgent":
      return { label: "Unconfirmed <=48h", className: "bg-[#FFFBEB] text-[#B45309]" };
  }
}

export default function ScheduleAttentionDrawer({
  items,
  busy = false,
  onClose,
  onOpenShiftCell,
  onConfirmShift,
}: ScheduleAttentionDrawerProps) {
  const [tab, setTab] = useState<FilterTab>("all");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const counts = useMemo(() => {
    let callout = 0;
    let coverage = 0;
    let unconfirmed = 0;
    for (const item of items) {
      if (item.category === "callout") callout += 1;
      else if (item.category === "unconfirmed_urgent") unconfirmed += 1;
      else coverage += 1;
    }
    return { all: items.length, callout, coverage, unconfirmed };
  }, [items]);

  const visibleItems = useMemo(() => {
    if (tab === "all") return items;
    if (tab === "callout") return items.filter((item) => item.category === "callout");
    if (tab === "unconfirmed") return items.filter((item) => item.category === "unconfirmed_urgent");
    return items.filter((item) => item.category === "conflict" || item.category === "unfilled_urgent");
  }, [items, tab]);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Needs attention inbox"
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-[440px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
      >
        <div
          className="border-b border-white/10 px-5 pb-3.5 pt-4 text-white"
          style={{
            background: `linear-gradient(135deg, ${BRAND_SECONDARY}, color-mix(in srgb, ${BRAND_SECONDARY} 82%, #000000))`,
          }}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold leading-snug">Needs Attention</h2>
              <p className="mt-0.5 text-xs text-white/75">
                {items.length} item{items.length === 1 ? "" : "s"} in the visible range needing action
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-white/12 text-white transition hover:bg-white/25"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: `All (${counts.all})` },
                { id: "callout", label: `Call-outs (${counts.callout})` },
                { id: "coverage", label: `Gaps & conflicts (${counts.coverage})` },
                { id: "unconfirmed", label: `Unconfirmed (${counts.unconfirmed})` },
              ] as Array<{ id: FilterTab; label: string }>
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setTab(option.id)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  tab === option.id
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "bg-white/14 text-white/85 hover:bg-white/24"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
          {visibleItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center">
              <CheckCircle2 className="mx-auto h-6 w-6 text-[#10B981]" aria-hidden />
              <div className="mt-2 text-sm font-semibold text-[#0F172A]">All clear</div>
              <p className="mt-1 text-xs text-[#64748B]">
                No {tab === "all" ? "urgent scheduling issues" : "items in this category"} for the selected range.
              </p>
            </div>
          ) : (
            visibleItems.map((item) => {
              const badge = categoryBadge(item.category);
              const Icon =
                item.category === "callout"
                  ? PhoneOff
                  : item.category === "unconfirmed_urgent"
                    ? Clock
                    : AlertTriangle;
              return (
                <div
                  key={item.id}
                  className="rounded-[12px] border border-[#E2E8F0] bg-white p-3 transition hover:border-[#CBD5E1]"
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${badge.className}`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${badge.className}`}>
                          {badge.label}
                        </span>
                        <span className="text-[11px] font-semibold text-[#64748B]">
                          {shortShiftRange(item.shift.startTime, item.shift.endTime)}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs font-bold text-[#0F172A]">
                        {item.headline}
                      </div>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-[#475569]">
                        {item.detail}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenShiftCell(
                              item.shift,
                              item.category === "callout" || item.category === "unfilled_urgent",
                            )
                          }
                          style={{ backgroundColor: BRAND_PRIMARY }}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 text-[11.5px] font-semibold text-white transition hover:brightness-95"
                        >
                          <Search className="h-3 w-3" aria-hidden />
                          {item.category === "callout" || item.category === "unfilled_urgent"
                            ? "Find replacement"
                            : "Open shift"}
                        </button>
                        {item.category === "unconfirmed_urgent" ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onConfirmShift(item.shift)}
                            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 text-[11.5px] font-semibold text-[#047857] transition hover:bg-[#D1FAE5] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden />
                            Mark confirmed
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
