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

type SingleProps = {
  multiple?: false;
  value: string;
  values?: never;
  onChange: (value: string) => void;
  onMultiChange?: never;
};

type MultiProps = {
  multiple: true;
  value?: never;
  values: string[];
  onChange?: never;
  onMultiChange: (values: string[]) => void;
};

type Props = (SingleProps | MultiProps) & {
  id?: string;
  label?: string;
  options: SearchableDropdownOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  searchable?: boolean;
  allowClear?: boolean;
  clearLabel?: string;
  clearValue?: string;
  buttonClassName?: string;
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

export default function SearchableDropdown(props: Props) {
  const {
    id,
    label,
    options,
    placeholder = "Select an option",
    searchPlaceholder = "Type to search...",
    emptyText = "No matching options",
    disabled = false,
    searchable = true,
    allowClear = false,
    clearLabel = "All",
    clearValue = "all",
    buttonClassName = "",
    className = "",
  } = props;
  const isMultiple = props.multiple === true;
  const singleValue = isMultiple ? "" : props.value;
  const rawMultiValues = props.multiple === true ? props.values : null;
  const multiValues = useMemo(
    () => rawMultiValues ?? [],
    [rawMultiValues]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => (isMultiple ? null : options.find((opt) => opt.value === singleValue) ?? null),
    [isMultiple, options, singleValue]
  );

  const selectedMultiOptions = useMemo(() => {
    if (!isMultiple) return [];
    const set = new Set(multiValues);
    return options.filter((opt) => set.has(opt.value));
  }, [isMultiple, multiValues, options]);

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
    if (searchable) {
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
    }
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
  }, [open, searchable]);

  const toggleMultiValue = (optionValue: string) => {
    if (!props.multiple) return;
    const exists = props.values.includes(optionValue);
    const next = exists
      ? props.values.filter((v) => v !== optionValue)
      : [...props.values, optionValue];
    props.onMultiChange(next);
  };

  const triggerLabel = isMultiple
    ? selectedMultiOptions.length === 0
      ? placeholder
      : selectedMultiOptions.length === 1
        ? selectedMultiOptions[0].label
        : `${selectedMultiOptions.length} workers selected (${selectedMultiOptions[0].label} +${selectedMultiOptions.length - 1})`
    : selected
      ? selected.label
      : placeholder;

  const hasSelection = isMultiple ? selectedMultiOptions.length > 0 : Boolean(selected);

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
        className={`flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-[#D8E0EA] bg-white pl-3.5 pr-3.5 text-left text-sm text-[#0F172A] outline-none transition hover:border-[#94A3B8] focus:border-[color:var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_16%,transparent)] disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:text-[#94A3B8] ${buttonClassName}`}
      >
        <span className={`min-w-0 flex-1 truncate ${hasSelection ? "font-medium text-[#0F172A]" : "text-[#64748B]"}`}>
          {triggerLabel}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 pl-1">
          {!isMultiple && selected?.subtitle ? (
            <span className="hidden max-w-[140px] truncate text-xs text-[#64748B] sm:inline">
              {selected.subtitle}
            </span>
          ) : null}
          {allowClear && !isMultiple && singleValue && singleValue !== clearValue ? (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                props.onChange(clearValue);
                setOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  props.onChange(clearValue);
                  setOpen(false);
                }
              }}
              className="rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          ) : null}
          {isMultiple && selectedMultiOptions.length > 0 ? (
            <span className="shrink-0 rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
              {selectedMultiOptions.length}
            </span>
          ) : null}
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#64748B] transition ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
        </span>
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={label || placeholder}
          aria-multiselectable={isMultiple || undefined}
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-[0_18px_36px_rgba(15,23,42,0.18)]"
        >
          {searchable || isMultiple ? (
            <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
              {searchable ? (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="h-8 w-full rounded-md border border-[#D8E0EA] bg-white pl-8 pr-2.5 text-xs text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)]"
                  />
                </div>
              ) : null}
              {isMultiple && options.length > 0 ? (
                <div className={`${searchable ? "mt-2" : ""} flex items-center justify-between gap-2 px-0.5 text-[11px]`}>
                  <span className="font-medium text-[#64748B]">
                    {selectedMultiOptions.length} of {options.length} selected
                  </span>
                  <div className="flex items-center gap-2.5">
                    {filtered.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (!props.multiple) return;
                          const next = Array.from(
                            new Set([...props.values, ...filtered.map((opt) => opt.value)])
                          );
                          props.onMultiChange(next);
                        }}
                        className="cursor-pointer font-semibold text-[color:var(--brand-secondary,#012352)] hover:underline"
                      >
                        Select {query.trim() ? "matching" : "all"} ({filtered.length})
                      </button>
                    ) : null}
                    {selectedMultiOptions.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (props.multiple) props.onMultiChange([]);
                        }}
                        className="cursor-pointer font-semibold text-[#64748B] hover:text-[#0F172A] hover:underline"
                      >
                        Clear
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      className="cursor-pointer rounded bg-[#0F172A] px-2 py-0.5 font-semibold text-white hover:bg-[#1E293B]"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="max-h-56 overflow-y-auto py-1">
            {allowClear && !isMultiple ? (
              <button
                type="button"
                role="option"
                aria-selected={singleValue === clearValue || singleValue === ""}
                onClick={() => {
                  props.onChange(clearValue);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm ${
                  singleValue === clearValue || singleValue === ""
                    ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] font-medium text-[#0F172A]"
                    : "text-[#334155] hover:bg-[#F8FAFC]"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{clearLabel}</span>
                {singleValue === clearValue || singleValue === "" ? (
                  <Check className="h-4 w-4 shrink-0 text-[color:var(--brand-primary)]" />
                ) : null}
              </button>
            ) : null}

            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[#64748B]">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const isSelected = isMultiple
                  ? multiValues.includes(opt.value)
                  : opt.value === singleValue;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      if (isMultiple) {
                        toggleMultiValue(opt.value);
                      } else {
                        props.onChange(opt.value);
                        setOpen(false);
                      }
                    }}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition ${
                      isSelected
                        ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_10%,white)] text-[#0F172A]"
                        : "text-[#1E293B] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    {isMultiple ? (
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                          isSelected
                            ? "border-[color:var(--brand-primary)] bg-[color:var(--brand-primary)] text-white"
                            : "border-[#CBD5E1] bg-white text-transparent"
                        }`}
                        aria-hidden
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                    ) : null}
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
                    {!isMultiple && isSelected ? (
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
