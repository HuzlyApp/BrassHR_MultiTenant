"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export default function LocationClientFilter({
  value,
  clients,
  onChange,
}: {
  value: string;
  clients: Array<{ id: string; name: string }>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedLabel = value === "all" ? "All clients" : clients.find((client) => client.id === value)?.name ?? "All clients";
  const options = [{ id: "all", name: "All clients" }, ...clients];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative min-w-[200px] lg:w-60">
      <button
        type="button"
        aria-label="Client"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg border border-[#D8E0EA] bg-white py-0 pl-3 pr-3 text-left text-sm text-[#0F172A] outline-none transition hover:border-[#94A3B8] focus:border-(--brand-primary) focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_16%,transparent)]"
      >
        <span className="min-w-0 flex-1 truncate">{selectedLabel}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-[#64748B] transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label="Client"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-64 overflow-auto rounded-xl border border-[#E2E8F0] bg-white py-1.5 shadow-[0_12px_28px_rgba(15,23,42,0.12)]"
        >
          {options.map((option) => {
            const selected = option.id === value;
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(option.id);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm ${
                  selected
                    ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] font-medium text-[#0F172A]"
                    : "text-[#334155] hover:bg-[#F8FAFC]"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{option.name}</span>
                {selected ? <Check className="h-4 w-4 shrink-0 text-(--brand-primary)" aria-hidden /> : <span className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
