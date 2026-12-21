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
  Smartphone,
  Trash2,
  Wand2,
  Bookmark,
  LayoutGrid,
} from "lucide-react";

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
  | "add-time-off"
  | "edit-availability"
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

const ITEM =
  "flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-[12.5px] font-medium text-[#0F172A] hover:bg-[#F8FAFC]";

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
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = 268;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const menuHeight = menuRef.current?.offsetHeight ?? 560;
    const below = rect.bottom + 6;
    const top = below + menuHeight > window.innerHeight - 8 ? Math.max(8, window.innerHeight - menuHeight - 8) : below;
    setPos({ top, left });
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
              className="fixed z-50 max-h-[min(72vh,640px)] w-[268px] overflow-y-auto rounded-[12px] border border-[#E2E8F0] bg-white py-1.5 shadow-xl"
              style={{ top: pos.top, left: pos.left }}
            >
              <div className="px-3 pb-1 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">Shifts</div>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("open-shifts")}>
                <List className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                <span className="flex-1">Open shifts &amp; requests</span>
                <span className="rounded-full bg-[#F1F5F9] px-1.5 text-[10px] font-bold text-[#475569]">{openShiftsCount}</span>
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("autofill")}>
                <Wand2 className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Auto-fill open shifts
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("select")}>
                <LayoutGrid className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                {selectMode ? "Exit bulk select" : "Select cells for bulk actions"}
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("create-open")}>
                <Bell className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Create open shift
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("create-shift")}>
                <Plus className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Create shift…
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("app-preview")}>
                <Smartphone className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                {isSmb ? "Employee app preview" : "Worker app preview"}
              </button>

              <div className="my-1 border-t border-[#F1F5F9]" />
              <div className="px-3 pb-1 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">Templates</div>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("save-template")}>
                <Bookmark className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Save as template…
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("apply-template")}>
                <Bookmark className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Apply template…
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("copy-previous")}>
                <Copy className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Copy previous week
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("clear-schedule")}>
                <Trash2 className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Clear schedule…
              </button>

              <div className="my-1 border-t border-[#F1F5F9]" />
              <div className="px-3 pb-1 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">People</div>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("add-time-off")}>
                <CalendarDays className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Add time off…
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("edit-availability")}>
                <Clock className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Edit availability
              </button>

              <div className="my-1 border-t border-[#F1F5F9]" />
              <div className="px-3 pb-1 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">View</div>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("toggle-costs")}>
                <ChartColumn className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                {showCosts ? "Hide costs & budget" : "Show costs & budget"}
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("display-options")}>
                <Settings className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Display options…
              </button>
              {!isSmb ? (
                <button type="button" role="menuitem" className={ITEM} onClick={() => run("group-department")}>
                  <LayoutGrid className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                  <span className="flex-1">Group rows by department</span>
                  {groupByDepartment ? <span className="text-[11px] font-bold text-[#047857]">On</span> : null}
                </button>
              ) : null}
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("status-key")}>
                <List className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Status key
              </button>
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("shortcuts")}>
                <Keyboard className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                <span className="flex-1">Keyboard shortcuts</span>
                <kbd className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#64748B]">?</kbd>
              </button>

              <div className="my-1 border-t border-[#F1F5F9]" />
              <button type="button" role="menuitem" className={ITEM} onClick={() => run("print-export")}>
                <Printer className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                Print or export…
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
