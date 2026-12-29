"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  CalendarDays,
  ChartColumn,
  Clock,
  Copy,
  Ellipsis,
  Keyboard,
  List,
  Plus,
  Printer,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  Wand2,
  Bookmark,
  LayoutGrid,
} from "lucide-react";
import { brandScaledFontSize } from "@/lib/tenant/tenant-branding";

export type ScheduleMoreAction =
  | "open-shifts"
  | "autofill"
  | "select"
  | "create-open"
  | "create-shift"
  | "app-preview"
  | "save-template"
  | "apply-template"
  | "copy-previous"
  | "clear-schedule"
  | "demand-import"
  | "add-time-off"
  | "edit-availability"
  | "eligibility-config"
  | "toggle-costs"
  | "display-options"
  | "group-department"
  | "status-key"
  | "shortcuts"
  | "print-export";

type ScheduleMoreMenuProps = {
  openShiftsCount: number;
  isSmb: boolean;
  groupByDepartment: boolean;
  showCosts: boolean;
  selectMode: boolean;
  onAction: (action: ScheduleMoreAction) => void;
};

const MENU_WIDTH = 340;
const VIEWPORT_PAD = 8;
const ITEM =
  "flex w-full min-w-0 cursor-pointer items-center gap-3 px-3.5 py-2.5 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]";
const ICON = "h-4 w-4 shrink-0 text-[#64748B]";

function preferredMenuWidth() {
  if (typeof document === "undefined") return MENU_WIDTH;
  const delta = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--brand-font-delta"),
  );
  return MENU_WIDTH + (Number.isFinite(delta) ? Math.max(0, delta) * 10 : 0);
}

export function placeMoreMenu(trigger: HTMLElement, menu: HTMLElement | null) {
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const viewportWidth = viewport?.width ?? window.innerWidth;
  const viewportHeight = viewport?.height ?? window.innerHeight;
  const offsetLeft = viewport?.offsetLeft ?? 0;
  const offsetTop = viewport?.offsetTop ?? 0;
  const width = Math.min(preferredMenuWidth(), Math.max(240, viewportWidth - VIEWPORT_PAD * 2));
  const minLeft = offsetLeft + VIEWPORT_PAD;
  const maxLeft = offsetLeft + viewportWidth - width - VIEWPORT_PAD;
  const left = Math.max(minLeft, Math.min(rect.right - width, maxLeft));
  const menuHeight = menu?.offsetHeight ?? Math.min(640, viewportHeight - VIEWPORT_PAD * 2);
  const below = rect.bottom + 6;
  const minTop = offsetTop + VIEWPORT_PAD;
  const maxTop = offsetTop + viewportHeight - menuHeight - VIEWPORT_PAD;
  const top = below + menuHeight > offsetTop + viewportHeight - VIEWPORT_PAD ? Math.max(minTop, maxTop) : below;
  return { top, left, width };
}

