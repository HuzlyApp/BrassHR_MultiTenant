"use client";

import { Check, ChevronDown, Search } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import { brandingToCssVars } from "@/lib/tenant/tenant-branding";
import { JOB_FORM_SURFACE_CLASS } from "./job-form-shared";

const MENU_MAX_HEIGHT = 288;
const MENU_GAP = 6;
const AUTOMATIC_LABEL = "Use automatic mapping";

type WorkflowOption = { id: string; name: string };

type WorkflowOverrideSelectProps = {
  id?: string;
  workflows: WorkflowOption[];
  selectedWorkflowId: string | null;
  isManual: boolean;
  hasError?: boolean;
  onSelectWorkflow: (workflowId: string) => void;
  onResetToAutomatic?: () => void;
};

/** Searchable SaaS dropdown for manually overriding or resetting a job's assigned workflow. */
export function WorkflowOverrideSelect({
  id = "workflow-override",
  workflows,
  selectedWorkflowId,
  isManual,
  hasError = false,
  onSelectWorkflow,
  onResetToAutomatic,
}: WorkflowOverrideSelectProps) {
  const branding = useTenantBranding();
  const brandVars = useMemo(
    () => brandingToCssVars(branding) as CSSProperties,
    [branding]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({
    position: "fixed",
    visibility: "hidden",
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedWorkflow = useMemo(
    () =>
      isManual && selectedWorkflowId
        ? workflows.find((item) => item.id === selectedWorkflowId) ?? null
        : null,
    [isManual, selectedWorkflowId, workflows]
  );

  const normalizedQuery = query.trim().toLowerCase();
  const showAutomaticOption =
    !normalizedQuery || AUTOMATIC_LABEL.toLowerCase().includes(normalizedQuery);
  const filteredWorkflows = useMemo(() => {
    if (!normalizedQuery) return workflows;
    return workflows.filter((item) => item.name.toLowerCase().includes(normalizedQuery));
  }, [normalizedQuery, workflows]);

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    searchInputRef.current?.focus();
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuHeight = Math.min(
        MENU_MAX_HEIGHT,
        menuRef.current?.offsetHeight || MENU_MAX_HEIGHT
      );
      const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP;
      const spaceAbove = rect.top - MENU_GAP;
      const openUpward = spaceBelow < menuHeight && spaceAbove > spaceBelow;
      const top = openUpward
        ? Math.max(MENU_GAP, rect.top - menuHeight - MENU_GAP)
        : Math.min(rect.bottom + MENU_GAP, Math.max(MENU_GAP, window.innerHeight - menuHeight - MENU_GAP));
      const width = rect.width;
      const left = Math.max(
        MENU_GAP,
        Math.min(rect.left, Math.max(MENU_GAP, window.innerWidth - width - MENU_GAP))
      );

      setMenuStyle({
        position: "fixed",
        top,
        left,
        width,
        maxHeight: MENU_MAX_HEIGHT,
        zIndex: 200,
        visibility: "visible",
        ...brandVars,
      });
    };

    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, filteredWorkflows.length, showAutomaticOption, brandVars]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function selectAutomatic() {
    onResetToAutomatic?.();
    setOpen(false);
  }

  function selectWorkflow(workflowId: string) {
    onSelectWorkflow(workflowId);
    setOpen(false);
  }

  const triggerLabel = selectedWorkflow?.name ?? AUTOMATIC_LABEL;
  const hasManualSelection = Boolean(isManual && selectedWorkflow);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-controls={`${id}-listbox`}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-invalid={hasError}
        onClick={() => setOpen((current) => !current)}
        className={`${JOB_FORM_SURFACE_CLASS} flex h-10 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left outline-none transition focus:border-[color:var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_12%,transparent)] ${
          hasError
            ? "border-rose-400 text-[#334155]"
            : open
              ? "border-[color:var(--brand-primary)] ring-2 ring-[color:color-mix(in_srgb,var(--brand-primary)_12%,transparent)]"
              : ""
        } ${hasManualSelection ? "text-[#334155]" : "text-[#64748B]"}`}
      >
        <span className="min-w-0 flex-1 truncate">{triggerLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#94A3B8] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              style={menuStyle}
              className="flex flex-col overflow-hidden rounded-xl border border-[#CBD5E1] bg-white shadow-lg"
            >
              <div className="relative border-b border-[#E2E8F0] p-2">
                <Search
                  className="pointer-events-none absolute left-4.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                  aria-hidden
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    if (filteredWorkflows.length === 1 && !showAutomaticOption) {
                      selectWorkflow(filteredWorkflows[0]!.id);
                    }
                  }}
                  placeholder="Search workflows..."
                  aria-label="Search workflows"
                  className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] pl-8 pr-3 text-sm text-[#334155] placeholder:text-[#94A3B8] outline-none transition focus:border-[color:var(--brand-primary)] focus:bg-white focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_12%,transparent)]"
                />
              </div>

              <div
                id={`${id}-listbox`}
                role="listbox"
                className="job-form-scroll min-h-0 max-h-56 flex-1 overflow-y-auto py-1"
              >
                {showAutomaticOption ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={!hasManualSelection}
                    onClick={selectAutomatic}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                      !hasManualSelection
                        ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_8%,white)] font-medium text-[color:var(--brand-primary)]"
                        : "text-[#334155] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{AUTOMATIC_LABEL}</span>
                    {!hasManualSelection ? (
                      <Check
                        className="h-4 w-4 shrink-0 text-[color:var(--brand-primary)]"
                        aria-hidden
                      />
                    ) : null}
                  </button>
                ) : null}

                {filteredWorkflows.map((item) => {
                  const selected = Boolean(isManual && selectedWorkflowId === item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => selectWorkflow(item.id)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                        selected
                          ? "bg-[color:color-mix(in_srgb,var(--brand-primary)_8%,white)] font-medium text-[color:var(--brand-primary)]"
                          : "text-[#334155] hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {selected ? (
                        <Check
                          className="h-4 w-4 shrink-0 text-[color:var(--brand-primary)]"
                          aria-hidden
                        />
                      ) : null}
                    </button>
                  );
                })}

                {!showAutomaticOption && filteredWorkflows.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-[#64748B]">
                    No workflows match your search.
                  </p>
                ) : null}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
