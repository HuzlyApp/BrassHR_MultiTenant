"use client";

import { Bell, Copy, Repeat, Wand2, X } from "lucide-react";

type ScheduleBulkBarProps = {
  count: number;
  busy?: boolean;
  onCopy: () => void;
  onRepeat: () => void;
  onAutoFill: () => void;
  onPostOpen: () => void;
  onClear: () => void;
};

export default function ScheduleBulkBar({
  count,
  busy = false,
  onCopy,
  onRepeat,
  onAutoFill,
  onPostOpen,
  onClear,
}: ScheduleBulkBarProps) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-14 z-30 flex justify-center px-3">
      <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-[12px] bg-[color:var(--brand-secondary,#012352)] px-3 py-2 text-white shadow-[0_8px_24px_rgba(1,35,82,0.35)]">
        <b className="mr-1 text-sm">
          {count} cell{count === 1 ? "" : "s"} selected
        </b>
        <button type="button" disabled={busy} onClick={onCopy} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-white/20 bg-white/10 px-2.5 text-xs font-semibold hover:bg-white/20 disabled:opacity-60">
          <Copy className="h-3.5 w-3.5" />
          Copy
        </button>
        <button type="button" disabled={busy} onClick={onRepeat} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-white/20 bg-white/10 px-2.5 text-xs font-semibold hover:bg-white/20 disabled:opacity-60">
          <Repeat className="h-3.5 w-3.5" />
          Repeat
        </button>
        <button type="button" disabled={busy} onClick={onAutoFill} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-white/20 bg-white/10 px-2.5 text-xs font-semibold hover:bg-white/20 disabled:opacity-60">
          <Wand2 className="h-3.5 w-3.5" />
          Auto-fill
        </button>
        <button type="button" disabled={busy} onClick={onPostOpen} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-2.5 text-xs font-semibold hover:brightness-95 disabled:opacity-60">
          <Bell className="h-3.5 w-3.5" />
          Post as open shifts
        </button>
        <button type="button" onClick={onClear} aria-label="Clear selection" className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border border-white/20 bg-white/10 hover:bg-white/20">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
