"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDownIcon, Search } from "lucide-react";
import { CandidateListAvatar } from "@/app/admin_recruiter/components/CandidateListAvatar";

export type ApplicantSearchOption = {
  id: string;
  name: string;
  /** Email or job title that separates applicants who share a name. */
  detail?: string;
  status: string;
};

type ApplicantSearchSelectProps = {
  value: string;
  options: ApplicantSearchOption[];
  onChange: (id: string) => void;
  label?: string;
};

const OPTION_ACTIVE = "bg-[color-mix(in_srgb,var(--brand-primary,#bc8b41)_8%,white)]";

function matches(option: ApplicantSearchOption, query: string): boolean {
  if (!query) return true;
  return `${option.name} ${option.detail ?? ""} ${option.status}`.toLowerCase().includes(query);
}

function StatusPill({ status }: { status: string }) {
  if (!status) return null;
  return (
    <span className="shrink-0 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-xs font-medium capitalize text-[#475569]">
      {status}
    </span>
  );
}

/** Searchable applicant picker for the Schedule Interview modal. */
export function ApplicantSearchSelect({ value, options, onChange, label = "Applicant" }: ApplicantSearchSelectProps) {
  const baseId = useId();
  const labelId = `${baseId}-label`;
  const listboxId = `${baseId}-listbox`;
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = options.find((option) => option.id === value) ?? null;
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(
    () => options.filter((option) => matches(option, normalizedQuery)),
    [options, normalizedQuery]
  );

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const selectedIndex = filtered.findIndex((option) => option.id === value);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
    // Only reset when the menu opens; typing resets the index separately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    item?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  function choose(id: string) {
    onChange(id);
    setOpen(false);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = filtered[activeIndex];
      if (option) choose(option.id);
    } else if (event.key === "Escape") {
      // Close only the menu, not the surrounding modal.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  const activeOption = filtered[activeIndex];

  return (
    <div className="mb-4">
      <span id={labelId} className="mb-1.5 block text-sm font-semibold text-[#1F2937]">
        {label}
      </span>
      <div ref={rootRef} className="relative">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-labelledby={labelId}
          onClick={() => setOpen((current) => !current)}
          className={`flex min-h-[52px] w-full cursor-pointer items-center gap-3 rounded-lg border bg-white px-3 py-2 text-left transition ${
            open
              ? "border-[color:var(--brand-primary,#bc8b41)] ring-2 ring-[color-mix(in_srgb,var(--brand-primary,#bc8b41)_18%,white)]"
              : "border-[#CBD5E1] hover:border-[color-mix(in_srgb,var(--brand-primary,#bc8b41)_40%,#CBD5E1)]"
          }`}
        >
          {selected ? (
            <>
              <CandidateListAvatar name={selected.name} className="h-9 w-9 text-sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-[#1F2937]">{selected.name}</span>
                {selected.detail ? (
                  <span className="block truncate text-xs text-[#64748B]">{selected.detail}</span>
                ) : null}
              </span>
              <StatusPill status={selected.status} />
            </>
          ) : (
            <span className="min-w-0 flex-1 truncate text-sm text-[#94A3B8]">Select applicant</span>
          )}
          <ChevronDownIcon
            className={`size-4 shrink-0 text-[#64748B] transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>

        {open ? (
          <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-[#E2E8F0] bg-white shadow-lg">
            <div className="border-b border-[#ECF1F9] p-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  aria-hidden
                />
                <input
                  ref={searchRef}
                  type="search"
                  role="combobox"
                  aria-label="Search applicants"
                  aria-expanded
                  aria-controls={listboxId}
                  aria-autocomplete="list"
                  aria-activedescendant={activeOption ? `${baseId}-option-${activeOption.id}` : undefined}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Search by name, email, or job"
                  className="h-10 w-full rounded-md border border-[#E2E8F0] bg-white py-2 pl-9 pr-3 text-sm text-[#1F2937] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary,#bc8b41)]"
                />
              </div>
              <p className="mt-1.5 px-1 text-xs text-[#64748B]" aria-live="polite">
                {normalizedQuery
                  ? `${filtered.length} of ${options.length} applicants`
                  : `${options.length} applicants`}
              </p>
            </div>

            <ul ref={listRef} id={listboxId} role="listbox" aria-labelledby={labelId} className="max-h-64 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <li className="px-3 py-6 text-center text-sm text-[#64748B]">
                  {options.length === 0 ? "No applicants available." : "No applicants match your search."}
                </li>
              ) : (
                filtered.map((option, index) => {
                  const isSelected = option.id === value;
                  return (
                    <li
                      key={option.id}
                      id={`${baseId}-option-${option.id}`}
                      data-index={index}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(option.id)}
                      className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${index === activeIndex ? OPTION_ACTIVE : ""}`}
                    >
                      <CandidateListAvatar name={option.name} className="h-8 w-8 text-xs" />
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block truncate text-sm ${
                            isSelected ? "font-semibold text-[color:var(--brand-primary,#bc8b41)]" : "font-medium text-[#1F2937]"
                          }`}
                        >
                          {option.name}
                        </span>
                        {option.detail ? (
                          <span className="block truncate text-xs text-[#64748B]">{option.detail}</span>
                        ) : null}
                      </span>
                      <StatusPill status={option.status} />
                      {isSelected ? (
                        <Check className="h-4 w-4 shrink-0 text-[color:var(--brand-primary,#bc8b41)]" aria-hidden />
                      ) : null}
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
