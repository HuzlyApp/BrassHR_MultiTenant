"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  Check,
  ChevronDown,
  Filter,
  Grid3x3,
  MapPin,
  SquareCheck,
  Trash2,
  X,
} from "lucide-react";
import { ListTableCheckbox } from "@/app/admin_recruiter/components/ListTableCheckbox";
import {
  countActiveScheduleFilters,
  labelForFilterValues,
  toggleFilterValue,
  type SavedScheduleView,
  type ScheduleFilterOption,
  type ScheduleFilterState,
} from "@/lib/scheduling/schedule-filters";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";
const FILTER_MENU_WIDTH = 360;

type ChecklistKind = "clients" | "locations" | "departments" | "positions" | "tags";

type MenuPosition = {
  top: number;
  left: number;
  width: number;
};

function optionLabel(options: ScheduleFilterOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

function useFixedMenuPosition(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  width: number,
  alignRight = false,
): MenuPosition | null {
  const [position, setPosition] = useState<MenuPosition | null>(null);
  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    const update = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const rawLeft = alignRight ? rect.right - width : rect.left;
      const left = Math.max(8, Math.min(rawLeft, window.innerWidth - width - 8));
      setPosition({ top: rect.bottom + 6, left, width });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, triggerRef, width, alignRight]);
  return position;
}

function FilterChecklist({
  title,
  options,
  selected,
  onToggle,
  onClear,
  emptyLabel,
}: {
  title: string;
  options: ScheduleFilterOption[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
  emptyLabel: string;
}) {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) => option.label.toLowerCase().includes(needle));
  }, [options, query]);

  return (
    <div className="flex max-h-[320px] min-w-[220px] flex-col">
      <div className="border-b border-[#F1F5F9] px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">{title}</p>
        {options.length > 6 ? (
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${title.toLowerCase()}`}
            aria-label={`Search ${title.toLowerCase()}`}
            className="mt-2 h-8 w-full rounded-[8px] border border-[#E2E8F0] px-2 text-[12px] text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
          />
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {visible.length ? (
          visible.map((option) => {
            const checked = selected.includes(option.value);
            return (
              <label
                key={option.value}
                className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] text-[#0F172A] hover:bg-[#F8FAFC]"
              >
                <ListTableCheckbox
                  checked={checked}
                  aria-label={option.label}
                  onChange={() => onToggle(option.value)}
                />
                <span className="min-w-0 truncate">{option.label}</span>
              </label>
            );
          })
        ) : (
          <p className="px-3 py-3 text-[12px] text-[#64748B]">{emptyLabel}</p>
        )}
      </div>
      {selected.length ? (
        <button
          type="button"
          onClick={onClear}
          className="border-t border-[#F1F5F9] px-3 py-2 text-left text-[12px] font-semibold hover:bg-[#F8FAFC]"
          style={{ color: BRAND_PRIMARY }}
        >
          Clear selection
        </button>
      ) : null}
    </div>
  );
}

function ShowChip({
  pressed,
  onClick,
  icon,
  children,
  ariaLabel,
}: {
  pressed: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold transition ${
        pressed ? "text-white" : "border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
      }`}
      style={
        pressed
          ? { backgroundColor: BRAND_SECONDARY, borderColor: BRAND_SECONDARY }
          : undefined
      }
    >
      {icon}
      {children}
    </button>
  );
}

