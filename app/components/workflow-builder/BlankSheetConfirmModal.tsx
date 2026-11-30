"use client";

import { useEffect } from "react";

type WorkflowConfirmModalProps = {
  open: boolean;
  title: string;
  message: string;
  busy?: boolean;
  /** When true, Yes uses a destructive (red) style — e.g. delete workflow. */
  destructive?: boolean;
  onNo: () => void;
  onYes: () => void;
};

/** Shared Yes/No confirm for workflow builder actions (blank sheet, delete, etc.). */
export function BlankSheetConfirmModal({
  open,
  title,
  message,
  busy = false,
  destructive = false,
  onNo,
  onYes,
}: WorkflowConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onNo();
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, busy, onNo]);

  if (!open) return null;

  const yesClass = destructive
    ? "inline-flex h-10 min-w-[88px] items-center justify-center rounded-lg bg-[#DC2626] px-4 text-sm font-semibold text-white transition hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-50"
    : "inline-flex h-10 min-w-[88px] items-center justify-center rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-semibold text-white transition hover:brightness-[0.97] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/40 px-4 py-8"
      role="presentation"
      onClick={() => {
        if (!busy) onNo();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-confirm-title"
        className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="workflow-confirm-title" className="text-lg font-semibold text-[#101828]">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-5 text-[#475569]">{message}</p>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onNo}
            className="inline-flex h-10 min-w-[88px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
          >
            No
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onYes}
            className={yesClass}
          >
            {busy ? "Working…" : "Yes"}
          </button>
        </div>
      </div>
    </div>
  );
}