function StatePill({ children, tone = "neutral" }: { children: string; tone?: "neutral" | "on" }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
        tone === "on" ? "bg-[#ECFDF5] text-[#047857]" : "bg-[#F1F5F9] text-[#475569]"
      }`}
    >
      {children}
    </span>
  );
}

export default function ScheduleMoreMenu({
  openShiftsCount,
  isSmb,
  groupByDepartment,
  showCosts,
  selectMode,
  onAction,
}: ScheduleMoreMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: MENU_WIDTH });

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      if (!triggerRef.current) return;
      setPos(placeMoreMenu(triggerRef.current, menuRef.current));
    };
    update();
    const frame = window.requestAnimationFrame(update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const run = (action: ScheduleMoreAction) => {
    setOpen(false);
    onAction(action);
  };

  const headingStyle = { fontSize: brandScaledFontSize(12), fontFamily: "var(--brand-font-body), Inter, Arial, sans-serif" };
  const itemStyle = { fontSize: brandScaledFontSize(14), fontFamily: "var(--brand-font-body), Inter, Arial, sans-serif" };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="More schedule actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#E2E8F0] bg-white text-[#334155] transition hover:bg-[#F8FAFC]"
      >
        <Ellipsis className="h-4 w-4" aria-hidden />
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label="More schedule actions"
              className="tenant-branded-text fixed z-50 box-border max-h-[min(80vh,720px)] overflow-x-hidden overflow-y-auto rounded-[12px] border border-[#E2E8F0] bg-white py-2 shadow-xl"
              style={{
                top: pos.top,
                left: pos.left,
                width: pos.width,
                maxWidth: pos.width,
                fontFamily: "var(--brand-font-body), Inter, Arial, sans-serif",
                fontSize: brandScaledFontSize(14),
              }}
            >
              <div className="px-3.5 pb-1 pt-1 text-xs font-bold uppercase tracking-wider text-[#94A3B8]" style={headingStyle}>
                Shifts
              </div>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("open-shifts")}>
                <List className={ICON} aria-hidden />
                <span className="min-w-0 flex-1 truncate">Open shifts &amp; requests</span>
                <StatePill>{String(openShiftsCount)}</StatePill>
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("autofill")}>
                <Wand2 className={ICON} aria-hidden />
                Auto-fill open shifts
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("select")}>
                <LayoutGrid className={ICON} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{selectMode ? "Exit bulk select" : "Select cells for bulk actions"}</span>
                {selectMode ? <StatePill tone="on">On</StatePill> : null}
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("create-open")}>
                <Bell className={ICON} aria-hidden />
                Create open shift
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("create-shift")}>
                <Plus className={ICON} aria-hidden />
                Create shift…
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("app-preview")}>
                <Smartphone className={ICON} aria-hidden />
                {isSmb ? "Employee app preview" : "Worker app preview"}
              </button>

              <div className="my-1.5 border-t border-[#F1F5F9]" />
              <div className="px-3.5 pb-1 pt-1 text-xs font-bold uppercase tracking-wider text-[#94A3B8]" style={headingStyle}>
                Templates
              </div>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("save-template")}>
                <Bookmark className={ICON} aria-hidden />
                Save as template…
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("apply-template")}>
                <Bookmark className={ICON} aria-hidden />
                Apply template…
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("copy-previous")}>
                <Copy className={ICON} aria-hidden />
                Copy previous week
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("clear-schedule")}>
                <Trash2 className={ICON} aria-hidden />
                Clear schedule…
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("demand-import")}>
                <Upload className={ICON} aria-hidden />
                Import demand…
              </button>

              <div className="my-1.5 border-t border-[#F1F5F9]" />
              <div className="px-3.5 pb-1 pt-1 text-xs font-bold uppercase tracking-wider text-[#94A3B8]" style={headingStyle}>
                People
              </div>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("add-time-off")}>
                <CalendarDays className={ICON} aria-hidden />
                Add time off…
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("edit-availability")}>
                <Clock className={ICON} aria-hidden />
                Edit availability
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("eligibility-config")}>
                <ShieldCheck className={ICON} aria-hidden />
                {isSmb ? "Location training & credentials…" : "Client clearances & credentials…"}
              </button>

              <div className="my-1.5 border-t border-[#F1F5F9]" />
              <div className="px-3.5 pb-1 pt-1 text-xs font-bold uppercase tracking-wider text-[#94A3B8]" style={headingStyle}>
                View
              </div>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("toggle-costs")}>
                <ChartColumn className={ICON} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{showCosts ? "Hide costs & budget" : "Show costs & budget"}</span>
                <StatePill tone={showCosts ? "on" : "neutral"}>{showCosts ? "On" : "Off"}</StatePill>
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("display-options")}>
                <Settings className={ICON} aria-hidden />
                Display options…
              </button>
              {!isSmb ? (
                <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("group-department")}>
                  <LayoutGrid className={ICON} aria-hidden />
                  <span className="min-w-0 flex-1 truncate">Group rows by department</span>
                  <StatePill tone={groupByDepartment ? "on" : "neutral"}>{groupByDepartment ? "On" : "Off"}</StatePill>
                </button>
              ) : null}
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("status-key")}>
                <List className={ICON} aria-hidden />
                Status key
              </button>
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("shortcuts")}>
                <Keyboard className={ICON} aria-hidden />
                <span className="min-w-0 flex-1 truncate">Keyboard shortcuts</span>
                <kbd
                  className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-xs font-semibold text-[#64748B]"
                  style={{ fontSize: brandScaledFontSize(12) }}
                >
                  ?
                </kbd>
              </button>

              <div className="my-1.5 border-t border-[#F1F5F9]" />
              <button type="button" role="menuitem" className={ITEM} style={itemStyle} onClick={() => run("print-export")}>
                <Printer className={ICON} aria-hidden />
                Print or export…
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
