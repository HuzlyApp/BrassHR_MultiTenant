"use client";

import { useEffect } from "react";
import { Clock, Repeat, X } from "lucide-react";
import { formatShortDate } from "@/lib/assignments/status";
import type { BecomingAvailableWorker } from "@/lib/assignments/types";

type Props = {
  open: boolean;
  edition: "staffing" | "smb";
  workers: BecomingAvailableWorker[];
  canEdit: boolean;
  onClose: () => void;
  onRedeploy: (worker: BecomingAvailableWorker) => void;
};

export default function BecomingAvailableModal({
  open,
  edition,
  workers,
  canEdit,
  onClose,
  onRedeploy,
}: Props) {
  const isSmb = edition === "smb";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-70 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="becoming-available-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_48px_rgba(15,23,42,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#E2E8F0] px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[color:var(--brand-primary)]" />
              <h2 id="becoming-available-title" className="text-lg font-semibold text-[#0F172A]">
                Becoming Available (Next 30 Days)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {isSmb
                ? "Employees whose current assignment ends within 30 days."
                : "Placed workers whose current assignment ends within 30 days — ready to redeploy."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close becoming available modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {workers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-6 py-10 text-center text-sm text-[#64748B]">
              No assignments are ending within the next 30 days.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">
              {workers.map((item) => (
                <div
                  key={item.assignmentId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#0F172A]">
                        {item.workerName}
                      </span>
                      {item.position ? (
                        <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 text-xs font-medium text-[#334155]">
                          {item.position}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-[#64748B]">
                      {[
                        !isSmb ? item.clientName : null,
                        item.facilityName,
                        item.departmentName,
                      ]
                        .filter(Boolean)
                        .join(" › ")}{" "}
                      · Ends {formatShortDate(item.endDate)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        item.daysRemaining <= 7
                          ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
                          : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                      }`}
                    >
                      {item.daysRemaining === 0
                        ? "Ends today"
                        : `In ${item.daysRemaining} ${item.daysRemaining === 1 ? "day" : "days"}`}
                    </span>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => onRedeploy(item)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-3 text-xs font-semibold text-white hover:opacity-90"
                      >
                        <Repeat className="h-3.5 w-3.5" />
                        Redeploy
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
