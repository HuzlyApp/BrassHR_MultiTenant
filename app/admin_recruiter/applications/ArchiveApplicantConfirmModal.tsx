"use client";

import { useEffect } from "react";

type ArchiveApplicantConfirmModalProps = {
  open: boolean;
  busy?: boolean;
  /** One name, or a short summary for bulk (e.g. "3 candidates"). */
  subjectLabel: string;
  count?: number;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ArchiveApplicantConfirmModal({
  open,
  busy = false,
  subjectLabel,
  count = 1,
  onCancel,
  onConfirm,
}: ArchiveApplicantConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  const plural = count > 1;
  const title = plural ? "Archive applicants?" : "Archive applicant?";
  const body = plural
    ? `Archive ${subjectLabel}? They will move to the Archived Applicants list.`
    : `Archive ${subjectLabel}? They will move to the Archived Applicants list.`;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-black/40 px-4 py-8"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="archive-applicant-title"
        className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="archive-applicant-title" className="text-lg font-semibold text-[#101828]">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-5 text-[#475569]">{body}</p>

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-lg bg-[#0F2744] px-4 py-2 text-sm font-medium text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Archiving…" : plural ? "Archive applicants" : "Archive applicant"}
          </button>
        </div>
      </div>
    </div>
  );
}
