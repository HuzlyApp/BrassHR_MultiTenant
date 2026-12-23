"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

export type SearchableDropdownOption = {
  value: string;
  label: string;
  subtitle?: string | null;
  badge?: string | null;
  badgeTone?: "green" | "amber" | "blue" | "slate";
  searchText?: string;
};

type Props = {
  id?: string;
  label?: string;
  value: string;
  options: SearchableDropdownOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowClear?: boolean;
  clearLabel?: string;
  onChange: (value: string) => void;
  className?: string;
};

function badgeClass(tone: SearchableDropdownOption["badgeTone"]): string {
  switch (tone) {
    case "green":
      return "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]";
    case "amber":
      return "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]";
    case "blue":
      return "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]";
    default:
      return "bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]";
  }
}

export default function SearchableDropdown({
  id,
  label,
  value,
  options,
  placeholder = "Select an option",
  searchPlaceholder = "Type to search...",
  emptyText = "No matching options",
  disabled = false,
  allowClear = false,
  clearLabel = "All",
  onChange,
  className = "",
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const haystack = [opt.label, opt.subtitle, opt.badge, opt.searchText]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => searchRef.current?.focus(), 20);
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={label || placeholder}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((cur) => !cur)}
        className="flex h-10 w-full items-center gap-2 rounded-lg border border-[#D8E0EA] bg-white px-3 text-left text-sm text-[#0F172A] outline-none transition hover:border-[#94A3B8] focus:border-[color:var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_16%,transparent)] disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:text-[#94A3B8]"
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? "text-[#0F172A]" : "text-[#64748B]"}`}>
          {selected ? selected.label : placeholder}
        </span>
        {selected?.subtitle ? (
          <span className="hidden max-w-[140px] truncate text-xs text-[#64748B] sm:inline">
            {selected.subtitle}
          </span>
        ) : null}
        {allowClear && value && value !== "all" ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear selection"
            onClick={(e) => {
              e.stopPropagation();
              onChange("all");
              setOpen(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onChange("all");
                setOpen(false);
              }
            }}
            className="rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        ) : null}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#64748B] transition ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={label || placeholder}
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_14px_32px_rgba(15,23,42,0.14)]"
        >
          <div className="border-b border-[#F1F5F9] p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-md border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-2.5 text-xs text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)] focus:bg-white"
              />
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {allowClear ? (
              <button
                type="button"
                role="option"
                aria-selected={value === "all" || value === ""}
                onClick={() => {
                  onChange("all");
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${
                  value === "all" || value === ""
                    ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] font-medium text-[#0F172A]"
                    : "text-[#334155] hover:bg-[#F8FAFC]"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{clearLabel}</span>
                {value === "all" || value === "" ? (
                  <Check className="h-4 w-4 shrink-0 text-[color:var(--brand-primary)]" />
                ) : null}
              </button>
            ) : null}

            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#64748B]">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition ${
                      isSelected
                        ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] text-[#0F172A]"
                        : "text-[#1E293B] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className={`truncate ${isSelected ? "font-semibold" : "font-medium"}`}>
                        {opt.label}
                      </div>
                      {opt.subtitle ? (
                        <div className="truncate text-xs text-[#64748B]">{opt.subtitle}</div>
                      ) : null}
                    </div>
                    {opt.badge ? (
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeClass(opt.badgeTone)}`}
                      >
                        {opt.badge}
                      </span>
                    ) : null}
                    {isSelected ? (
                      <Check className="h-4 w-4 shrink-0 text-[color:var(--brand-primary)]" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