export function ScheduleLocationSwitcher({
  locations,
  selected,
  isScoped = false,
  onChange,
}: {
  locations: ScheduleFilterOption[];
  selected: string[];
  isScoped?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const position = useFixedMenuPosition(open, triggerRef, 240);
  const label =
    selected.length === 0
      ? isScoped
        ? "My locations"
        : "All locations"
      : selected.length === 1
        ? optionLabel(locations, selected[0])
        : `${selected.length} locations`;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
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
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Switch location"
        onClick={() => setOpen((current) => !current)}
        className={`inline-flex max-w-[220px] cursor-pointer items-center gap-1 rounded-[6px] px-0.5 text-xs ${
          selected.length ? "font-semibold" : "text-[#64748B]"
        }`}
        style={selected.length ? { color: BRAND_SECONDARY } : undefined}
      >
        <MapPin className="h-3 w-3 shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
        <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
      </button>
      {open && position && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="dialog"
              aria-label="Locations"
              className="overflow-hidden rounded-[12px] border border-[#E2E8F0] bg-white shadow-xl"
              style={{ position: "fixed", top: position.top, left: position.left, width: position.width, zIndex: 320 }}
            >
              <FilterChecklist
                title="Locations"
                options={locations}
                selected={selected}
                onToggle={(value) => onChange(toggleFilterValue(selected, value))}
                onClear={() => onChange([])}
                emptyLabel="No locations yet."
              />
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function ScheduleFiltersControl({
  isSmb,
  filters,
  gaps,
  selectMode,
  groupByDepartment,
  coverageOn,
  showCoverage,
  showSelect,
  showGroupByDepartment,
  clientOptions,
  locationOptions,
  departmentOptions,
  positionOptions,
  tagOptions,
  savedViews,
  activeViewName,
  onFiltersChange,
  onToggleGaps,
  onToggleSelect,
  onToggleGroupByDepartment,
  onToggleCoverage,
  onApplyView,
  onSaveView,
  onDeleteView,
  onClearFilters,
}: {
  isSmb: boolean;
  filters: ScheduleFilterState;
  gaps: boolean;
  selectMode: boolean;
  groupByDepartment: boolean;
  coverageOn: boolean;
  showCoverage: boolean;
  showSelect: boolean;
  showGroupByDepartment: boolean;
  clientOptions: ScheduleFilterOption[];
  locationOptions: ScheduleFilterOption[];
  departmentOptions: ScheduleFilterOption[];
  positionOptions: ScheduleFilterOption[];
  tagOptions: ScheduleFilterOption[];
  savedViews: SavedScheduleView[];
  activeViewName: string;
  onFiltersChange: (next: ScheduleFilterState) => void;
  onToggleGaps: () => void;
  onToggleSelect: () => void;
  onToggleGroupByDepartment: () => void;
  onToggleCoverage: () => void;
  onApplyView: (view: SavedScheduleView) => void;
  onSaveView: (name: string) => void;
  onDeleteView?: (view: SavedScheduleView) => void;
  onClearFilters: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [openList, setOpenList] = useState<ChecklistKind | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const viewsRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<Partial<Record<ChecklistKind, HTMLButtonElement | null>>>({});
  const position = useFixedMenuPosition(open, triggerRef, FILTER_MENU_WIDTH, true);
  const [listPosition, setListPosition] = useState<MenuPosition | null>(null);
  const saveTitleId = useId();
  const activeCount = countActiveScheduleFilters(filters, gaps);

  const lists: Array<{ key: ChecklistKind; label: string; title: string; options: ScheduleFilterOption[]; selected: string[] }> = [
    ...(!isSmb ? [{ key: "clients" as const, label: "Client", title: "Clients", options: clientOptions, selected: filters.clients }] : []),
    { key: "locations", label: "Location", title: "Locations", options: locationOptions, selected: filters.locations },
    { key: "departments", label: "Department", title: "Departments", options: departmentOptions, selected: filters.departments },
    { key: "positions", label: "Position", title: "Positions", options: positionOptions, selected: filters.positions },
    { key: "tags", label: "Tags", title: "Tags", options: tagOptions, selected: filters.tags },
  ];

  useLayoutEffect(() => {
    if (!openList) {
      setListPosition(null);
      return;
    }
    const chip = chipRefs.current[openList];
    if (!chip) return;
    const rect = chip.getBoundingClientRect();
    const width = 280;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setListPosition({ top: rect.bottom + 6, left, width });
  }, [openList, open, position]);

  useEffect(() => {
    if (!open && !saveOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      if (viewsRef.current?.contains(target)) return;
      setOpenList(null);
      setViewsOpen(false);
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (saveOpen) {
        setSaveOpen(false);
        return;
      }
      if (openList) {
        setOpenList(null);
        return;
      }
      if (viewsOpen) {
        setViewsOpen(false);
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, openList, viewsOpen, saveOpen]);

  const activeList = lists.find((list) => list.key === openList) ?? null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((current) => !current);
          setOpenList(null);
          setViewsOpen(false);
        }}
        className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 text-sm font-semibold transition ${
          open || activeCount
            ? "border-[color:var(--brand-secondary,#012352)] bg-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_7%,white)] text-[color:var(--brand-secondary,#012352)]"
            : "border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
        }`}
      >
        <Filter className="h-4 w-4" aria-hidden />
        Filters
        {activeCount > 0 ? (
          <span
            className="rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white"
            style={{ backgroundColor: BRAND_SECONDARY }}
          >
            {activeCount}
          </span>
        ) : null}
      </button>

      {open && position && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Filters and saved views"
              className="rounded-[12px] border border-[#E2E8F0] bg-white p-3 shadow-xl"
              style={{
                position: "fixed",
                top: position.top,
                left: position.left,
                width: `min(calc(100vw - 16px), max(${FILTER_MENU_WIDTH}px, calc(${FILTER_MENU_WIDTH}px + var(--brand-font-delta, 0px) * 8)))`,
                zIndex: 310,
              }}
            >
              <p className="px-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">View</p>
              <div className="relative mt-1.5">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={viewsOpen}
                  onClick={() => {
                    setViewsOpen((current) => !current);
                    setOpenList(null);
                  }}
                  className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[8px] border border-[#E2E8F0] bg-white px-2.5 text-left text-[13px] font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{activeViewName}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden />
                </button>
                {viewsOpen ? (
                  <div
                    ref={viewsRef}
                    role="listbox"
                    aria-label="Saved views"
                    className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 overflow-hidden rounded-[10px] border border-[#E2E8F0] bg-white py-1 shadow-lg"
                  >
                    {savedViews.map((view) => (
                      <div key={view.id} className="flex items-center hover:bg-[#F8FAFC]">
                        <button
                          type="button"
                          role="option"
                          aria-selected={view.name === activeViewName}
                          onClick={() => {
                            onApplyView(view);
                            setViewsOpen(false);
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left text-[13px] text-[#0F172A]"
                        >
                          <span className="min-w-0 flex-1 truncate">{view.name}</span>
                          {view.name === activeViewName ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: BRAND_SECONDARY }} aria-hidden /> : null}
                        </button>
                        {!view.builtin && onDeleteView ? (
                          <button
                            type="button"
                            aria-label={`Delete view ${view.name}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              onDeleteView(view);
                            }}
                            className="mr-1.5 cursor-pointer rounded p-1 text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setSaveName("");
                        setSaveOpen(true);
                        setViewsOpen(false);
                      }}
                      className="mt-1 flex w-full cursor-pointer items-center gap-2 border-t border-[#F1F5F9] px-2.5 py-2 text-left text-[13px] font-semibold hover:bg-[#F8FAFC]"
                      style={{ color: BRAND_PRIMARY }}
                    >
                      + Save current view…
                    </button>
                  </div>
                ) : null}
              </div>

              <p className="mt-3 px-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">Filter by</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {lists.map((list) => {
                  const active = list.selected.length > 0;
                  return (
                    <button
                      key={list.key}
                      ref={(node) => {
                        chipRefs.current[list.key] = node;
                      }}
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={openList === list.key}
                      onClick={() => {
                        setOpenList((current) => (current === list.key ? null : list.key));
                        setViewsOpen(false);
                      }}
                      className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold transition ${
                        active ? "text-white" : "border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]"
                      }`}
                      style={active ? { backgroundColor: BRAND_SECONDARY, borderColor: BRAND_SECONDARY } : undefined}
                    >
                      {list.label}
                      {active ? <span className="text-[10px] opacity-90">{list.selected.length}</span> : null}
                      <ChevronDown className="h-3 w-3" aria-hidden />
                    </button>
                  );
                })}
              </div>

              <p className="mt-3 px-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748B]">Show</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <ShowChip pressed={gaps} onClick={onToggleGaps} icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden />}>
                  Gaps
                </ShowChip>
                {showSelect ? (
                  <ShowChip pressed={selectMode} onClick={onToggleSelect} icon={<SquareCheck className="h-3.5 w-3.5" aria-hidden />}>
                    Select
                  </ShowChip>
                ) : null}
                {showGroupByDepartment ? (
                  <ShowChip
                    pressed={groupByDepartment}
                    onClick={onToggleGroupByDepartment}
                    icon={<Grid3x3 className="h-3.5 w-3.5" aria-hidden />}
                  >
                    By department
                  </ShowChip>
                ) : null}
                {showCoverage ? (
                  <ShowChip
                    pressed={coverageOn}
                    onClick={onToggleCoverage}
                    ariaLabel="Show coverage summary"
                    icon={<BarChart3 className="h-3.5 w-3.5" aria-hidden />}
                  >
                    Coverage
                  </ShowChip>
                ) : null}
              </div>

              {activeCount > 0 ? (
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="mt-3 cursor-pointer text-[12px] font-semibold hover:underline"
                  style={{ color: BRAND_PRIMARY }}
                >
                  Clear filters
                </button>
              ) : null}
            </div>,
            document.body,
          )
        : null}

      {open && activeList && listPosition && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={listRef}
              role="dialog"
              aria-label={activeList.title}
              className="overflow-hidden rounded-[12px] border border-[#E2E8F0] bg-white shadow-xl"
              style={{ position: "fixed", top: listPosition.top, left: listPosition.left, width: listPosition.width, zIndex: 330 }}
            >
              <FilterChecklist
                title={activeList.title}
                options={activeList.options}
                selected={activeList.selected}
                onToggle={(value) =>
                  onFiltersChange({
                    ...filters,
                    [activeList.key]: toggleFilterValue(activeList.selected, value),
                  })
                }
                onClear={() => onFiltersChange({ ...filters, [activeList.key]: [] })}
                emptyLabel={`No ${activeList.title.toLowerCase()} yet.`}
              />
            </div>,
            document.body,
          )
        : null}

      {saveOpen && typeof document !== "undefined"
        ? createPortal(
            <div className="fixed inset-0 z-[340] flex items-center justify-center bg-[#0F172A]/40 p-4">
              <form
                role="dialog"
                aria-modal="true"
                aria-labelledby={saveTitleId}
                className="w-full max-w-sm rounded-[12px] border border-[#E2E8F0] bg-white p-4 shadow-xl"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = saveName.trim();
                  if (!name) return;
                  onSaveView(name);
                  setSaveOpen(false);
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 id={saveTitleId} className="text-sm font-semibold text-[#0F172A]">
                    Save current view
                  </h2>
                  <button type="button" aria-label="Close" onClick={() => setSaveOpen(false)} className="cursor-pointer text-[#64748B]">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <label className="mt-3 block text-[12px] font-medium text-[#334155]">
                  View name
                  <input
                    value={saveName}
                    onChange={(event) => setSaveName(event.target.value)}
                    autoFocus
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#CBD5E1] px-2.5 text-sm outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
                  />
                </label>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSaveOpen(false)}
                    className="h-8 cursor-pointer rounded-[8px] border border-[#E2E8F0] px-3 text-[12px] font-semibold text-[#334155]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="h-8 cursor-pointer rounded-[8px] px-3 text-[12px] font-semibold text-white"
                    style={{ backgroundColor: BRAND_PRIMARY }}
                  >
                    Save view
                  </button>
                </div>
              </form>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function ScheduleActiveFilterChips({
  isSmb,
  filters,
  gaps,
  clientOptions,
  locationOptions,
  departmentOptions,
  positionOptions,
  tagOptions,
  onFiltersChange,
  onClearGaps,
  onClearAll,
}: {
  isSmb: boolean;
  filters: ScheduleFilterState;
  gaps: boolean;
  clientOptions: ScheduleFilterOption[];
  locationOptions: ScheduleFilterOption[];
  departmentOptions: ScheduleFilterOption[];
  positionOptions: ScheduleFilterOption[];
  tagOptions: ScheduleFilterOption[];
  onFiltersChange: (next: ScheduleFilterState) => void;
  onClearGaps: () => void;
  onClearAll: () => void;
}) {
  const chips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (!isSmb && filters.clients.length) {
    chips.push({
      key: "clients",
      label: `Client: ${labelForFilterValues(filters.clients, clientOptions, "client", "clients")}`,
      onClear: () => onFiltersChange({ ...filters, clients: [] }),
    });
  }
  if (filters.locations.length) {
    chips.push({
      key: "locations",
      label: `Location: ${labelForFilterValues(filters.locations, locationOptions, "location", "locations")}`,
      onClear: () => onFiltersChange({ ...filters, locations: [] }),
    });
  }
  if (filters.departments.length) {
    chips.push({
      key: "departments",
      label: `Department: ${labelForFilterValues(filters.departments, departmentOptions, "department", "departments")}`,
      onClear: () => onFiltersChange({ ...filters, departments: [] }),
    });
  }
  if (filters.positions.length) {
    chips.push({
      key: "positions",
      label: `Position: ${labelForFilterValues(filters.positions, positionOptions, "position", "positions")}`,
      onClear: () => onFiltersChange({ ...filters, positions: [] }),
    });
  }
  if (filters.tags.length) {
    chips.push({
      key: "tags",
      label: `Tag: ${labelForFilterValues(filters.tags, tagOptions, "tag", "tags")}`,
      onClear: () => onFiltersChange({ ...filters, tags: [] }),
    });
  }
  if (gaps) {
    chips.push({ key: "gaps", label: "Gaps", onClear: onClearGaps });
  }
  if (!chips.length) return null;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-2 text-xs sm:px-4">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.onClear}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold"
          style={{
            borderColor: "color-mix(in srgb, var(--brand-secondary,#012352) 25%, transparent)",
            backgroundColor: "color-mix(in srgb, var(--brand-secondary,#012352) 7%, white)",
            color: BRAND_SECONDARY,
          }}
        >
          {chip.label}
          <X className="h-3 w-3" aria-hidden />
        </button>
      ))}
      <button
        type="button"
        onClick={onClearAll}
        className="ml-1 cursor-pointer text-[11px] font-semibold hover:underline"
        style={{ color: BRAND_PRIMARY }}
      >
        Clear all
      </button>
    </div>
  );
}
