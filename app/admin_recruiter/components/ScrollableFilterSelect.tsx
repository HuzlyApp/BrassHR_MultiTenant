"use client";

import { Search, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";

const MENU_MAX_HEIGHT = 280;
const MENU_MIN_WIDTH = 180;

type ScrollableFilterSelectProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
  className?: string;
  /** Trigger width; menu grows to fit long labels. */
  triggerClassName?: string;
  /** Enable in-menu search for long option lists (Jobs, Locations). */
  searchable?: boolean;
  searchPlaceholder?: string;
};

function ChevronDownIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden className="shrink-0">
      <path
        d="M4 6.5L8 10.5L12 6.5"
        stroke="#94A3B8"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Toolbar filter that opens a scrollable menu below the trigger
 * (native &lt;select&gt; cannot force direction or max-height reliably).
 */
export function ScrollableFilterSelect({
  value,
  onChange,
  placeholder,
  options,
  ariaLabel,
  className = "",
  triggerClassName = "w-[150px]",
  searchable = false,
  searchPlaceholder = "Search…",
}: ScrollableFilterSelectProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({ visibility: "hidden" });

  const display = options.find((option) => option.value === value)?.label ?? placeholder;

  const filtered = useMemo(() => {
    if (!searchable) return options;
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) ||
        option.value.toLowerCase().includes(needle),
    );
  }, [options, query, searchable]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const maxHeight = Math.max(140, Math.min(MENU_MAX_HEIGHT, spaceBelow));
    const width = Math.max(MENU_MIN_WIDTH, searchable ? Math.max(rect.width, 220) : rect.width);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));

    setMenuStyle({
      position: "fixed",
      top: rect.bottom + 4,
      left,
      width,
      maxHeight,
      visibility: "visible",
    });
  }, [searchable]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, options.length, searchable]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    if (searchable) {
      const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [open, searchable]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
      setQuery("");
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (searchable && query.trim()) {
        setQuery("");
        return;
      }
      setOpen(false);
      setQuery("");
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, query, searchable]);

  function closeMenu() {
    setOpen(false);
    setQuery("");
  }

  const menu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={menuStyle}
            className="z-[200] flex flex-col overflow-hidden rounded-lg border border-[#E5E7EB] bg-white text-left shadow-lg"
          >
            {searchable ? (
              <div className="shrink-0 border-b border-[#E5E7EB] bg-white p-2">
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1">
                    <Search
                      className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                      aria-hidden
                    />
                    <input
                      ref={searchRef}
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={searchPlaceholder}
                      className="h-8 w-full rounded-md border border-[#CBD5E1] bg-white py-1 pl-7 pr-2 text-xs text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)]"
                    />
                  </div>
                  {query.trim() ? (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 text-[11px] font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                    >
                      <X className="h-3 w-3" aria-hidden />
                      Reset
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-y-auto py-1">
              <button
                type="button"
                role="option"
                aria-selected={!value}
                onClick={() => {
                  onChange("");
                  closeMenu();
                }}
                className={`flex w-full px-3 py-2 text-left text-xs leading-4 transition hover:bg-[#F8FAFC] ${
                  !value ? "bg-[#F1F5F9] font-medium text-[#0F172A]" : "text-[#64748B]"
                }`}
              >
                {placeholder}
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
                      onClick={() => {
                        onChange(option.value);
                        closeMenu();
                      }}
                      className={`flex w-full px-3 py-2 text-left text-xs leading-4 transition hover:bg-[#F8FAFC] ${
                        selected ? "bg-[#F1F5F9] font-medium text-[#0F172A]" : "text-[#334155]"
                      }`}
                      title={option.label}
                    >
                      <span className="truncate">{option.label}</span>
                    </button>
                  );
                })
              ) : (
                <p className="px-3 py-4 text-center text-xs text-[#94A3B8]">
                  {query.trim() ? `No matches for “${query.trim()}”.` : "No options"}
                </p>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className={`relative shrink-0 ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() =>
          setOpen((current) => {
            if (current) setQuery("");
            return !current;
          })
        }
        className={`inline-flex h-8 shrink-0 items-center gap-1 overflow-hidden rounded-lg border border-[#CBD5E1] bg-white pl-3.5 pr-2 text-left transition hover:bg-zinc-50 focus:border-[color:var(--brand-primary)] focus:outline-none ${triggerClassName}`}
      >
        <span
          className={`min-w-0 flex-1 truncate text-xs font-normal leading-4 ${
            value ? "text-[#374151]" : "text-[#64748B]"
          }`}
        >
          {display}
        </span>
        <ChevronDownIcon />
      </button>
      {menu}
    </div>
  );
}
