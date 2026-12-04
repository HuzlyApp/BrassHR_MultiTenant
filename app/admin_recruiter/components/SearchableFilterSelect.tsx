"use client";

import { Check, ChevronDown, Search, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export const SEARCHABLE_FILTER_MENU_ATTR = "data-searchable-filter-menu";

export type SearchableFilterOption = {
  value: string;
  label: string;
};

type SearchableFilterSelectProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchableFilterOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  disabled?: boolean;
};

type MenuPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

/**
 * Full-width filter-modal select with in-menu search + Reset when typing.
 * Use for long dynamic lists (Jobs, Locations).
 */
export function SearchableFilterSelect({
  label,
  value,
  onChange,
  options,
  placeholder = "All",
  searchPlaceholder = "Search…",
  emptyMessage = "No matches",
  disabled = false,
}: SearchableFilterSelectProps) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<MenuPosition | null>(null);

  const selectedLabel = useMemo(() => {
    if (!value) return placeholder;
    return options.find((option) => option.value === value)?.label ?? placeholder;
  }, [options, placeholder, value]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) ||
        option.value.toLowerCase().includes(needle),
    );
  }, [options, query]);

  function updatePosition() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 4;
    const preferredHeight = 280;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, Math.min(preferredHeight, openUpward ? spaceAbove : spaceBelow));
    setPosition({
      top: openUpward ? Math.max(8, rect.top - gap - maxHeight) : rect.bottom + gap,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: rect.width,
      maxHeight,
    });
  }

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
    function onReposition(event?: Event) {
      const target = event?.target;
      if (target instanceof Node && menuRef.current?.contains(target)) return;
      updatePosition();
    }
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
      setQuery("");
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (query.trim()) {
          setQuery("");
          return;
        }
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, query]);

  function selectValue(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  const menu =
    open && position
      ? createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="listbox"
            aria-label={label}
            {...{ [SEARCHABLE_FILTER_MENU_ATTR]: "" }}
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              zIndex: 400,
            }}
            className="flex flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
          >
            <div className="shrink-0 border-b border-[#E5E7EB] bg-white p-2">
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                    aria-hidden
                  />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => event.stopPropagation()}
                    placeholder={searchPlaceholder}
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white py-1.5 pl-8 pr-3 text-xs text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)]"
                  />
                </div>
                {query.trim() ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#475569] transition hover:bg-[#F8FAFC]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                    Reset
                  </button>
                ) : null}
              </div>
            </div>

            <div
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
              onWheel={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                role="option"
                aria-selected={!value}
                onClick={() => selectValue("")}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition hover:bg-[#F8FAFC] ${
                  !value ? "bg-[#F1F5F9] font-semibold text-[#0F172A]" : "font-medium text-[#64748B]"
                }`}
              >
                <span className="truncate">{placeholder}</span>
                {!value ? <Check className="h-3.5 w-3.5 text-[color:var(--brand-primary)]" /> : null}
              </button>

              {filtered.length ? (
                filtered.map((option) => {
                  const selected = option.value === value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      title={option.label}
                      onClick={() => selectValue(option.value)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition hover:bg-[#F8FAFC] ${
                        selected
                          ? "bg-[#F1F5F9] font-semibold text-[#0F172A]"
                          : "font-medium text-[#334155]"
                      }`}
                    >
                      <span className="truncate">{option.label}</span>
                      {selected ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[color:var(--brand-primary)]" />
                      ) : null}
                    </button>
                  );
                })
              ) : (
                <p className="px-3 py-6 text-center text-xs text-[#94A3B8]">
                  {query.trim() ? `${emptyMessage} for “${query.trim()}”.` : emptyMessage}
                </p>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className="relative flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium text-[#6B7280]">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => !current);
        }}
        className={`flex h-11 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3 text-left text-sm transition hover:bg-zinc-50 focus:border-[color:var(--brand-primary)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
          value ? "font-medium text-[#111827]" : "font-normal text-[#9CA3AF]"
        }`}
      >
        <span className="min-w-0 truncate">{selectedLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#94A3B8] transition ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>
      {menu}
    </div>
  );
}

/** Use on Radix Dialog.Content so portaled filter menus stay interactive. */
export function preventDialogDismissForSearchableFilterMenu(event: unknown): void {
  if (!event || typeof event !== "object") return;
  const dismissEvent = event as {
    target?: EventTarget | null;
    preventDefault?: () => void;
  };
  const target = dismissEvent.target ?? null;
  if (!(target instanceof Element)) return;
  if (target.closest(`[${SEARCHABLE_FILTER_MENU_ATTR}]`)) {
    dismissEvent.preventDefault?.();
  }
}
