"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  AlertTriangle,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  HelpCircle,
  LayoutGrid,
  List as ListIcon,
  Plane,
  Plus,
  Search,
  StickyNote,
  Trash2,
  Undo2,
  User,
  X,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import DashboardPageLoader from "@/app/admin_recruiter/components/DashboardPageLoader";
import { BulkDeleteConfirmModal } from "@/app/admin_recruiter/components/BulkDeleteConfirmModal";
import type { ScheduleViewMode } from "@/app/admin_recruiter/scheduling/SchedulingSubNav";
import ScheduleAttentionDrawer from "@/app/admin_recruiter/scheduling/ScheduleAttentionDrawer";
import ScheduleCellDrawer, {
  type ScheduleCellDrawerTarget,
} from "@/app/admin_recruiter/scheduling/ScheduleCellDrawer";
import ScheduleCoverageGrid, {
  type AddShiftPrefill,
  type CoverageCellTarget,
} from "@/app/admin_recruiter/scheduling/ScheduleCoverageGrid";
import ScheduleMonthGrid from "@/app/admin_recruiter/scheduling/ScheduleMonthGrid";
import ScheduleDayTimeline from "@/app/admin_recruiter/scheduling/ScheduleDayTimeline";
import ScheduleWorkersGrid from "@/app/admin_recruiter/scheduling/ScheduleWorkersGrid";
import { ScheduleShiftChecklistFields } from "@/app/admin_recruiter/scheduling/ScheduleShiftChecklistFields";
import {
  ScheduleShiftPositionField,
  collectFacilityPositionOptions,
  departmentForFacilityPosition,
} from "@/app/admin_recruiter/scheduling/ScheduleShiftPositionField";
import ScheduleQuickAdd, {
  type QuickAddDraft,
  type QuickAddSubmit,
} from "@/app/admin_recruiter/scheduling/ScheduleQuickAdd";
import ScheduleBulkBar from "@/app/admin_recruiter/scheduling/ScheduleBulkBar";
import ScheduleSearchModal from "@/app/admin_recruiter/scheduling/ScheduleSearchModal";
import ScheduleMoreMenu, { type ScheduleMoreAction } from "@/app/admin_recruiter/scheduling/ScheduleMoreMenu";
import {
  ScheduleEligibilityConfigModal,
  ScheduleNotifyEligibleModal,
  SchedulePostOpenShiftModal,
} from "@/app/admin_recruiter/scheduling/ScheduleOpenShiftModals";
import {
  ScheduleAddTimeOffModal,
  ScheduleAvailabilityModal,
  ScheduleBudgetModal,
  ScheduleDemandImportModal,
  SchedulePublishModal,
  ScheduleTemplatesModal,
  type AddTimeOffSavedResult,
} from "@/app/admin_recruiter/scheduling/ScheduleAdminModals";
import {
  DEFAULT_SCHEDULE_DISPLAY,
  readScheduleDisplayPrefs,
  ScheduleAppPreviewModal,
  ScheduleAutoFillReview,
  ScheduleClearModal,
  ScheduleDisplayOptions,
  ScheduleOpenShiftsPanel,
  SchedulePrintExportModal,
  ScheduleShortcutsModal,
  writeScheduleDisplayPrefs,
  type AutoFillProposal,
  type ScheduleDisplayPrefs,
} from "@/app/admin_recruiter/scheduling/ScheduleMorePanels";
import {
  ScheduleActiveFilterChips,
  ScheduleFiltersControl,
  ScheduleLocationSwitcher,
} from "@/app/admin_recruiter/scheduling/ScheduleFilters";
import type { ScheduleDayNote } from "@/app/api/admin/scheduling/day-notes/route";
import type { ShiftStatusAction } from "@/lib/scheduling/employee-schedule-service";
import {
  attentionWindowKeys,
  buildCoverageGroups,
  computeScheduleAttentionItems,
  countUnfilledAttentionShifts,
  coverageCellKey,
  coverageStats,
  estimatedBillingAndMargin,
  estimatedLaborCost,
  formatScheduleMoney,
  overtimeHours,
  readCoverageSummaryPreference,
  scheduledHours as sumScheduledHours,
  writeCoverageSummaryPreference,
} from "@/lib/scheduling/schedule-coverage";
import {
  clipboardFromSelection,
  coverageKeysForDate,
  nextShiftDate,
  pasteWorkDate,
  pickAutoFillWorker,
  shiftMutationPayload,
  shiftsForCoverageKeys,
  type ScheduleClipboard,
} from "@/lib/scheduling/schedule-bulk";
import {
  executeScheduleUndo,
  SCHEDULE_UNDO_TTL_MS,
  snapshotShiftForUndo,
  type ScheduleUndoEntry,
} from "@/lib/scheduling/schedule-undo";
import type { OffRecord } from "@/app/api/admin/scheduling/who-is-off/route";
import type { PendingCredentialReviewItem } from "@/lib/scheduling/credential-review-queue";
import SettingsSelect from "@/app/admin_recruiter/settings/SettingsSelect";
import { useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";
import {
  addEasternDays,
  easternDateString,
  easternWallClockToDate,
  formatEastern,
  getEasternParts,
  startOfEasternDay,
  startOfEasternWeek,
} from "@/lib/datetime/eastern";
import {
  effectiveShiftStatus,
  formatEmployeeShiftOverlapMessage,
  formatShiftRange,
  shiftsOverlap,
  shiftIntervalMinutes,
  parseEmployeeScheduleShiftInput,
  calendarViewRange,
  commitShiftTaskDraft,
  normalizeShiftColor,
  SCHEDULE_SHIFT_TAGS,
  SHIFT_COLOR_OPTIONS,
  SHIFT_TASK_LIMIT,
  SHIFT_REPEAT_OPTIONS,
  SHIFT_REPEAT_WEEK_OPTIONS,
  SHIFT_REPEAT_WEEKDAYS,
  UNPAID_BREAK_OPTIONS,
  formatShiftRepeatDays,
  formatShiftRepeatWeeks,
  type ShiftRepeatRule,
  type EmployeeScheduleEmployee,
  type EmployeeScheduleShift,
  type EmployeeScheduleWeekResponse,
  type FacilityDepartmentRow,
  type PositionRequiredCredential,
  type ScheduleWeeklyBudget,
  type ScheduleWorkerAvailability,
  type WorkerQualificationRecord,
} from "@/lib/scheduling/employee-schedule";
import { rankWorkersForShift } from "@/lib/scheduling/schedule-match";
import {
  EMPTY_SCHEDULE_FILTERS,
  cloneScheduleFilters,
  collectDepartmentOptions,
  collectPositionOptions,
  collectTagOptions,
  defaultSavedScheduleViews,
  employeeMatchesScheduleFilters,
  hasActiveScheduleFilters,
  readCustomSavedScheduleViews,
  resolveSavedDepartmentIds,
  shiftMatchesScheduleFilters,
  writeCustomSavedScheduleViews,
  type SavedScheduleView,
  type ScheduleFilterState,
} from "@/lib/scheduling/schedule-filters";

const MAX_RANGE_DAYS = 31;

/**
 * SMB Edition (FSD T1/T4): SMB has no client facilities. Shifts are tied to the employer's own
 * work sites (Work Sites menu), so SMB never sees "Facility" or "Client" wording here.
 */
const SCHEDULE_SITE_TERMS = {
  staffing: { one: "Facility", all: "All Facilities", select: "Select Facility", scope: "across all facilities" },
  smb: { one: "Work site", all: "All work sites", select: "Select work site", scope: "across all work sites" },
} as const;

type RangePreset = "this_week" | "next_7" | "next_14" | "next_30" | "custom";

/** Reference toolbar: Day · Week · 2 Weeks · Month (custom = picked from the date-range menu). */
type ScheduleRangeView = "day" | "week" | "2week" | "month" | "custom";

/** Calendar layout: coverage grid (positions × days) or per-worker rows. */
type ScheduleLayout = "coverage" | "workers";

const RANGE_VIEW_OPTIONS: Array<{ id: Exclude<ScheduleRangeView, "custom">; label: string }> = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "2week", label: "2 Weeks" },
  { id: "month", label: "Month" },
];

function scheduleViewRange(view: Exclude<ScheduleRangeView, "custom">, anchor: Date): { start: Date; end: Date } {
  if (view === "2week") {
    const start = startOfEasternWeek(startOfEasternDay(anchor));
    return { start, end: addEasternDays(start, 13) };
  }
  return calendarViewRange(view, anchor);
}

function parseEasternDateInput(value: string): Date | null {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [year, month, day] = trimmed.split("-").map(Number);
  if (!year || !month || !day) return null;
  return easternWallClockToDate(year, month, day);
}

function inclusiveDayCount(start: Date, end: Date): number {
  let count = 0;
  let cursor = startOfEasternDay(start);
  const last = startOfEasternDay(end);
  while (cursor.getTime() <= last.getTime() && count <= MAX_RANGE_DAYS + 1) {
    count += 1;
    cursor = addEasternDays(cursor, 1);
  }
  return count;
}

function buildDayRange(start: Date, end: Date): Date[] {
  const days: Date[] = [];
  let cursor = startOfEasternDay(start);
  const last = startOfEasternDay(end);
  while (cursor.getTime() <= last.getTime() && days.length < MAX_RANGE_DAYS) {
    days.push(cursor);
    cursor = addEasternDays(cursor, 1);
  }
  return days;
}

function formatRangeLabel(start: Date, end: Date): string {
  const p1 = getEasternParts(start);
  const p2 = getEasternParts(end);
  const m1 = formatEastern(start, { month: "short" });
  const m2 = formatEastern(end, { month: "short" });
  if (start.getTime() === end.getTime()) {
    return `${formatEastern(start, { weekday: "short" })}, ${m1} ${p1.day}, ${p1.year}`;
  }
  if (p1.year === p2.year && p1.month === p2.month) {
    return `${m1} ${p1.day} – ${p2.day}, ${p1.year}`;
  }
  if (p1.year === p2.year) {
    return `${m1} ${p1.day} – ${m2} ${p2.day}, ${p1.year}`;
  }
  return `${m1} ${p1.day}, ${p1.year} – ${m2} ${p2.day}, ${p2.year}`;
}

function defaultWeekRange(from = new Date()): { start: Date; end: Date } {
  const start = startOfEasternWeek(from);
  return { start, end: addEasternDays(start, 6) };
}

const modalFieldClassName =
  "h-10 w-full rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary,#012352)] focus:ring-1 focus:ring-[color:var(--brand-primary,#012352)]";

const modalPickerFieldClassName = `${modalFieldClassName} cursor-pointer`;

const modalTextFieldClassName = `${modalFieldClassName} cursor-text`;

function toTimeInputValue(value: string): string {
  const trimmed = value.trim();
  if (/^\d{2}:\d{2}/.test(trimmed)) return trimmed.slice(0, 5);
  return trimmed;
}

function formatShiftDateLabel(value: string): string {
  return formatEastern(value.slice(0, 10), {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatListDayLabel(day: Date): string {
  const parts = getEasternParts(day);
  const month = formatEastern(day, { month: "short" }).toUpperCase();
  const weekday = formatEastern(day, { weekday: "long" }).toUpperCase();
  return `${parts.day} ${month}, ${weekday}`;
}

type ListEntryKind = "shift" | "pto";

type ListDayEntry = {
  id: string;
  kind: ListEntryKind;
  title: string;
  detail: string;
  bg: string;
  text: string;
  shift?: EmployeeScheduleShift;
};

const LIST_SHIFT_THEMES = [
  { bg: "#EFF6FF", text: "#1D4ED8" },
  { bg: "#F5F3FF", text: "#6D28D9" },
  { bg: "#F0F9FF", text: "#0284C7" },
  { bg: "#EEF2FF", text: "#4338CA" },
  { bg: "#F0FDF4", text: "#15803D" },
] as const;

const PTO_THEME = { bg: "#FFFBEB", text: "#D97706" };

const SHIFT_TIME_PRESETS = [
  { label: "6a–2p Day", start: "06:00", end: "14:00" },
  { label: "2p–10p Eve", start: "14:00", end: "22:00" },
  { label: "10p–6a Night", start: "22:00", end: "06:00" },
  { label: "7a–7p 12h", start: "07:00", end: "19:00" },
  { label: "8a–5p", start: "08:00", end: "17:00" },
] as const;

type DepartmentOption = {
  id: string;
  name: string;
};

type ShiftConflictStatus = {
  kind: "open" | "conflict" | "free";
  message: string;
};

function computeNewShiftConflictStatus(params: {
  workerId: string;
  employees: EmployeeScheduleEmployee[];
  targetDates: string[];
  offRecords: OffRecord[];
  shifts: EmployeeScheduleShift[];
  startTime: string;
  endTime: string;
}): ShiftConflictStatus {
  const { workerId, employees, targetDates, offRecords, shifts, startTime, endTime } = params;
  if (!workerId) {
    return {
      kind: "open",
      message: "Open shift · conflicts are checked when you assign someone.",
    };
  }
  const employee = employees.find((e) => e.id === workerId);
  const empName = employee?.name || "Selected employee";
  const workerIds = new Set([workerId, employee?.profileId].filter(Boolean));
  for (const dateKey of targetDates) {
    if (!dateKey) continue;
    const offHit = offRecords.find(
      (rec) =>
        workerIds.has(rec.workerId) &&
        dateKey >= rec.startDate.slice(0, 10) &&
        dateKey <= rec.endDate.slice(0, 10),
    );
    if (offHit) {
      return {
        kind: "conflict",
        message: `Time off: ${empName} has approved ${offHit.offType || "time off"} on ${dateKey}.`,
      };
    }
    const overlap = shifts.find((other) => {
      if (other.workerId !== workerId) return false;
      return shiftsOverlap(
        { workDate: dateKey, startTime, endTime },
        { workDate: other.workDate.slice(0, 10), startTime: other.startTime, endTime: other.endTime },
      );
    });
    if (overlap) {
      return {
        kind: "conflict",
        message: `Conflict: ${empName} is already booked (${formatShiftRange(overlap.startTime, overlap.endTime)}) on ${dateKey}.`,
      };
    }
  }
  const workerHoursTotal =
    Math.round(
      (shifts
        .filter((s) => s.workerId === workerId)
        .reduce((mins, s) => {
          const iv = shiftIntervalMinutes({ ...s, workDate: s.workDate.slice(0, 10) });
          if (!iv) return mins;
          const br = typeof s.unpaidBreakMinutes === "number" ? Math.max(0, s.unpaidBreakMinutes) : 0;
          return mins + Math.max(0, iv.end - iv.start - br);
        }, 0) /
        60) *
        10,
    ) / 10;
  return {
    kind: "free",
    message: `${empName} is free · ${workerHoursTotal}h scheduled (no conflicts).`,
  };
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  return name === "AbortError" || name === "TimeoutError";
}

  function SchedulePageClient() {
  const screenFetch = useScreenFetch();
  const router = useRouter();
  const isSmb = useSeededTenantEdition() === "smb";
  const siteTerms = SCHEDULE_SITE_TERMS[isSmb ? "smb" : "staffing"];
  const pathname = usePathname() ?? "/admin_recruiter/calendar/shifts";
  const searchParams = useSearchParams();
  const urlView: ScheduleViewMode = searchParams.get("view") === "list" ? "list" : "calendar";
  const [scheduleView, setScheduleView] = useScreenState<ScheduleViewMode>("SchedulePageClient.scheduleView", urlView);
  const initialRange = useMemo(() => defaultWeekRange(), []);
  const [rangeStart, setRangeStart] = useScreenState<Date>("SchedulePageClient.rangeStart", () => initialRange.start);
  const [rangeEnd, setRangeEnd] = useScreenState<Date>("SchedulePageClient.rangeEnd", () => initialRange.end);
  const [rangePreset, setRangePreset] = useScreenState<RangePreset>("SchedulePageClient.rangePreset", "this_week");
  const [calendarRangeView, setCalendarRangeView] = useScreenState<ScheduleRangeView>("SchedulePageClient.calendarRangeView", "week");
  const urlLayout: ScheduleLayout = searchParams.get("layout") === "workers" ? "workers" : "coverage";
  const [scheduleFilters, setScheduleFilters] = useScreenState<ScheduleFilterState>("SchedulePageClient.scheduleFilters", EMPTY_SCHEDULE_FILTERS);
  const [activeViewName, setActiveViewName] = useScreenState("SchedulePageClient.activeViewName", "All coverage");
  const [customSavedViews, setCustomSavedViews] = useState<SavedScheduleView[]>([]);
  const [coverageSummaryOn, setCoverageSummaryOn] = useScreenState("SchedulePageClient.coverageSummaryOn", false);
  const [groupByDepartment, setGroupByDepartment] = useScreenState("SchedulePageClient.groupByDepartment", false);
  const [statusKeyOpen, setStatusKeyOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [displayPrefs, setDisplayPrefs] = useScreenState<ScheduleDisplayPrefs>("SchedulePageClient.displayPrefs", DEFAULT_SCHEDULE_DISPLAY);
  const [morePanel, setMorePanel] = useState<
    null | "open" | "autofill" | "clear" | "demand" | "display" | "shortcuts" | "print" | "preview" | "publish" | "availability" | "add-time-off" | "save-template" | "apply-template" | "budget" | "eligibility"
  >(null);
  const [undoEntry, setUndoEntry] = useState<ScheduleUndoEntry | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [addTimeOffWorkerId, setAddTimeOffWorkerId] = useState("");
  const [postOpenModalShift, setPostOpenModalShift] = useState<EmployeeScheduleShift | null>(null);
  const [notifyModalShift, setNotifyModalShift] = useState<EmployeeScheduleShift | null>(null);
  const [savedViewsPersisted, setSavedViewsPersisted] = useState(false);
  const [autoFillProposals, setAutoFillProposals] = useState<AutoFillProposal[]>([]);
  const [clearKeepConfirmed, setClearKeepConfirmed] = useState(true);
  const [previewWorkerId, setPreviewWorkerId] = useState("");
  const [previewHighlightShiftId, setPreviewHighlightShiftId] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [clipboard, setClipboard] = useState<ScheduleClipboard | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [cellDrawer, setCellDrawer] = useState<ScheduleCellDrawerTarget | null>(null);
  const [unpublishedChangeCount, setUnpublishedChangeCount] = useState(0);
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [attentionOpen, setAttentionOpen] = useState(
    () => searchParams.get("open") === "attention" || searchParams.get("attention") === "1",
  );
  const urlAttentionTab = searchParams.get("tab") === "credential_review" ? "credential_review" : "all";

  useEffect(() => {
    if (searchParams.get("open") === "attention" || searchParams.get("attention") === "1") {
      setAttentionOpen(true);
      const today = startOfEasternDay(new Date());
      setCalendarRangeView("custom");
      setRangeStart(today);
      setRangeEnd(addEasternDays(today, 6));
    }
  }, [searchParams, setCalendarRangeView, setRangeEnd, setRangeStart]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [dayNotes, setDayNotes] = useScreenState<ScheduleDayNote[]>("SchedulePageClient.dayNotes", [], true);
  const [dayNotesDate, setDayNotesDate] = useState<string | null>(null);
  const [newDayNoteText, setNewDayNoteText] = useState("");
  const [savingDayNote, setSavingDayNote] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    cancelLabel: string;
    busyLabel?: string;
    tone: "danger" | "warning" | "brand";
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const [draftStart, setDraftStart] = useState(() => easternDateString(initialRange.start));
  const [draftEnd, setDraftEnd] = useState(() => easternDateString(initialRange.end));
  const [rangeMenuStyle, setRangeMenuStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const [rangeBrandPrimary, setRangeBrandPrimary] = useState("#BC8B41");
  const rangeTriggerRef = useRef<HTMLButtonElement>(null);
  const rangeMenuRef = useRef<HTMLDivElement>(null);
  const rangeListId = useId();

  const [loading, setLoading] = useScreenLoading(true, "SchedulePageClient.shifts");
  const [workersLoading, setWorkersLoading] = useState(true);
  const scheduleLoadSeq = useRef(0);
  const prioritizeWorkersRef = useRef(urlLayout === "workers" || calendarRangeView === "day");
  useEffect(() => {
    prioritizeWorkersRef.current = urlLayout === "workers" || calendarRangeView === "day";
  }, [urlLayout, calendarRangeView]);
  const [employees, setEmployees] = useScreenState<EmployeeScheduleEmployee[]>("SchedulePageClient.employees", [], true);
  const [shifts, setShifts] = useScreenState<EmployeeScheduleShift[]>("SchedulePageClient.shifts", [], true);
  const [availability, setAvailability] = useState<ScheduleWorkerAvailability[]>([]);
  const [budgets, setBudgets] = useState<ScheduleWeeklyBudget[]>([]);
  const [canViewBilling, setCanViewBilling] = useState(false);
  const [canOverrideCredentials, setCanOverrideCredentials] = useState(false);
  const [schedulingRules, setSchedulingRules] = useState({
    availabilityFeedsAutoFill: true,
    requireApprovedCredentials: true,
    availabilityChangesImmediate: true,
    maxHoursPerWeekDefault: 40,
  });
  const [locationScope, setLocationScope] = useState<{
    isScoped: boolean;
    facilityIds: string[];
    clientIds: string[];
  } | null>(null);
  const [offRecords, setOffRecords] = useScreenState<OffRecord[]>("SchedulePageClient.offRecords", [], true);
  const [attentionShifts, setAttentionShifts] = useState<EmployeeScheduleShift[]>([]);
  const [attentionOffRecords, setAttentionOffRecords] = useState<OffRecord[]>([]);
  const [attentionEmployees, setAttentionEmployees] = useState<EmployeeScheduleEmployee[]>([]);
  const [attentionAvailability, setAttentionAvailability] = useState<ScheduleWorkerAvailability[]>([]);
  const [attentionKeeps, setAttentionKeeps] = useState<Array<{ shiftId: string; workerId: string; workDate: string; startTime: string; endTime: string }>>([]);
  const [credentialReviews, setCredentialReviews] = useState<PendingCredentialReviewItem[]>([]);
  const [allFacilities, setAllFacilities] = useScreenState<Array<{ id: string; name: string; clientId: string | null }>>("SchedulePageClient.facilities", [], true);
  const [allClients, setAllClients] = useScreenState<Array<{ id: string; name: string }>>("SchedulePageClient.clients", [], true);
  const facilities = useMemo(() => {
    if (!locationScope?.isScoped) return allFacilities;
    const allowed = new Set(locationScope.facilityIds);
    return allFacilities.filter((facility) => allowed.has(facility.id));
  }, [allFacilities, locationScope]);
  const clients = useMemo(() => {
    if (!locationScope?.isScoped) return allClients;
    const allowed = new Set([
      ...locationScope.clientIds,
      ...facilities.map((facility) => facility.clientId).filter((id): id is string => Boolean(id)),
    ]);
    return allClients.filter((client) => allowed.has(client.id));
  }, [allClients, facilities, locationScope]);
  const [departments, setDepartments] = useScreenState<DepartmentOption[]>("SchedulePageClient.departments", [], true);
  const [facilityDepartments, setFacilityDepartments] = useScreenState<FacilityDepartmentRow[]>("SchedulePageClient.facilityDepartments", [], true);
  const [positionRequiredCredentials, setPositionRequiredCredentials] = useState<PositionRequiredCredential[]>([]);
  const [qualifications, setQualifications] = useState<WorkerQualificationRecord[]>([]);
  const [addShiftOpen, setAddShiftOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddDraft | null>(null);
  const [quickAddBusy, setQuickAddBusy] = useState(false);
  const [quickAddError, setQuickAddError] = useState<string | null>(null);
  const [savingShift, setSavingShift] = useState(false);
  const [createShiftError, setCreateShiftError] = useState<string | null>(null);
  const [createShiftFieldErrors, setCreateShiftFieldErrors] = useState<{
    date?: string;
    time?: string;
    title?: string;
    notes?: string;
  }>({});
  const [deletingShift, setDeletingShift] = useState(false);
  const [selectedShift, setSelectedShift] = useState<EmployeeScheduleShift | null>(null);
  const [shiftModalMode, setShiftModalMode] = useState<"view" | "edit">("view");
  const [savingEditShift, setSavingEditShift] = useState(false);

  // New shift form state
  const [newShiftTitle, setNewShiftTitle] = useState("");
  const [newShiftCustomPosition, setNewShiftCustomPosition] = useState(false);
  const [newShiftFacilityId, setNewShiftFacilityId] = useState("");
  const [newShiftDepartmentId, setNewShiftDepartmentId] = useState("");
  const [newShiftWorkerId, setNewShiftWorkerId] = useState("");
  const [newShiftDate, setNewShiftDate] = useState("");
  const [newShiftDates, setNewShiftDates] = useState<string[]>([]);
  const [newShiftSlots, setNewShiftSlots] = useState(1);
  const [newShiftStartTime, setNewShiftStartTime] = useState("08:00");
  const [newShiftEndTime, setNewShiftEndTime] = useState("17:00");
  const [newShiftUnpaidBreak, setNewShiftUnpaidBreak] = useState<number>(0);
  const [newShiftRepeatRule, setNewShiftRepeatRule] = useState<ShiftRepeatRule | "">("");
  const [newShiftRepeatDays, setNewShiftRepeatDays] = useState<number[]>([]);
  const [newShiftRepeatWeeks, setNewShiftRepeatWeeks] = useState<number>(4);
  const [newShiftTags, setNewShiftTags] = useState<string[]>([]);
  const [newShiftTasks, setNewShiftTasks] = useState<string[]>([]);
  const [newShiftTaskDraft, setNewShiftTaskDraft] = useState("");
  const [newShiftColor, setNewShiftColor] = useState("");
  const [newShiftMoreOpen, setNewShiftMoreOpen] = useState(false);
  const [newShiftNotes, setNewShiftNotes] = useState("");

  // Edit shift form state
  const [editShiftTitle, setEditShiftTitle] = useState("");
  const [editShiftCustomPosition, setEditShiftCustomPosition] = useState(false);
  const [editShiftFacilityId, setEditShiftFacilityId] = useState("");
  const [editShiftDepartmentId, setEditShiftDepartmentId] = useState("");
  const [editShiftWorkerId, setEditShiftWorkerId] = useState("");
  const [editShiftDate, setEditShiftDate] = useState("");
  const [editShiftStartTime, setEditShiftStartTime] = useState("08:00");
  const [editShiftEndTime, setEditShiftEndTime] = useState("17:00");
  const [editShiftUnpaidBreak, setEditShiftUnpaidBreak] = useState<number>(0);
  const [editShiftRepeatRule, setEditShiftRepeatRule] = useState<ShiftRepeatRule | "">("");
  const [editShiftRepeatDays, setEditShiftRepeatDays] = useState<number[]>([]);
  const [editShiftRepeatWeeks, setEditShiftRepeatWeeks] = useState<number>(4);
  const [editShiftTags, setEditShiftTags] = useState<string[]>([]);
  const [editShiftTasks, setEditShiftTasks] = useState<string[]>([]);
  const [editShiftTaskDraft, setEditShiftTaskDraft] = useState("");
  const [editShiftColor, setEditShiftColor] = useState("");
  const [editShiftNotes, setEditShiftNotes] = useState("");

  const rangeDays = useMemo(
    () => buildDayRange(rangeStart, rangeEnd),
    [rangeStart, rangeEnd]
  );

  const rangeLabel = useMemo(
    () => (calendarRangeView === "month" ? formatEastern(rangeStart, { month: "long", year: "numeric" }) : formatRangeLabel(rangeStart, rangeEnd)),
    [calendarRangeView, rangeStart, rangeEnd]
  );

  const rangeLength = rangeDays.length || 1;
  const startDateStr = easternDateString(rangeStart);
  const endDateStr = easternDateString(rangeEnd);
  const [cachedWeekShifts, setCachedWeekShifts] = useState<EmployeeScheduleShift[]>([]);

  // Load facilities for dropdown
  const loadFacilities = useCallback(async () => {
    try {
      const res = await screenFetch("/api/admin/facilities?fields=reference");
      if (!res.ok) return;
      const data = await res.json();
      const rawFacilities: unknown[] = Array.isArray(data?.facilities)
        ? data.facilities
        : Array.isArray(data)
          ? data
          : [];
      const list = rawFacilities.map((item) => {
        const f = item as { id?: string; name?: string; clientId?: string | null };
        return {
          id: String(f.id ?? ""),
          name: f.name || "Facility",
          clientId: f.clientId ? String(f.clientId) : null,
        };
      });
      setAllFacilities(list);
      const rawClients: unknown[] = Array.isArray(data?.clients) ? data.clients : [];
      setAllClients(
        rawClients.map((item) => {
          const c = item as { id?: string; name?: string };
          return { id: String(c.id ?? ""), name: c.name || "Client" };
        })
      );
      if (newShiftFacilityId && !list.some((f) => f.id === newShiftFacilityId)) {
        setNewShiftFacilityId("");
      }
    } catch (e) {
      if (!isAbortOrTimeoutError(e)) {
        console.warn("[Schedule] error loading facilities", e);
      }
    }
  }, [newShiftFacilityId, screenFetch, setAllClients, setAllFacilities]);
  useScreenRefresh(loadFacilities);

  const loadDepartments = useCallback(async () => {
    try {
      const res = await screenFetch("/api/admin/departments?fields=reference");
      if (!res.ok) return;
      const data = await res.json();
      const list = (data?.departments ?? []).map((department: { id: string; name: string }) => ({
        id: String(department.id),
        name: department.name || "Department",
      }));
      setDepartments(list);
    } catch (e) {
      if (!isAbortOrTimeoutError(e)) {
        console.warn("[Schedule] error loading departments", e);
      }
    }
  }, [screenFetch, setDepartments]);
  useScreenRefresh(loadDepartments);

  const loadAttention = useCallback(
    async (prefetched?: {
      start: string;
      end: string;
      shifts: EmployeeScheduleShift[];
      employees: EmployeeScheduleEmployee[];
      offRecords?: OffRecord[];
    }) => {
      const { start, end } = attentionWindowKeys();
      const coversWindow = Boolean(prefetched && start >= prefetched.start && end <= prefetched.end);
      try {
        let loadedShifts: EmployeeScheduleShift[] = [];
        let gridEmployees: EmployeeScheduleEmployee[] = [];
        let loadedOffRecords: OffRecord[] | null = null;

        if (coversWindow && prefetched) {
          loadedShifts = prefetched.shifts.filter((shift) => {
            const dateKey = shift.workDate.slice(0, 10);
            return dateKey >= start && dateKey <= end;
          });
          gridEmployees = prefetched.employees;
          setAttentionShifts(loadedShifts);
          if (prefetched.offRecords) {
            loadedOffRecords = prefetched.offRecords.filter(
              (rec) => rec.startDate.slice(0, 10) <= end && rec.endDate.slice(0, 10) >= start
            );
          }
        }

        const pendingFetches: Promise<Response | null>[] = [];
        const fetchGrid = !coversWindow;
        const fetchOff = loadedOffRecords === null;

        if (fetchGrid) {
          const params = new URLSearchParams({ start, end, scope: "grid" });
          pendingFetches.push(screenFetch(`/api/admin/scheduling/week?${params.toString()}`));
        } else {
          pendingFetches.push(Promise.resolve(null));
        }

        if (fetchOff) {
          const offParams = new URLSearchParams({ start, end, page: "1", limit: "200" });
          pendingFetches.push(screenFetch(`/api/admin/scheduling/who-is-off?${offParams.toString()}`));
        } else {
          pendingFetches.push(Promise.resolve(null));
        }

        const [weekRes, offRes] = await Promise.all(pendingFetches);
        if (fetchGrid) {
          if (weekRes && weekRes.ok) {
            const data = (await weekRes.json().catch(() => ({}))) as EmployeeScheduleWeekResponse;
            loadedShifts = data.shifts ?? [];
            setAttentionShifts(loadedShifts);
            gridEmployees = data.employees ?? [];
          } else {
            setAttentionShifts([]);
          }
        }

        setAttentionEmployees(
          gridEmployees.map((employee) => ({
            ...employee,
            jobId: employee.jobId ?? null,
          })),
        );
        setAttentionAvailability([]);

        const publishedIds = loadedShifts
          .filter((shift) => Boolean(shift.workerId) && shift.isPublished !== false)
          .map((shift) => shift.id)
          .slice(0, 200);
        if (publishedIds.length) {
          const keepRes = await screenFetch(
            `/api/admin/scheduling/availability?keptShiftIds=${encodeURIComponent(publishedIds.join(","))}`,
          );
          if (keepRes.ok) {
            const keepData = (await keepRes.json().catch(() => ({}))) as {
              keeps?: Array<{ shiftId: string; workerId: string; workDate: string; startTime: string; endTime: string }>;
            };
            setAttentionKeeps(Array.isArray(keepData.keeps) ? keepData.keeps : []);
          } else {
            setAttentionKeeps([]);
          }
        } else {
          setAttentionKeeps([]);
        }

        if (loadedOffRecords !== null) {
          setAttentionOffRecords(loadedOffRecords);
        } else if (offRes && offRes.ok) {
          const offData = (await offRes.json().catch(() => ({}))) as { records?: OffRecord[] };
          setAttentionOffRecords(Array.isArray(offData.records) ? offData.records : []);
        } else {
          setAttentionOffRecords([]);
        }

        const credRevRes = await screenFetch("/api/admin/scheduling/credential-reviews").catch(() => null);
        if (credRevRes && credRevRes.ok) {
          const credRevData = (await credRevRes.json().catch(() => ({}))) as { reviews?: PendingCredentialReviewItem[] };
          setCredentialReviews(Array.isArray(credRevData.reviews) ? credRevData.reviews : []);
        } else {
          setCredentialReviews([]);
        }
      } catch {
        setAttentionShifts([]);
        setAttentionEmployees([]);
        setAttentionOffRecords([]);
        setAttentionAvailability([]);
        setAttentionKeeps([]);
        setCredentialReviews([]);
      }
    },
    [screenFetch],
  );

  const loadSchedule = useCallback(async () => {
    const seq = ++scheduleLoadSeq.current;
    setLoading(true);
    setWorkersLoading(true);
    const params = new URLSearchParams({ start: startDateStr, end: endDateStr, scope: "grid" });
    const workerParams = new URLSearchParams({ start: startDateStr, end: endDateStr, scope: "workers" });
    const offParams = new URLSearchParams({
      start: startDateStr,
      end: endDateStr,
      page: "1",
      limit: "200",
    });

    const loadWorkersImmediately = prioritizeWorkersRef.current;
    const gridPromise = screenFetch(`/api/admin/scheduling/week?${params.toString()}`);
    const workersPromise = loadWorkersImmediately
      ? screenFetch(`/api/admin/scheduling/week?${workerParams.toString()}`)
      : null;
    const offPromise = loadWorkersImmediately
      ? screenFetch(`/api/admin/scheduling/who-is-off?${offParams.toString()}`)
      : null;

    let loadedGridShifts: EmployeeScheduleShift[] = [];
    let loadedGridEmployees: EmployeeScheduleEmployee[] = [];
    let gridOk = false;

    try {
      const weekRes = await gridPromise;
      if (seq !== scheduleLoadSeq.current) return;
      if (!weekRes.ok) {
        setEmployees([]);
        setShifts([]);
      } else {
        const data = (await weekRes.json().catch(() => ({}))) as EmployeeScheduleWeekResponse;
        if (seq !== scheduleLoadSeq.current) return;
        gridOk = true;
        setCanViewBilling(!isSmb && data.meta?.canViewBilling === true);
        if (typeof data.meta?.canOverrideCredentials === "boolean") {
          setCanOverrideCredentials(data.meta.canOverrideCredentials);
        }
        if (data.meta?.locationScope) {
          setLocationScope(data.meta.locationScope);
        }
        if (data.meta?.schedulingRules) {
          setSchedulingRules(data.meta.schedulingRules);
        }
        loadedGridEmployees = (data.employees ?? []).map((employee) => ({
          ...employee,
          jobId: employee.jobId ?? null,
        }));
        setEmployees(loadedGridEmployees);
        loadedGridShifts = data.shifts ?? [];
        setShifts(loadedGridShifts);
        const byId = new Map(loadedGridShifts.map((s) => [s.id, s]));
        setCellDrawer((current) =>
          current
            ? {
                ...current,
                shifts: current.shifts.map((item) => byId.get(item.id) ?? item),
              }
            : null,
        );
        if (Array.isArray(data.facilityDepartments)) {
          setFacilityDepartments(data.facilityDepartments);
        }
        setCachedWeekShifts((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]));
          for (const s of loadedGridShifts) map.set(s.id, s);
          return [...map.values()];
        });
      }
    } catch {
      if (seq !== scheduleLoadSeq.current) return;
      setEmployees([]);
      setShifts([]);
    } finally {
      if (seq === scheduleLoadSeq.current) setLoading(false);
    }

    if (seq !== scheduleLoadSeq.current) return;

    const deferredWorkersPromise =
      workersPromise ?? screenFetch(`/api/admin/scheduling/week?${workerParams.toString()}`);
    const deferredOffPromise =
      offPromise ?? screenFetch(`/api/admin/scheduling/who-is-off?${offParams.toString()}`);
    const notesPromise = screenFetch(`/api/admin/scheduling/day-notes?${params.toString()}`).catch(() => null);

    void deferredWorkersPromise
      .then(async (workersRes) => {
        if (seq !== scheduleLoadSeq.current) return;
        if (!workersRes.ok) return;
        const data = (await workersRes.json().catch(() => ({}))) as EmployeeScheduleWeekResponse;
        if (seq !== scheduleLoadSeq.current) return;
        if (data.meta?.canViewBilling === true) setCanViewBilling(!isSmb);
        if (typeof data.meta?.canOverrideCredentials === "boolean") {
          setCanOverrideCredentials(data.meta.canOverrideCredentials);
        }
        if (data.meta?.locationScope) {
          setLocationScope(data.meta.locationScope);
        }
        if (data.meta?.schedulingRules) {
          setSchedulingRules(data.meta.schedulingRules);
        }
        setEmployees(
          (data.employees ?? []).map((employee) => ({
            ...employee,
            jobId: employee.jobId ?? null,
          }))
        );
        setAvailability(data.availability ?? []);
        setBudgets(data.budgets ?? []);
        if (Array.isArray(data.positionRequiredCredentials)) {
          setPositionRequiredCredentials(data.positionRequiredCredentials);
        }
        if (Array.isArray(data.qualifications)) {
          setQualifications(data.qualifications);
        }
      })
      .catch(() => {
        if (seq === scheduleLoadSeq.current) {
          setAvailability([]);
          setBudgets([]);
        }
      })
      .finally(() => {
        if (seq === scheduleLoadSeq.current) setWorkersLoading(false);
      });

    const resolvedOffPromise = deferredOffPromise
      .then(async (offRes) => {
        if (seq !== scheduleLoadSeq.current) return undefined;
        if (!offRes.ok) {
          setOffRecords([]);
          return [] as OffRecord[];
        }
        const offData = (await offRes.json().catch(() => ({}))) as { records?: OffRecord[] };
        if (seq !== scheduleLoadSeq.current) return undefined;
        const records = Array.isArray(offData.records) ? offData.records : [];
        setOffRecords(records);
        return records;
      })
      .catch(() => {
        if (seq === scheduleLoadSeq.current) setOffRecords([]);
        return undefined;
      });

    void notesPromise
      .then(async (notesRes) => {
        if (seq !== scheduleLoadSeq.current) return;
        if (notesRes && notesRes.ok) {
          const notesData = (await notesRes.json().catch(() => ({}))) as { notes?: ScheduleDayNote[] };
          if (seq !== scheduleLoadSeq.current) return;
          setDayNotes(Array.isArray(notesData.notes) ? notesData.notes : []);
        } else {
          setDayNotes([]);
        }
      })
      .catch(() => {
        if (seq === scheduleLoadSeq.current) setDayNotes([]);
      });

    void screenFetch(`/api/admin/scheduling/changes?start=${startDateStr}&end=${endDateStr}`)
      .then(async (changesRes) => {
        if (seq !== scheduleLoadSeq.current) return;
        if (!changesRes.ok) {
          setUnpublishedChangeCount(0);
          return;
        }
        const changesData = (await changesRes.json().catch(() => ({}))) as { changes?: unknown[] };
        if (seq !== scheduleLoadSeq.current) return;
        setUnpublishedChangeCount(Array.isArray(changesData.changes) ? changesData.changes.length : 0);
      })
      .catch(() => {
        if (seq === scheduleLoadSeq.current) setUnpublishedChangeCount(0);
      });

    void resolvedOffPromise.then((loadedOff) => {
      if (seq !== scheduleLoadSeq.current) return;
      if (gridOk) {
        void loadAttention({
          start: startDateStr,
          end: endDateStr,
          shifts: loadedGridShifts,
          employees: loadedGridEmployees,
          offRecords: loadedOff,
        });
      } else {
        void loadAttention();
      }
    });
  }, [setLoading, startDateStr, endDateStr, screenFetch, loadAttention, setEmployees, setShifts, setFacilityDepartments, setOffRecords, setDayNotes, isSmb]);
  useScreenRefresh(loadSchedule);

  useEffect(() => {
    setScheduleView(urlView);
  }, [urlView, setScheduleView]);

  useEffect(() => {
    setCoverageSummaryOn(readCoverageSummaryPreference());
    setDisplayPrefs(readScheduleDisplayPrefs());
    const localViews = readCustomSavedScheduleViews();
    setCustomSavedViews(localViews);
    void screenFetch("/api/admin/scheduling/saved-views")
      .then(async (res) => {
        if (!res.ok) return;
        const payload = (await res.json().catch(() => ({}))) as {
          views?: SavedScheduleView[];
          persisted?: boolean;
        };
        if (payload.persisted) {
          setSavedViewsPersisted(true);
          setCustomSavedViews(Array.isArray(payload.views) ? payload.views : []);
        }
      })
      .catch(() => undefined);
  }, [screenFetch, setCoverageSummaryOn, setDisplayPrefs]);

  const setCoverageSummary = useCallback((on: boolean) => {
    setCoverageSummaryOn(on);
    writeCoverageSummaryPreference(on);
  }, [setCoverageSummaryOn]);

  const handleScheduleViewChange = useCallback(
    (view: ScheduleViewMode, layout?: ScheduleLayout) => {
      setScheduleView(view);
      const params = new URLSearchParams(searchParams.toString());
      if (view === "list") params.set("view", "list");
      else params.delete("view");
      if (layout === "workers") params.set("layout", "workers");
      else if (layout === "coverage") params.delete("layout");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams, setScheduleView]
  );
  const activeLayout: ScheduleLayout | "list" = scheduleView === "list" ? "list" : urlLayout;

  useEffect(() => {
    void loadFacilities();
    void loadDepartments();
  }, [loadFacilities, loadDepartments]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const updateRangeMenuPosition = useCallback(() => {
    const trigger = rangeTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = 260;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    const primary =
      getComputedStyle(trigger).getPropertyValue("--brand-primary").trim() ||
      getComputedStyle(document.documentElement).getPropertyValue("--brand-primary").trim() ||
      "#BC8B41";
    setRangeBrandPrimary(primary);
    setRangeMenuStyle({
      position: "fixed",
      top: rect.bottom + 4,
      left,
      width,
      visibility: "visible",
      pointerEvents: "auto",
      zIndex: 300,
      ["--brand-primary" as string]: primary,
    });
  }, []);

  useLayoutEffect(() => {
    if (!rangeMenuOpen) return;
    updateRangeMenuPosition();
  }, [rangeMenuOpen, updateRangeMenuPosition]);

  useEffect(() => {
    if (!rangeMenuOpen) return;
    window.addEventListener("resize", updateRangeMenuPosition);
    window.addEventListener("scroll", updateRangeMenuPosition, true);
    return () => {
      window.removeEventListener("resize", updateRangeMenuPosition);
      window.removeEventListener("scroll", updateRangeMenuPosition, true);
    };
  }, [rangeMenuOpen, updateRangeMenuPosition]);

  useEffect(() => {
    if (!rangeMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rangeTriggerRef.current?.contains(target)) return;
      if (rangeMenuRef.current?.contains(target)) return;
      setRangeMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRangeMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [rangeMenuOpen]);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (addMenuRef.current?.contains(event.target as Node)) return;
      setAddMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAddMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [addMenuOpen]);

  useEffect(() => {
    if (confirmModal || (!addShiftOpen && !selectedShift)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (addShiftOpen) setAddShiftOpen(false);
        if (selectedShift) {
          setSelectedShift(null);
          setShiftModalMode("view");
          setSavingEditShift(false);
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [addShiftOpen, selectedShift, confirmModal]);

  const openOnly = searchParams.get("open") === "1";
  const facilityClientId = useMemo(
    () => new Map(facilities.map((facility) => [facility.id, facility.clientId])),
    [facilities],
  );
  const departmentNameById = useMemo(
    () => new Map(departments.map((department) => [department.id, department.name])),
    [departments],
  );
  const employeeRoleById = useMemo(
    () => new Map(employees.map((employee) => [employee.id, employee.jobRole])),
    [employees],
  );
  const clientNameById = useMemo(() => new Map(clients.map((client) => [client.id, client.name])), [clients]);
  const locationNameById = useMemo(
    () => new Map(facilities.map((facility) => [facility.id, facility.name])),
    [facilities],
  );
  const matchesScheduleFilters = useCallback(
    (shift: EmployeeScheduleShift) =>
      shiftMatchesScheduleFilters(shift, scheduleFilters, {
        facilityClientId,
        departmentNameById,
        employeeRoleById,
      }),
    [departmentNameById, employeeRoleById, facilityClientId, scheduleFilters],
  );
  const coverageShiftsUnscoped = useMemo(
    () => shifts.filter((shift) => matchesScheduleFilters(shift)),
    [matchesScheduleFilters, shifts],
  );
  const matchingWorkerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const shift of coverageShiftsUnscoped) {
      if (shift.workerId) ids.add(shift.workerId);
    }
    return ids;
  }, [coverageShiftsUnscoped]);
  const filteredEmployees = useMemo(
    () =>
      employees.filter((employee) =>
        employeeMatchesScheduleFilters(
          employee,
          scheduleFilters,
          matchingWorkerIds,
          clientNameById,
          locationNameById,
        ),
      ),
    [clientNameById, employees, locationNameById, matchingWorkerIds, scheduleFilters],
  );
  const filteredShifts = useMemo(() => {
    return shifts.filter((shift) => {
      const dateKey = shift.workDate.slice(0, 10);
      return (
        dateKey >= startDateStr &&
        dateKey <= endDateStr &&
        matchesScheduleFilters(shift) &&
        (!openOnly || !shift.workerId)
      );
    });
  }, [matchesScheduleFilters, openOnly, shifts, startDateStr, endDateStr]);
  const scheduledHours = useMemo(() => filteredShifts.reduce((minutes, shift) => {
    const interval = shiftIntervalMinutes({ ...shift, workDate: shift.workDate.slice(0, 10) });
    if (!interval) return minutes;
    const breakMins =
      typeof shift.unpaidBreakMinutes === "number" && Number.isFinite(shift.unpaidBreakMinutes)
        ? Math.max(0, shift.unpaidBreakMinutes)
        : 0;
    return minutes + Math.max(0, interval.end - interval.start - breakMins);
  }, 0) / 60, [filteredShifts]);

  /**
   * Coverage counts filled AND open slots, so "Open shifts only" must not drop assigned shifts
   * here (that would turn every cell into 0/n). Instead it narrows the grid to rows with gaps.
   */
  const weekCoverageShifts = useMemo(
    () => cachedWeekShifts.filter((shift) => matchesScheduleFilters(shift)),
    [cachedWeekShifts, matchesScheduleFilters],
  );
  const coverageShifts = coverageShiftsUnscoped;
  const coverageGroups = useMemo(
    () =>
      buildCoverageGroups({
        shifts: coverageShifts,
        facilities,
        clients,
        groupByClient: !isSmb,
        groupByDepartment: isSmb ? true : groupByDepartment,
        facilityDepartments: hasActiveScheduleFilters(scheduleFilters, openOnly)
          ? undefined
          : facilityDepartments,
      }),
    [coverageShifts, facilities, clients, isSmb, groupByDepartment, facilityDepartments, scheduleFilters, openOnly]
  );
  const visibleCoverageGroups = useMemo(() => {
    if (!displayPrefs.hideEmptyWorkers) return coverageGroups;
    return coverageGroups
      .map((group) => ({
        ...group,
        locations: group.locations
          .map((location) => ({
            ...location,
            departments: location.departments
              .map((department) => ({
                ...department,
                rows: department.rows.filter((row) => row.stats.need > 0),
              }))
              .filter((department) => department.rows.length > 0),
          }))
          .filter((location) => location.departments.length > 0),
      }))
      .filter((group) => group.locations.length > 0);
  }, [coverageGroups, displayPrefs.hideEmptyWorkers]);
  const displayWorkers = useMemo(() => {
    if (!displayPrefs.hideEmptyWorkers) return filteredEmployees;
    return filteredEmployees.filter((employee) => {
      const ids = new Set([employee.id, employee.profileId].filter(Boolean));
      const hasShift = coverageShifts.some((shift) => ids.has(shift.workerId));
      const hasOff = offRecords.some((record) => ids.has(record.workerId));
      return hasShift || hasOff;
    });
  }, [coverageShifts, displayPrefs.hideEmptyWorkers, filteredEmployees, offRecords]);
  const openShiftMenuCount = useMemo(
    () =>
      coverageShifts.filter((shift) => !shift.workerId?.trim() && effectiveShiftStatus(shift) !== "callout").length,
    [coverageShifts],
  );
  const clearTargets = useMemo(
    () =>
      coverageShifts.filter((shift) => {
        if (!shift.workerId?.trim()) return false;
        if (clearKeepConfirmed && effectiveShiftStatus(shift) === "confirmed") return false;
        return true;
      }),
    [clearKeepConfirmed, coverageShifts],
  );
  const coverageSummary = useMemo(
    () => ({
      ...coverageStats(coverageShifts),
      hours: sumScheduledHours(coverageShifts),
      overtime: overtimeHours(coverageShifts),
      payroll: estimatedLaborCost(coverageShifts),
      billing: estimatedBillingAndMargin(coverageShifts),
    }),
    [coverageShifts]
  );
  const clientNameByFacilityId = useMemo(() => {
    const map = new Map<string, string>();
    if (isSmb) return map;
    for (const facility of facilities) {
      const clientName = facility.clientId ? clientNameById.get(facility.clientId) : "";
      if (clientName) map.set(facility.id, clientName);
    }
    return map;
  }, [clientNameById, facilities, isSmb]);
  const attentionItems = useMemo(
    () =>
      computeScheduleAttentionItems({
        shifts: attentionShifts,
        employees: employees.length > 0 ? employees : attentionEmployees,
        offRecords: attentionOffRecords,
        availability: attentionAvailability.length > 0 ? attentionAvailability : availability,
        availabilityKeeps: attentionKeeps,
        clientNameByFacilityId,
      }),
    [attentionAvailability, attentionEmployees, attentionKeeps, attentionOffRecords, attentionShifts, availability, clientNameByFacilityId, employees],
  );
  const attentionUnfilledCount = useMemo(
    () => countUnfilledAttentionShifts(attentionShifts),
    [attentionShifts],
  );
  const dayNoteCountByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const note of dayNotes) {
      map.set(note.noteDate, (map.get(note.noteDate) ?? 0) + 1);
    }
    return map;
  }, [dayNotes]);
  const newShiftPaidHoursLabel = useMemo(() => {
    const interval = shiftIntervalMinutes({
      workDate: newShiftDate || startDateStr,
      startTime: newShiftStartTime,
      endTime: newShiftEndTime,
    });
    if (!interval) return "—";
    const netMinutes = Math.max(0, interval.end - interval.start - newShiftUnpaidBreak);
    const hours = Math.round((netMinutes / 60) * 100) / 100;
    return `${hours} h`;
  }, [newShiftDate, startDateStr, newShiftStartTime, newShiftEndTime, newShiftUnpaidBreak]);
  const editShiftPaidHoursLabel = useMemo(() => {
    const interval = shiftIntervalMinutes({
      workDate: editShiftDate || startDateStr,
      startTime: editShiftStartTime,
      endTime: editShiftEndTime,
    });
    if (!interval) return "—";
    const netMinutes = Math.max(0, interval.end - interval.start - editShiftUnpaidBreak);
    const hours = Math.round((netMinutes / 60) * 100) / 100;
    return `${hours} h`;
  }, [editShiftDate, startDateStr, editShiftStartTime, editShiftEndTime, editShiftUnpaidBreak]);

  const newShiftTargetDates = useMemo(() => {
    if (newShiftDates.length > 1) return newShiftDates;
    if (!newShiftDate || newShiftRepeatDays.length === 0) return [newShiftDate];
    const [y, m, d] = newShiftDate.split("-").map(Number);
    if (!y || !m || !d) return [newShiftDate];
    const anchor = easternWallClockToDate(y, m, d);
    const daySet = new Set(newShiftRepeatDays);
    const totalDays = Math.max(7, Math.min(56, newShiftRepeatWeeks * 7));
    const dates: string[] = [];
    for (let offset = 0; offset < totalDays && dates.length < 28; offset += 1) {
      const candidate = addEasternDays(anchor, offset);
      const weekday = candidate.getUTCDay();
      if (offset === 0 || daySet.has(weekday)) {
        dates.push(easternDateString(candidate));
      }
    }
    return dates.length > 0 ? dates : [newShiftDate];
  }, [newShiftDates, newShiftDate, newShiftRepeatDays, newShiftRepeatWeeks]);

  const newShiftConflictStatus = useMemo(
    () =>
      computeNewShiftConflictStatus({
        workerId: newShiftWorkerId,
        employees,
        targetDates: newShiftTargetDates,
        offRecords,
        shifts,
        startTime: newShiftStartTime,
        endTime: newShiftEndTime,
      }),
    [newShiftWorkerId, employees, newShiftTargetDates, offRecords, shifts, newShiftStartTime, newShiftEndTime],
  );

  const showCoverageSummaryControls = calendarRangeView === "week" || calendarRangeView === "2week";
  const coverageDayStats = useMemo(() => {
    const byDay = new Map<string, typeof coverageShifts>();
    for (const shift of coverageShifts) {
      const key = shift.workDate.slice(0, 10);
      byDay.set(key, [...(byDay.get(key) ?? []), shift]);
    }
    return rangeDays.map((day) => coverageStats(byDay.get(easternDateString(day)) ?? []));
  }, [coverageShifts, rangeDays]);

  const listDays = useMemo(() => {
    const employeeNameById = new Map(employees.map((employee) => [employee.id, employee.name]));
    const filteredWorkerIds = new Set(filteredEmployees.flatMap((employee) => [employee.id, employee.profileId]));
    const hasFilters = hasActiveScheduleFilters(scheduleFilters, false);
    return rangeDays.map((day, dayIndex) => {
      const dateKey = easternDateString(day);
      const entries: ListDayEntry[] = [];

      const dayShifts = filteredShifts
        .filter((shift) => shift.workDate.slice(0, 10) === dateKey)
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));

      for (const [shiftIndex, shift] of dayShifts.entries()) {
        const theme = LIST_SHIFT_THEMES[(dayIndex + shiftIndex) % LIST_SHIFT_THEMES.length];
        const workerName = employeeNameById.get(shift.workerId);
        entries.push({
          id: `shift-${shift.id}`,
          kind: "shift",
          title: formatShiftRange(shift.startTime, shift.endTime, shift.workDate),
          detail: workerName
            ? `${workerName} · ${shift.department || shift.title || "Working hours"}`
            : `Unassigned · ${shift.department || shift.title || "Working hours"}`,
          bg: theme.bg,
          text: theme.text,
          shift,
        });
      }

      for (const record of openOnly ? [] : offRecords) {
        if (hasFilters && !filteredWorkerIds.has(record.workerId)) continue;
        if (dateKey < record.startDate.slice(0, 10) || dateKey > record.endDate.slice(0, 10)) {
          continue;
        }
        entries.push({
          id: `pto-${record.id}-${dateKey}`,
          kind: "pto",
          title: record.offType || "PTO",
          detail: record.name || "Time off",
          bg: PTO_THEME.bg,
          text: PTO_THEME.text,
        });
      }

      return { day, dateKey, label: formatListDayLabel(day), entries };
    });
  }, [rangeDays, filteredShifts, offRecords, employees, filteredEmployees, scheduleFilters, openOnly]);

  const applyRange = useCallback((start: Date, end: Date, preset: RangePreset) => {
    const normalizedStart = startOfEasternDay(start);
    const normalizedEnd = startOfEasternDay(end);
    if (normalizedStart.getTime() > normalizedEnd.getTime()) {
      toast.error("Start date must be on or before end date.");
      return false;
    }
    const days = inclusiveDayCount(normalizedStart, normalizedEnd);
    if (days > MAX_RANGE_DAYS) {
      toast.error(`Date range can be at most ${MAX_RANGE_DAYS} days.`);
      return false;
    }
    setRangeStart(normalizedStart);
    setRangeEnd(normalizedEnd);
    setSelectedKeys(new Set());
    setRangePreset(preset);
    setCalendarRangeView(preset === "this_week" ? "week" : "custom");
    setDraftStart(easternDateString(normalizedStart));
    setDraftEnd(easternDateString(normalizedEnd));
    setRangeMenuOpen(false);
    return true;
  }, [setCalendarRangeView, setRangeEnd, setRangePreset, setRangeStart]);

  const applyCalendarView = (view: Exclude<ScheduleRangeView, "custom">, anchor = rangeStart) => {
    const range = scheduleViewRange(view, anchor);
    applyRange(range.start, range.end, view === "week" ? "this_week" : "custom");
    setCalendarRangeView(view);
  };

  const applyPreset = useCallback(
    (preset: RangePreset) => {
      const today = startOfEasternDay(new Date());
      if (preset === "this_week") {
        const week = defaultWeekRange(today);
        applyRange(week.start, week.end, "this_week");
        return;
      }
      if (preset === "next_7") {
        applyRange(today, addEasternDays(today, 6), "next_7");
        return;
      }
      if (preset === "next_14") {
        applyRange(today, addEasternDays(today, 13), "next_14");
        return;
      }
      if (preset === "next_30") {
        applyRange(today, addEasternDays(today, 29), "next_30");
      }
    },
    [applyRange]
  );

  const applyCustomRange = () => {
    const start = parseEasternDateInput(draftStart);
    const end = parseEasternDateInput(draftEnd);
    if (!start || !end) {
      toast.error("Enter a valid start and end date.");
      return;
    }
    applyRange(start, end, "custom");
  };

  const handlePrevRange = () => {
    if (calendarRangeView === "month") { applyCalendarView("month", addEasternDays(rangeStart, -1)); return; }
    const nextStart = addEasternDays(rangeStart, -rangeLength);
    const nextEnd = addEasternDays(rangeEnd, -rangeLength);
    setRangeStart(nextStart);
    setRangeEnd(nextEnd);
    setSelectedKeys(new Set());
    setRangePreset("custom");
    setDraftStart(easternDateString(nextStart));
    setDraftEnd(easternDateString(nextEnd));
  };

  const handleNextRange = () => {
    if (calendarRangeView === "month") { applyCalendarView("month", addEasternDays(rangeEnd, 1)); return; }
    const nextStart = addEasternDays(rangeStart, rangeLength);
    const nextEnd = addEasternDays(rangeEnd, rangeLength);
    setRangeStart(nextStart);
    setRangeEnd(nextEnd);
    setSelectedKeys(new Set());
    setRangePreset("custom");
    setDraftStart(easternDateString(nextStart));
    setDraftEnd(easternDateString(nextEnd));
  };

  const openAddShift = useCallback((prefill?: Partial<AddShiftPrefill> & { workerId?: string; startTime?: string; endTime?: string; slots?: number }) => {
    const multiDates = prefill?.dates && prefill.dates.length > 1 ? prefill.dates : [];
    setQuickAdd(null);
    setNewShiftDate(multiDates[0] ?? prefill?.date ?? startDateStr);
    setNewShiftDates(multiDates);
    setNewShiftSlots(Math.max(1, Math.min(20, prefill?.slots ?? 1)));
    setNewShiftWorkerId(prefill?.workerId ?? "");
    setNewShiftFacilityId(prefill?.facilityId ?? "");
    setNewShiftDepartmentId(prefill?.departmentId ?? "");
    setNewShiftTitle(prefill?.title ?? "");
    setNewShiftCustomPosition(false);
    setNewShiftStartTime(prefill?.startTime ?? "08:00");
    setNewShiftEndTime(prefill?.endTime ?? "17:00");
    setNewShiftNotes("");
    setNewShiftUnpaidBreak(0);
    setNewShiftRepeatRule("");
    setNewShiftRepeatDays([]);
    setNewShiftRepeatWeeks(4);
    setNewShiftTags([]);
    setNewShiftTasks([]);
    setNewShiftTaskDraft("");
    setNewShiftColor("");
    setNewShiftMoreOpen(false);
    setCreateShiftError(null);
    setCreateShiftFieldErrors({});
    setAddShiftOpen(true);
  }, [startDateStr]);

  const quickAddDate = useCallback(() => {
    if (calendarRangeView === "day") return startDateStr;
    const today = easternDateString(new Date());
    if (today >= startDateStr && today <= endDateStr) return today;
    return startDateStr;
  }, [calendarRangeView, endDateStr, startDateStr]);

  const openQuickAdd = useCallback((prefill?: Partial<AddShiftPrefill>) => {
    const today = easternDateString(new Date());
    const requested = (prefill?.dates?.length ? prefill.dates : [prefill?.date ?? quickAddDate()]).filter(Boolean);
    const dates = requested.filter((date) => date >= today);
    const date = dates[0] ?? requested[0] ?? quickAddDate();
    setAddMenuOpen(false);
    setAddShiftOpen(false);
    setQuickAddError(null);
    setQuickAdd({
      date,
      dates: dates.length > 0 ? dates : date >= today ? [date] : [],
      facilityId: prefill?.facilityId ?? "",
      departmentId: prefill?.departmentId ?? "",
      title: prefill?.title ?? "",
    });
  }, [quickAddDate]);

  useEffect(() => {
    if (!undoEntry) return;
    const ms = Math.max(0, undoEntry.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      setUndoEntry((current) => (current?.id === undoEntry.id ? null : current));
    }, ms + 50);
    return () => window.clearTimeout(timer);
  }, [undoEntry]);

  const pushUndo = useCallback((entry: Omit<ScheduleUndoEntry, "id" | "expiresAt">) => {
    const hasWork =
      (entry.createdShiftIds?.length ?? 0) > 0 ||
      (entry.restoredShifts?.length ?? 0) > 0 ||
      (entry.recreatedShifts?.length ?? 0) > 0;
    if (!hasWork) return;
    setUndoEntry({
      ...entry,
      id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      expiresAt: Date.now() + SCHEDULE_UNDO_TTL_MS,
    });
  }, []);

  const handleUndo = useCallback(async () => {
    if (!undoEntry || undoBusy) return;
    const target = undoEntry;
    setUndoBusy(true);
    setUndoEntry(null);
    try {
      await executeScheduleUndo(target, screenFetch);
      toast.success(`Undid: ${target.label}`);
      setCellDrawer(null);
      await loadSchedule();
      await loadAttention();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to undo change.");
    } finally {
      setUndoBusy(false);
    }
  }, [loadAttention, loadSchedule, screenFetch, undoBusy, undoEntry]);

  const openCoverageCell = (target: CoverageCellTarget) => {
    setCellDrawer({
      position: target.row.position,
      facility: target.locationName,
      department: target.row.department,
      facilityId: target.row.facilityId,
      departmentId: target.row.departmentId,
      dateKey: target.dateKey,
      shifts: target.shifts,
      initialFindOpen: target.initialFindOpen,
    });
  };

  const openSingleShiftDrawer = (shift: EmployeeScheduleShift) => {
    const dateKey = shift.workDate.slice(0, 10);
    const sameCellShifts = coverageShifts.filter(
      (item) =>
        item.workDate.slice(0, 10) === dateKey &&
        (item.facilityId ?? null) === (shift.facilityId ?? null) &&
        (isSmb || groupByDepartment ? (item.departmentId ?? null) === (shift.departmentId ?? null) : true) &&
        item.title.trim().toLowerCase() === shift.title.trim().toLowerCase()
    );
    setCellDrawer({
      position: shift.title,
      facility: shift.facility || `No ${siteTerms.one.toLowerCase()}`,
      department: shift.department,
      facilityId: shift.facilityId,
      departmentId: shift.departmentId,
      dateKey,
      shifts: sameCellShifts.length > 0 ? sameCellShifts : [shift],
      initialShiftId: shift.id,
    });
  };

  const selectedShifts = useMemo(
    () => shiftsForCoverageKeys(coverageGroups, selectedKeys),
    [coverageGroups, selectedKeys]
  );

  const toggleSelect = (key: string) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleDaySelect = (dateKey: string) => {
    const keys = coverageKeysForDate(coverageGroups, dateKey);
    if (!keys.length) return;
    setSelectedKeys((current) => {
      const next = new Set(current);
      const allOn = keys.every((key) => next.has(key));
      for (const key of keys) {
        if (allOn) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedKeys(new Set());
    setSelectMode(false);
  };

  const runBulk = async (work: () => Promise<void>) => {
    if (bulkBusy) return;
    setBulkBusy(true);
    try {
      await work();
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Bulk action failed.");
    } finally {
      setBulkBusy(false);
    }
  };

  const sendWeekMutationWithOverrides = async (
    method: "POST" | "PATCH",
    payload: Record<string, unknown>,
    hasWorker: boolean,
    fallbackError: string,
  ): Promise<{ shift?: EmployeeScheduleShift }> => {
    const attempt = async (body: Record<string, unknown>): Promise<{ shift?: EmployeeScheduleShift }> => {
      const res = await screenFetch("/api/admin/scheduling/week", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        return (await res.json().catch(() => ({}))) as { shift?: EmployeeScheduleShift };
      }
      const err = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (err.code === "AVAILABILITY_WARNING" && hasWorker && body.availabilityOverride !== true) {
        const proceed = window.confirm(`${err.error || "This worker is unavailable at this time (set by worker)."}\n\nAssign anyway?`);
        if (!proceed) throw new Error("Assignment cancelled.");
        return attempt({ ...body, availabilityOverride: true });
      }
      if (err.code === "HOURS_LIMIT_WARNING" && hasWorker && body.hoursOverride !== true) {
        const proceed = window.confirm(`${err.error || "Weekly hours limit exceeded."}\n\nAssign anyway?`);
        if (!proceed) throw new Error("Assignment cancelled.");
        return attempt({ ...body, hoursOverride: true });
      }
      throw new Error(err.error || fallbackError);
    };
    return attempt(payload);
  };

  const postShiftCopy = async (shift: EmployeeScheduleShift, workDate: string, workerId: string | null): Promise<string | null> => {
    const data = await sendWeekMutationWithOverrides(
      "POST",
      {
        ...shiftMutationPayload(shift, { workDate, workerId: workerId ?? "" }),
        confirmPastDate: workDate < easternDateString(new Date()) ? true : undefined,
      },
      Boolean(workerId),
      "Failed to create shift.",
    );
    return data.shift?.id ?? null;
  };

  const patchShift = async (
    shift: EmployeeScheduleShift,
    workerId: string | null,
    override?: {
      credentialOverride?: boolean;
      credentialOverrideReason?: string | null;
      availabilityOverride?: boolean;
      hoursOverride?: boolean;
    },
  ) => {
    await sendWeekMutationWithOverrides(
      "PATCH",
      {
        id: shift.id,
        ...shiftMutationPayload(shift, { workerId: workerId ?? "" }),
        ...(override?.credentialOverride
          ? {
              credentialOverride: true,
              credentialOverrideReason: override.credentialOverrideReason ?? null,
            }
          : {}),
        ...(override?.availabilityOverride ? { availabilityOverride: true } : {}),
        ...(override?.hoursOverride ? { hoursOverride: true } : {}),
      },
      Boolean(workerId),
      "Failed to update shift.",
    );
  };

  const handleCopySingleCell = (rowKey: string, dateKey: string, cellShifts: EmployeeScheduleShift[]) => {
    if (!cellShifts.length) return;
    setClipboard(clipboardFromSelection(coverageGroups, [coverageCellKey(rowKey, dateKey)], startDateStr));
    toast.success("Cell copied. Paste into any day or week.");
  };

  const handlePasteAtDate = (targetDateKey: string) => {
    if (!clipboard || !clipboard.items.length) return;
    const executePaste = () =>
      runBulk(async () => {
        const createdIds: string[] = [];
        const baseOffset = clipboard.items[0].offset;
        const [ty, tm, td] = targetDateKey.split("-").map(Number);
        const targetAnchor = easternWallClockToDate(ty, tm, td);
        for (const item of clipboard.items) {
          const workDate = pasteWorkDate(targetAnchor, item.offset - baseOffset);
          for (const shift of item.shifts) {
            const createdId = await postShiftCopy(shift, workDate, null);
            if (createdId) createdIds.push(createdId);
          }
        }
        setClipboard(null);
        const count = createdIds.length || clipboard.items.reduce((sum, item) => sum + item.shifts.length, 0);
        pushUndo({ label: `Pasted ${count} open shift${count === 1 ? "" : "s"}`, createdShiftIds: createdIds });
        toast.success(`${count} open shift${count === 1 ? "" : "s"} pasted.`);
      });

    const past = targetDateKey < easternDateString(new Date());
    if (past) {
      setConfirmModal({
        title: "Paste shifts onto past dates?",
        description: "Some pasted shifts fall on past dates. Do you want to continue?",
        confirmLabel: "Yes",
        cancelLabel: "No",
        busyLabel: "Pasting…",
        tone: "warning",
        onConfirm: executePaste,
      });
      return;
    }
    void executePaste();
  };

  const handleAssignWorker = async (
    shift: EmployeeScheduleShift,
    workerId: string | null,
    override?: { credentialOverride: boolean; credentialOverrideReason?: string | null; availabilityOverride?: boolean },
  ) => {
    const beforeSnapshot = snapshotShiftForUndo(shift);
    setDrawerBusy(true);
    try {
      await patchShift(shift, workerId, override);
      const updatedShift: EmployeeScheduleShift = { ...shift, workerId: workerId ?? "" };
      setShifts((current) => current.map((item) => (item.id === shift.id ? updatedShift : item)));
      setCellDrawer((current) =>
        current
          ? {
              ...current,
              shifts: current.shifts.map((item) => (item.id === shift.id ? updatedShift : item)),
              initialShiftId: shift.id,
              initialFindOpen: false,
            }
          : null
      );
      if (workerId) {
        const workerName = employees.find((e) => e.id === workerId)?.name || "Employee";
        pushUndo({ label: `Assigned ${workerName}`, restoredShifts: [beforeSnapshot] });
        toast.success(override?.credentialOverride ? `Assigned ${workerName} (with override).` : `Assigned ${workerName}.`);
      } else {
        pushUndo({ label: `Unassigned ${shift.title}`, restoredShifts: [beforeSnapshot] });
        toast.success("Moved shift back to open.");
      }
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update assignment.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleSaveOpenShiftRules = async (payload: {
    shiftId: string;
    action: "post" | "draft";
    pickupRule: "auto_confirm" | "approval";
    incentiveAmount: number | null;
    incentiveLabel: string | null;
    claimDeadline: string | null;
    notes: string | null;
  }) => {
    setDrawerBusy(true);
    try {
      const res = await screenFetch("/api/admin/scheduling/open-shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to save open shift.");
      setPostOpenModalShift(null);
      toast.success(payload.action === "draft" ? "Open shift draft saved." : "Open shift posted.");
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save open shift.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleSendNotifyEligible = async (shiftId: string, workerIds: string[]) => {
    setDrawerBusy(true);
    try {
      const res = await screenFetch("/api/admin/scheduling/open-shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "notify", shiftId, workerIds }),
      });
      const json = (await res.json().catch(() => ({}))) as { notifiedCount?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to notify eligible workers.");
      setNotifyModalShift(null);
      const count = json.notifiedCount ?? workerIds.length;
      toast.success(`Notified ${count} eligible worker${count === 1 ? "" : "s"}.`);
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to notify eligible workers.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleOfferShift = async (shift: EmployeeScheduleShift, mode: "top_3" | "team") => {
    setDrawerBusy(true);
    try {
      const res = await screenFetch("/api/admin/scheduling/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shiftId: shift.id, mode }),
      });
      const json = (await res.json().catch(() => ({}))) as { sentCount?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to send shift offer.");
      const count = json.sentCount ?? 0;
      toast.success(`Offer sent to ${count} worker${count === 1 ? "" : "s"}.`);
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send shift offer.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleCloseOrReopenOpenShift = async (
    shift: EmployeeScheduleShift,
    action: "close" | "reopen",
  ) => {
    setDrawerBusy(true);
    try {
      const res = await screenFetch("/api/admin/scheduling/open-shifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, shiftId: shift.id }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to update open shift.");
      toast.success(action === "reopen" ? "Open shift reopened for pickup." : "Open shift closed.");
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update open shift.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleReviewClaim = async (claimId: string, decision: "approved" | "declined") => {
    setDrawerBusy(true);
    try {
      const res = await screenFetch(`/api/admin/scheduling/claims/${encodeURIComponent(claimId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to review claim.");
      toast.success(decision === "approved" ? "Claim approved and worker assigned." : "Claim declined.");
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to review claim.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleApproveAllClaims = () => {
    void runBulk(async () => {
      const res = await screenFetch("/api/admin/scheduling/claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve_all" }),
      });
      const json = (await res.json().catch(() => ({}))) as { approvedCount?: number; skippedCount?: number; error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to approve claims.");
      const approved = json.approvedCount ?? 0;
      toast.success(approved ? `Approved ${approved} claim${approved === 1 ? "" : "s"}.` : "No pending claims could be approved.");
      await loadAttention();
    });
  };

  const handleTransitionShiftStatus = async (
    shift: EmployeeScheduleShift,
    action: ShiftStatusAction,
    reason?: string | null,
  ) => {
    const beforeSnapshot = action === "callout" || action === "clear_callout" ? snapshotShiftForUndo(shift) : null;
    setDrawerBusy(true);
    try {
      const response = await screenFetch("/api/admin/scheduling/week", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: shift.id, action, reason: reason ?? null }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        shift?: EmployeeScheduleShift;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error || "Failed to update shift status.");
      const updated = payload.shift ?? shift;
      setShifts((current) => current.map((item) => (item.id === shift.id ? updated : item)));
      setCellDrawer((current) =>
        current
          ? {
              ...current,
              shifts: current.shifts.map((item) => (item.id === shift.id ? updated : item)),
              initialShiftId: shift.id,
            }
          : null,
      );
      const label =
        action === "confirm"
          ? "Shift marked confirmed."
          : action === "request_confirmation"
            ? `Confirmation request sent to ${employees.find((employee) => employee.id === shift.workerId)?.name || "the worker"}.`
            : action === "callout"
              ? "Call-out recorded and shift reopened."
              : "Call-out cleared.";
      if (beforeSnapshot) {
        pushUndo({
          label: action === "callout" ? `Marked ${shift.title} as call-out` : `Cleared call-out on ${shift.title}`,
          restoredShifts: [beforeSnapshot],
        });
      }
      toast.success(label);
      await loadSchedule();
      await loadAttention();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update shift status.");
    } finally {
      setDrawerBusy(false);
    }
  };

  const handleSaveDayNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dayNotesDate || savingDayNote) return;
    const text = newDayNoteText.trim();
    if (!text) {
      toast.error("Enter a note before saving.");
      return;
    }
    setSavingDayNote(true);
    try {
      const response = await screenFetch("/api/admin/scheduling/day-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteDate: dayNotesDate,
          noteText: text,
          facilityId: scheduleFilters.locations.length === 1 ? scheduleFilters.locations[0] : null,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        note?: ScheduleDayNote;
        error?: string;
      };
      if (!response.ok || !payload.note) {
        throw new Error(payload.error || "Failed to save day note.");
      }
      setDayNotes((current) => [...current, payload.note!]);
      setNewDayNoteText("");
      toast.success("Day note added.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save day note.");
    } finally {
      setSavingDayNote(false);
    }
  };

  const handleDeleteDayNote = async (noteId: string) => {
    try {
      const response = await screenFetch("/api/admin/scheduling/day-notes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: noteId }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Failed to delete day note.");
      setDayNotes((current) => current.filter((item) => item.id !== noteId));
      toast.success("Day note removed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete day note.");
    }
  };

  const handleDrawerDeleteShift = (shift: EmployeeScheduleShift) => {
    if (drawerBusy) return;
    setConfirmModal({
      title: "Delete shift?",
      description: `Delete shift "${shift.title}"? This action cannot be undone.`,
      confirmLabel: "Yes, delete",
      cancelLabel: "No",
      busyLabel: "Deleting…",
      tone: "danger",
      onConfirm: async () => {
        const beforeSnapshot = snapshotShiftForUndo(shift);
        setDrawerBusy(true);
        try {
          const response = await screenFetch("/api/admin/scheduling/week", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: shift.id }),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(payload.error || "Failed to delete shift.");
          setCellDrawer((current) => {
            if (!current) return null;
            const remaining = current.shifts.filter((item) => item.id !== shift.id);
            return remaining.length ? { ...current, shifts: remaining } : null;
          });
          const { id: _omittedId, ...recreatePayload } = beforeSnapshot;
          void _omittedId;
          pushUndo({ label: `Deleted ${shift.title}`, recreatedShifts: [recreatePayload] });
          await loadSchedule();
          toast.success("Shift deleted.");
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Failed to delete shift.");
        } finally {
          setDrawerBusy(false);
        }
      },
    });
  };

  const handleMoveWorkerShift = async (
    shift: EmployeeScheduleShift,
    targetWorkerId: string,
    targetDateKey: string
  ) => {
    if (shift.workerId === targetWorkerId && shift.workDate.slice(0, 10) === targetDateKey) return;
    const worker = employees.find((e) => e.id === targetWorkerId);
    const workerIds = new Set([targetWorkerId, worker?.profileId].filter(Boolean));
    const offHit = offRecords.find(
      (record) =>
        workerIds.has(record.workerId) &&
        targetDateKey >= record.startDate.slice(0, 10) &&
        targetDateKey <= record.endDate.slice(0, 10)
    );
    if (offHit) {
      toast.error(`${worker?.name ?? "Employee"} is on approved ${offHit.offType || "time off"} that day.`);
      return;
    }
    const overlap = findLoadedOverlap(targetWorkerId, targetDateKey, shift.startTime, shift.endTime, shift.id);
    if (overlap) {
      toast.error(
        formatEmployeeShiftOverlapMessage({
          title: overlap.title,
          workDate: overlap.workDate.slice(0, 10),
          startTime: overlap.startTime,
          endTime: overlap.endTime,
        })
      );
      return;
    }
    const beforeSnapshot = snapshotShiftForUndo(shift);
    try {
      await sendWeekMutationWithOverrides(
        "PATCH",
        {
          id: shift.id,
          ...shiftMutationPayload(shift, { workDate: targetDateKey, workerId: targetWorkerId }),
        },
        true,
        "Failed to move shift.",
      );
      pushUndo({
        label: `Moved ${shift.title} to ${worker?.name ?? "worker"}`,
        restoredShifts: [beforeSnapshot],
      });
      toast.success(`Moved shift to ${worker?.name ?? "worker"} on ${formatEastern(targetDateKey, { month: "short", day: "numeric" })}.`);
      await loadSchedule();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to move shift.");
    }
  };

  const handleBulkCopy = () => {
    if (!selectedKeys.size) return;
    setClipboard(clipboardFromSelection(coverageGroups, selectedKeys, startDateStr));
    setSelectedKeys(new Set());
    toast.success(`${selectedKeys.size} cell${selectedKeys.size === 1 ? "" : "s"} copied. Open another week to paste.`);
  };

  const handleBulkPaste = () => {
    if (!clipboard) return;
    const executeBulkPaste = () =>
      runBulk(async () => {
        const createdIds: string[] = [];
        for (const item of clipboard.items) {
          const workDate = pasteWorkDate(rangeStart, item.offset);
          for (const shift of item.shifts) {
            const createdId = await postShiftCopy(shift, workDate, null);
            if (createdId) createdIds.push(createdId);
          }
        }
        const count = createdIds.length || clipboard.items.reduce((sum, item) => sum + item.shifts.length, 0);
        setClipboard(null);
        pushUndo({ label: `Pasted ${count} open shift${count === 1 ? "" : "s"}`, createdShiftIds: createdIds });
        toast.success(`${count} open shift${count === 1 ? "" : "s"} pasted.`);
      });

    const past = clipboard.items.some((item) => pasteWorkDate(rangeStart, item.offset) < easternDateString(new Date()));
    if (past) {
      setConfirmModal({
        title: "Paste shifts onto past dates?",
        description: "Some pasted shifts fall on past dates. Do you want to continue?",
        confirmLabel: "Yes",
        cancelLabel: "No",
        busyLabel: "Pasting…",
        tone: "warning",
        onConfirm: executeBulkPaste,
      });
      return;
    }
    void executeBulkPaste();
  };

  const handleBulkRepeat = () => {
    if (!selectedShifts.length) {
      toast.error("Select at least one cell with shifts.");
      return;
    }
    const executeRepeat = () =>
      runBulk(async () => {
        const createdIds: string[] = [];
        let created = 0;
        const projected = shifts.slice();
        for (const shift of selectedShifts) {
          const workDate = nextShiftDate(shift.workDate, 7);
          const workerId = shift.workerId?.trim() || null;
          const conflict = Boolean(
            workerId &&
              projected.some(
                (other) =>
                  other.workerId === workerId &&
                  shiftsOverlap(
                    { workDate, startTime: shift.startTime, endTime: shift.endTime },
                    { workDate: other.workDate.slice(0, 10), startTime: other.startTime, endTime: other.endTime }
                  )
              )
          );
          const createdId = await postShiftCopy(shift, workDate, conflict ? null : workerId);
          if (createdId) createdIds.push(createdId);
          projected.push({ ...shift, workDate, workerId: conflict ? "" : workerId ?? "" });
          created += 1;
        }
        clearSelection();
        pushUndo({ label: `Repeated ${created} shift${created === 1 ? "" : "s"}`, createdShiftIds: createdIds });
        toast.success(`Repeated ${created} shift${created === 1 ? "" : "s"} onto the following week.`);
      });

    const past = selectedShifts.some((shift) => nextShiftDate(shift.workDate, 7) < easternDateString(new Date()));
    if (past) {
      setConfirmModal({
        title: "Repeat shifts onto past dates?",
        description: "Some repeated shifts fall on past dates. Do you want to continue?",
        confirmLabel: "Yes",
        cancelLabel: "No",
        busyLabel: "Repeating…",
        tone: "warning",
        onConfirm: executeRepeat,
      });
      return;
    }
    void executeRepeat();
  };

  const handleBulkAutoFill = () => {
    if (workersLoading) {
      toast.error("Worker list is still loading. Try auto-fill again in a moment.");
      return;
    }
    const open = selectedShifts.filter((shift) => !shift.workerId?.trim());
    if (!open.length) {
      toast.error("No open shifts in the selection.");
      return;
    }
    void runBulk(async () => {
      const assigned = shifts.slice();
      const restored: ReturnType<typeof snapshotShiftForUndo>[] = [];
      let filled = 0;
      for (const shift of open) {
        const workerId = pickAutoFillWorker(shift, filteredEmployees, assigned, availability, {
          isSmb,
          facilityClientId: shift.facilityId ? facilityClientId.get(shift.facilityId) ?? null : null,
          requiredCredentials: positionRequiredCredentials,
          requireApprovedCredentials: schedulingRules.requireApprovedCredentials,
          availabilityFeedsAutoFill: schedulingRules.availabilityFeedsAutoFill,
          maxHoursPerWeekDefault: schedulingRules.maxHoursPerWeekDefault,
        });
        if (!workerId) continue;
        restored.push(snapshotShiftForUndo(shift));
        await patchShift(shift, workerId);
        assigned.push({ ...shift, workerId });
        const index = assigned.findIndex((item) => item.id === shift.id);
        if (index >= 0) assigned[index] = { ...shift, workerId };
        filled += 1;
      }
      clearSelection();
      if (filled > 0) pushUndo({ label: `Auto-filled ${filled} shift${filled === 1 ? "" : "s"}`, restoredShifts: restored });
      toast.success(filled ? `Auto-filled ${filled} shift${filled === 1 ? "" : "s"}.` : "No matching workers were free for those open shifts.");
    });
  };

  const handleAttentionAutoFill = () => {
    if (workersLoading && attentionEmployees.length === 0) {
      toast.error("Worker list is still loading. Try auto-fill again in a moment.");
      return;
    }
    const { start, end } = attentionWindowKeys();
    const open = attentionShifts.filter((shift) => {
      const dateKey = shift.workDate.slice(0, 10);
      return dateKey >= start && dateKey <= end && !shift.workerId?.trim();
    });
    if (!open.length) {
      toast.error("No unfilled shifts in the next 7 days.");
      return;
    }
    const pool = attentionEmployees.length > 0 ? attentionEmployees : employees;
    void runBulk(async () => {
      const assigned = attentionShifts.slice();
      const restored: ReturnType<typeof snapshotShiftForUndo>[] = [];
      let filled = 0;
      for (const shift of open) {
        const workerId = pickAutoFillWorker(shift, pool, assigned, availability, {
          isSmb,
          facilityClientId: shift.facilityId ? facilityClientId.get(shift.facilityId) ?? null : null,
          requiredCredentials: positionRequiredCredentials,
          requireApprovedCredentials: schedulingRules.requireApprovedCredentials,
          availabilityFeedsAutoFill: schedulingRules.availabilityFeedsAutoFill,
          maxHoursPerWeekDefault: schedulingRules.maxHoursPerWeekDefault,
        });
        if (!workerId) continue;
        restored.push(snapshotShiftForUndo(shift));
        await patchShift(shift, workerId);
        assigned.push({ ...shift, workerId });
        filled += 1;
      }
      if (filled > 0) pushUndo({ label: `Auto-filled ${filled} shift${filled === 1 ? "" : "s"}`, restoredShifts: restored });
      toast.success(filled ? `Auto-filled ${filled} shift${filled === 1 ? "" : "s"}.` : "No matching workers were free for those open shifts.");
      await loadAttention();
    });
  };

  const handleRequestAllConfirmations = () => {
    const pending = attentionItems.filter((item) => item.category === "unconfirmed_urgent");
    if (!pending.length) return;
    void runBulk(async () => {
      for (const item of pending) {
        const response = await screenFetch("/api/admin/scheduling/week", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.shift.id, action: "request_confirmation", reason: null }),
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error || "Failed to request confirmations.");
        }
      }
      toast.success(`Confirmation requests sent · ${pending.length}`);
      await loadAttention();
      await loadSchedule();
    });
  };

  const handleBulkPostOpen = () => {
    const filled = selectedShifts.filter((shift) => shift.workerId?.trim());
    if (!filled.length) {
      toast.error("No assigned shifts in the selection to post as open.");
      return;
    }
    setConfirmModal({
      title: "Post assigned shifts as open?",
      description: `Post ${filled.length} assigned shift${filled.length === 1 ? "" : "s"} as open?`,
      confirmLabel: "Yes",
      cancelLabel: "No",
      busyLabel: "Updating…",
      tone: "warning",
      onConfirm: () =>
        runBulk(async () => {
          const restored = filled.map((shift) => snapshotShiftForUndo(shift));
          for (const shift of filled) await patchShift(shift, null);
          clearSelection();
          pushUndo({ label: `Posted ${filled.length} shift${filled.length === 1 ? "" : "s"} as open`, restoredShifts: restored });
          toast.success(`Posted ${filled.length} shift${filled.length === 1 ? "" : "s"} as open.`);
        }),
    });
  };

  const setGapsOnly = (on: boolean) => {
    const params = new URLSearchParams(searchParams.toString());
    if (on) params.set("open", "1");
    else params.delete("open");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const clearAllFilters = () => {
    setScheduleFilters(cloneScheduleFilters(EMPTY_SCHEDULE_FILTERS));
    setActiveViewName("All coverage");
    if (openOnly) setGapsOnly(false);
  };

  const applySavedView = (view: SavedScheduleView) => {
    const next = cloneScheduleFilters(view.filters);
    next.departments = resolveSavedDepartmentIds(next.departments, departments);
    setScheduleFilters(next);
    setActiveViewName(view.name);
    setGapsOnly(view.gaps);
    if (view.range === "day") applyCalendarView("day", new Date());
    else if (view.range === "week" && calendarRangeView !== "week") applyCalendarView("week", rangeStart);
  };

  const saveCurrentView = (name: string) => {
    const draftView: SavedScheduleView = {
      id: `custom-${Date.now()}`,
      name,
      filters: cloneScheduleFilters(scheduleFilters),
      gaps: openOnly,
      range: calendarRangeView === "day" ? "day" : "week",
    };
    const optimistic = [...customSavedViews.filter((item) => item.name !== name), draftView];
    setCustomSavedViews(optimistic);
    if (!savedViewsPersisted) {
      writeCustomSavedScheduleViews(optimistic);
    }
    setActiveViewName(name);
    void screenFetch("/api/admin/scheduling/saved-views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        filters: draftView.filters,
        gaps: draftView.gaps,
        range: draftView.range,
      }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const payload = (await res.json().catch(() => ({}))) as {
          view?: SavedScheduleView | null;
          persisted?: boolean;
        };
        if (payload.persisted && payload.view) {
          setSavedViewsPersisted(true);
          setCustomSavedViews((cur) => [...cur.filter((item) => item.name !== name && item.id !== payload.view!.id), payload.view!]);
        }
      })
      .catch(() => undefined);
  };

  const deleteSavedView = (view: SavedScheduleView) => {
    const next = customSavedViews.filter((item) => item.id !== view.id && item.name !== view.name);
    setCustomSavedViews(next);
    if (!savedViewsPersisted) {
      writeCustomSavedScheduleViews(next);
    }
    if (activeViewName === view.name) setActiveViewName("All coverage");
    if (savedViewsPersisted || !view.id.startsWith("custom-")) {
      void screenFetch(`/api/admin/scheduling/saved-views?id=${encodeURIComponent(view.id)}`, {
        method: "DELETE",
      }).catch(() => undefined);
    }
  };

  const toggleOpenOnly = () => {
    const params = new URLSearchParams(searchParams.toString());
    if (openOnly) params.delete("open");
    else params.set("open", "1");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const handleExport = () => {
    if (filteredShifts.length === 0) {
      toast.error("No shifts to export for this date range.");
      return;
    }
    const header = [
      "Employee",
      "Job Role",
      "Date",
      "Start",
      "End",
      "Title",
      "Department",
      siteTerms.one,
      "Rate",
      "Notes",
    ];
    const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
    const rows = filteredShifts.map((shift) => {
      const employee = employeeById.get(shift.workerId);
      return [
        employee?.name ?? "",
        employee?.jobRole ?? "",
        shift.workDate.slice(0, 10),
        shift.startTime,
        shift.endTime,
        shift.title,
        shift.department ?? "",
        shift.facility,
        shift.ratePerHour == null ? "" : String(shift.ratePerHour),
        shift.notes ?? "",
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(",");
    });
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `schedules-${startDateStr}-to-${endDateStr}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success("Schedule exported.");
  };

  const updateDisplayPrefs = (next: ScheduleDisplayPrefs) => {
    setDisplayPrefs(next);
    writeScheduleDisplayPrefs(next);
  };

  const openAutoFillReview = () => {
    if (workersLoading) {
      toast.error("Worker list is still loading. Try auto-fill again in a moment.");
      return;
    }
    const open = coverageShifts.filter(
      (shift) => !shift.workerId?.trim() && effectiveShiftStatus(shift) !== "callout",
    );
    const assigned = coverageShifts.slice();
    const proposals: AutoFillProposal[] = [];
    for (const shift of open) {
      const workerId = pickAutoFillWorker(shift, filteredEmployees, assigned, availability, {
        isSmb,
        facilityClientId: shift.facilityId ? facilityClientId.get(shift.facilityId) ?? null : null,
        requiredCredentials: positionRequiredCredentials,
        requireApprovedCredentials: schedulingRules.requireApprovedCredentials,
        availabilityFeedsAutoFill: schedulingRules.availabilityFeedsAutoFill,
        maxHoursPerWeekDefault: schedulingRules.maxHoursPerWeekDefault,
      });
      const workerName = filteredEmployees.find((employee) => employee.id === workerId)?.name ?? "Worker";
      proposals.push({ shift, workerId, workerName });
      if (workerId) {
        assigned.push({ ...shift, workerId });
        const index = assigned.findIndex((item) => item.id === shift.id);
        if (index >= 0) assigned[index] = { ...shift, workerId };
      }
    }
    setAutoFillProposals(proposals);
    setMorePanel("autofill");
  };

  const handleCopyPreviousWeek = () => {
    void runBulk(async () => {
      const response = await screenFetch("/api/admin/scheduling/copy-previous-week", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          start: startDateStr,
          end: endDateStr,
          ...(scheduleFilters.locations.length > 0 ? { facilityIds: scheduleFilters.locations } : {}),
          ...(scheduleFilters.positions.length > 0 ? { positions: scheduleFilters.positions } : {}),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        copiedCount?: number;
        beforeShifts?: ReturnType<typeof snapshotShiftForUndo>[];
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error || "Failed to copy previous week.");
      const copied = payload.copiedCount ?? 0;
      if (copied > 0 && Array.isArray(payload.beforeShifts) && payload.beforeShifts.length > 0) {
        pushUndo({
          label: `Copied ${copied} assignment${copied === 1 ? "" : "s"} from last week`,
          restoredShifts: payload.beforeShifts,
        });
      }
      toast.success(
        copied
          ? `Copied ${copied} assignment${copied === 1 ? "" : "s"} from last week`
          : "Nothing to copy · no matching open shifts",
      );
    });
  };

  const openAppPreview = useCallback(
    (targetShift?: EmployeeScheduleShift) => {
      const candidateShift =
        targetShift ??
        coverageShifts.find(
          (shift) =>
            !shift.workerId &&
            shift.openShift &&
            shift.openShift.state !== "draft" &&
            shift.openShift.state !== "expired",
        ) ??
        null;

      let chosenWorkerId = employees[0]?.id ?? "";
      if (candidateShift && employees.length > 0) {
        const clientId = candidateShift.facilityId
          ? facilities.find((facility) => facility.id === candidateShift.facilityId)?.clientId ?? null
          : null;
        const ranked = rankWorkersForShift({
          shift: candidateShift,
          employees,
          shifts,
          offRecords,
          availability,
          isSmb,
          facilityClientId: clientId,
          requiredCredentials: positionRequiredCredentials,
          requireApprovedCredentials: schedulingRules.requireApprovedCredentials,
          availabilityFeedsAutoFill: schedulingRules.availabilityFeedsAutoFill,
        });
        const bestEligible = ranked.find((item) => !item.blocked && item.roleMatches);
        if (bestEligible) {
          chosenWorkerId = bestEligible.employee.id;
        } else if (candidateShift.workerId) {
          chosenWorkerId = candidateShift.workerId;
        }
      }

      setPreviewHighlightShiftId(candidateShift?.id ?? null);
      setPreviewWorkerId(chosenWorkerId);
      setMorePanel("preview");
    },
    [
      availability,
      coverageShifts,
      employees,
      facilities,
      isSmb,
      offRecords,
      positionRequiredCredentials,
      shifts,
    ],
  );

  const handleMoreAction = (action: ScheduleMoreAction) => {
    setAddMenuOpen(false);
    setAttentionOpen(false);
    if (action === "open-shifts") {
      setMorePanel("open");
      return;
    }
    if (action === "autofill") {
      openAutoFillReview();
      return;
    }
    if (action === "select") {
      if (scheduleView === "list" || urlLayout !== "coverage" || calendarRangeView === "month" || calendarRangeView === "day") {
        handleScheduleViewChange("calendar", "coverage");
        if (calendarRangeView === "month" || calendarRangeView === "day") applyCalendarView("week", rangeStart);
      }
      setSelectMode((current) => {
        if (current) setSelectedKeys(new Set());
        return !current;
      });
      return;
    }
    if (action === "create-open") {
      openAddShift({ workerId: "" });
      return;
    }
    if (action === "create-shift") {
      openAddShift();
      return;
    }
    if (action === "app-preview") {
      openAppPreview();
      return;
    }
    if (action === "save-template") {
      setMorePanel("save-template");
      return;
    }
    if (action === "apply-template") {
      setMorePanel("apply-template");
      return;
    }
    if (action === "copy-previous") {
      handleCopyPreviousWeek();
      return;
    }
    if (action === "clear-schedule") {
      setClearKeepConfirmed(true);
      setMorePanel("clear");
      return;
    }
    if (action === "demand-import") {
      setMorePanel("demand");
      return;
    }
    if (action === "add-time-off") {
      setAddTimeOffWorkerId(employees[0]?.id ?? "");
      setMorePanel("add-time-off");
      return;
    }
    if (action === "edit-availability") {
      setMorePanel("availability");
      return;
    }
    if (action === "eligibility-config") {
      setMorePanel("eligibility");
      return;
    }
    if (action === "toggle-costs") {
      updateDisplayPrefs({ ...displayPrefs, showCosts: !displayPrefs.showCosts });
      return;
    }
    if (action === "display-options") {
      setMorePanel("display");
      return;
    }
    if (action === "group-department") {
      setGroupByDepartment((current) => !current);
      return;
    }
    if (action === "status-key") {
      if (scheduleView === "list") handleScheduleViewChange("calendar", urlLayout);
      setStatusKeyOpen(true);
      return;
    }
    if (action === "shortcuts") {
      setMorePanel("shortcuts");
      return;
    }
    if (action === "print-export") {
      setMorePanel("print");
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (confirmModal && !confirmBusy) {
          setConfirmModal(null);
          return;
        }
        if (morePanel || statusKeyOpen) {
          setMorePanel(null);
          setStatusKeyOpen(false);
          return;
        }
        if (selectMode && !quickAdd && !addShiftOpen && !selectedShift && !cellDrawer && !attentionOpen && !searchOpen && !dayNotesDate) {
          clearSelection();
          return;
        }
      }

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select" || Boolean(target?.isContentEditable);
      if (typing) return;

      const anyDialogOpen = Boolean(
        quickAdd || addShiftOpen || selectedShift || cellDrawer || attentionOpen || searchOpen || dayNotesDate || confirmModal || morePanel,
      );

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !event.shiftKey) {
        if (!anyDialogOpen && undoEntry) {
          event.preventDefault();
          void handleUndo();
        }
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (!anyDialogOpen) {
          event.preventDefault();
          setAddMenuOpen(false);
          setSearchOpen(true);
        }
        return;
      }

      if (anyDialogOpen) {
        if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key === "?" && !morePanel) {
          event.preventDefault();
          setMorePanel("shortcuts");
        }
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key;
      if (key === "/") {
        event.preventDefault();
        setAddMenuOpen(false);
        setSearchOpen(true);
        return;
      }
      if (key === "n" || key === "N") {
        event.preventDefault();
        setAddMenuOpen(false);
        openQuickAdd();
        return;
      }
      if (key === "t" || key === "T") {
        event.preventDefault();
        applyCalendarView(calendarRangeView === "custom" ? "week" : calendarRangeView, new Date());
        return;
      }
      if (key === "ArrowLeft") {
        event.preventDefault();
        handlePrevRange();
        return;
      }
      if (key === "ArrowRight") {
        event.preventDefault();
        handleNextRange();
        return;
      }
      if (key === "d" || key === "D") {
        event.preventDefault();
        if (scheduleView === "list") handleScheduleViewChange("calendar", urlLayout);
        applyCalendarView("day");
        return;
      }
      if (key === "w" || key === "W") {
        event.preventDefault();
        if (scheduleView === "list") handleScheduleViewChange("calendar", urlLayout);
        applyCalendarView("week");
        return;
      }
      if (key === "m" || key === "M") {
        event.preventDefault();
        if (scheduleView === "list") handleScheduleViewChange("calendar", urlLayout);
        applyCalendarView("month");
        return;
      }
      if (key === "i" || key === "I") {
        event.preventDefault();
        setAttentionOpen(true);
        return;
      }
      if (key === "g" || key === "G") {
        event.preventDefault();
        toggleOpenOnly();
        return;
      }
      if (key === "s" || key === "S") {
        event.preventDefault();
        handleMoreAction("select");
        return;
      }
      if (key === "c" || key === "C") {
        event.preventDefault();
        if (selectedKeys.size > 0) handleBulkCopy();
        else toast("Select cells first (S), then press C");
        return;
      }
      if (key === "v" || key === "V") {
        event.preventDefault();
        if (clipboard) handleBulkPaste();
        else toast("Nothing copied yet");
        return;
      }
      if (key === "p" || key === "P") {
        event.preventDefault();
        if (unpublishedChangeCount > 0) setMorePanel("publish");
        else toast("Nothing to publish");
        return;
      }
      if (key === "?") {
        event.preventDefault();
        setMorePanel("shortcuts");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  const findLoadedOverlap = (
    workerId: string,
    workDate: string,
    startTime: string,
    endTime: string,
    excludeShiftId?: string | null
  ) => {
    if (!workerId) return undefined;
    const excludeId = excludeShiftId?.trim() || "";
    return shifts.find((shift) => {
      if (shift.workerId !== workerId) return false;
      if (excludeId && shift.id === excludeId) return false;
      return shiftsOverlap(
        { workDate, startTime, endTime },
        {
          workDate: shift.workDate.slice(0, 10),
          startTime: shift.startTime,
          endTime: shift.endTime,
        }
      );
    });
  };

  const submitCreateShifts = async (params: {
    targetDates: string[];
    slots: number;
    baseInput: {
      title: string;
      facilityId: string | null;
      departmentId: string | null;
      workerId: string;
      workDate: string;
      startTime: string;
      endTime: string;
      ratePerHour: number | null;
      notes: string | null;
    };
    todayIso: string;
    pastConfirmed: boolean;
    overnightConfirmed: boolean;
    tasks: string[];
    color: string | null;
  }) => {
    const { targetDates, slots, baseInput, todayIso, pastConfirmed, overnightConfirmed, tasks, color } = params;
    const hasPastDate = targetDates.some((date) => date < todayIso);
    if (hasPastDate && !pastConfirmed) {
      setConfirmModal({
        title: "Shift date is in the past",
        description: "This shift date is in the past. Create it anyway?",
        confirmLabel: "Yes",
        cancelLabel: "No",
        busyLabel: "Creating…",
        tone: "warning",
        onConfirm: () =>
          submitCreateShifts({
            targetDates,
            slots,
            baseInput,
            todayIso,
            pastConfirmed: true,
            overnightConfirmed,
            tasks,
            color,
          }),
      });
      return;
    }
    if (baseInput.endTime < baseInput.startTime && !overnightConfirmed) {
      setConfirmModal({
        title: "Overnight shift",
        description: "This overnight shift ends on the following day. Create it anyway?",
        confirmLabel: "Yes",
        cancelLabel: "No",
        busyLabel: "Creating…",
        tone: "warning",
        onConfirm: () =>
          submitCreateShifts({
            targetDates,
            slots,
            baseInput,
            todayIso,
            pastConfirmed: true,
            overnightConfirmed: true,
            tasks,
            color,
          }),
      });
      return;
    }

    setSavingShift(true);
    try {
      const createdIds: string[] = [];
      const repeating = newShiftRepeatDays.length > 0 || Boolean(newShiftRepeatRule) || targetDates.length > 1;
      const seriesId = repeating ? crypto.randomUUID() : null;
      const groupIdByDate = new Map<string, string>();
      for (const date of targetDates) {
        const groupId = slots > 1 ? crypto.randomUUID() : null;
        if (groupId) groupIdByDate.set(date, groupId);
        for (let slotIndex = 0; slotIndex < slots; slotIndex += 1) {
          const workerForSlot = slotIndex === 0 ? baseInput.workerId : "";
          const payload = {
            ...baseInput,
            workDate: date,
            workerId: workerForSlot,
            unpaidBreakMinutes: newShiftUnpaidBreak,
            repeatRule: newShiftRepeatRule || (newShiftRepeatDays.length > 0 ? "Weekly" : null),
            repeatDays: newShiftRepeatDays,
            repeatWeeks: repeating ? newShiftRepeatWeeks : null,
            seriesId,
            groupId: groupIdByDate.get(date) ?? null,
            tags: newShiftTags,
            tasks,
            color,
            confirmPastDate: date < todayIso,
          };
          const createdJson = await sendWeekMutationWithOverrides(
            "POST",
            payload,
            Boolean(workerForSlot),
            "Failed to create shift.",
          );
          if (createdJson.shift?.id) createdIds.push(createdJson.shift.id);
        }
      }

      const createdCount = createdIds.length || targetDates.length * slots;
      pushUndo({
        label: createdCount === 1 ? `Created ${baseInput.title}` : `Created ${createdCount} ${baseInput.title} shifts`,
        createdShiftIds: createdIds,
      });
      toast.success(
        createdCount === 1
          ? "Shift created successfully!"
          : `${createdCount} shifts created successfully!`
      );
      setAddShiftOpen(false);
      setNewShiftTitle("");
      setNewShiftCustomPosition(false);
      setNewShiftNotes("");
      setNewShiftUnpaidBreak(0);
      setNewShiftRepeatRule("");
      setNewShiftRepeatDays([]);
      setNewShiftRepeatWeeks(4);
      setNewShiftTags([]);
      setNewShiftTasks([]);
      setNewShiftTaskDraft("");
      setNewShiftColor("");
      setNewShiftMoreOpen(false);
      setNewShiftDates([]);
      setNewShiftSlots(1);
      setCreateShiftError(null);
      setCreateShiftFieldErrors({});
      await loadSchedule();
    } catch (err) {
      setCreateShiftError(err instanceof Error ? err.message : "Error creating shift.");
    } finally {
      setSavingShift(false);
    }
  };

  const handleCreateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetDates = newShiftTargetDates.filter(Boolean);
    const slots = Math.max(1, Math.min(20, newShiftSlots));
    const baseInput = {
      title: newShiftTitle.trim(),
      facilityId: newShiftFacilityId || null,
      departmentId: newShiftDepartmentId || null,
      workerId: newShiftWorkerId,
      workDate: targetDates[0],
      startTime: newShiftStartTime,
      endTime: newShiftEndTime,
      ratePerHour: null,
      notes: newShiftNotes.trim() || null,
    };
    const fieldErrors: { date?: string; time?: string; title?: string; notes?: string } = {};
    const trimmedTitle = baseInput.title;
    if (!trimmedTitle) {
      fieldErrors.title = "Shift title is required.";
    } else if (trimmedTitle.length > 120) {
      fieldErrors.title = "Shift title must be 120 characters or fewer.";
    } else if (/<\/?[a-z][^>]*>/i.test(trimmedTitle)) {
      fieldErrors.title = "Shift title must be plain text without HTML tags.";
    }

    const firstDate = baseInput.workDate?.trim() ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDate)) {
      fieldErrors.date = "A valid shift date is required.";
    }

    const startTrim = baseInput.startTime?.trim() ?? "";
    const endTrim = baseInput.endTime?.trim() ?? "";
    const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;
    if (!timeRegex.test(startTrim) || !timeRegex.test(endTrim)) {
      fieldErrors.time = "Start and end times are required.";
    } else if (startTrim.slice(0, 5) === endTrim.slice(0, 5)) {
      fieldErrors.time = "Start and end times must be different.";
    }

    if (baseInput.notes) {
      if (baseInput.notes.length > 2000) {
        fieldErrors.notes = "Notes must be 2000 characters or fewer.";
      } else if (/<\/?[a-z][^>]*>/i.test(baseInput.notes)) {
        fieldErrors.notes = "Notes must be plain text without HTML tags.";
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      setCreateShiftFieldErrors(fieldErrors);
      setCreateShiftError(null);
      if (fieldErrors.notes && !newShiftMoreOpen) setNewShiftMoreOpen(true);
      return;
    }

    const validation = parseEmployeeScheduleShiftInput(baseInput);
    if (!validation.ok) {
      setCreateShiftError(validation.error);
      return;
    }
    setCreateShiftFieldErrors({});
    let tasksForCreate = newShiftTasks;
    if (newShiftTaskDraft.trim()) {
      const committed = commitShiftTaskDraft(newShiftTasks, newShiftTaskDraft);
      if (committed === newShiftTasks) {
        setCreateShiftError(
          newShiftTasks.length >= SHIFT_TASK_LIMIT
            ? `A shift can include up to ${SHIFT_TASK_LIMIT} tasks.`
            : "Add a unique plain-text task, or clear the task field.",
        );
        return;
      }
      tasksForCreate = committed;
      setNewShiftTasks(committed);
      setNewShiftTaskDraft("");
    }
    setCreateShiftError(null);

    for (const date of targetDates) {
      const localConflict = findLoadedOverlap(
        newShiftWorkerId,
        date,
        newShiftStartTime,
        newShiftEndTime
      );
      if (localConflict) {
        toast.error(
          formatEmployeeShiftOverlapMessage({
            title: localConflict.title,
            workDate: localConflict.workDate.slice(0, 10),
            startTime: localConflict.startTime,
            endTime: localConflict.endTime,
          })
        );
        return;
      }
    }

    await submitCreateShifts({
      targetDates,
      slots,
      baseInput,
      todayIso: easternDateString(new Date()),
      pastConfirmed: false,
      overnightConfirmed: false,
      tasks: tasksForCreate,
      color: newShiftColor || null,
    });
  };

  const submitQuickAdd = async (mode: "post" | "assign", value: QuickAddSubmit) => {
    setQuickAddBusy(true);
    setQuickAddError(null);
    try {
      const res = await screenFetch("/api/admin/scheduling/week", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quickAdd: true,
          workDates: value.dates,
          slots: value.slots,
          title: value.title,
          facilityId: value.facilityId,
          departmentId: value.departmentId,
          startTime: value.startTime,
          endTime: value.endTime,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string; shifts?: EmployeeScheduleShift[] };
      if (!res.ok) throw new Error(payload.error || "Failed to create shift.");
      const created = payload.shifts ?? [];
      const createdIds = created.map((s) => s.id).filter(Boolean);
      setQuickAdd(null);
      const firstDate = value.dates[0];
      if (firstDate && (firstDate < startDateStr || firstDate > endDateStr)) {
        const [year, month, day] = firstDate.split("-").map(Number);
        applyCalendarView(calendarRangeView === "day" ? "day" : "week", easternWallClockToDate(year, month, day));
      }
      await loadSchedule();
      pushUndo({
        label: `Added ${created.length || value.dates.length * value.slots} open ${value.title} shift${(created.length || value.slots) === 1 ? "" : "s"}`,
        createdShiftIds: createdIds,
      });
      if (mode === "assign" && created[0]) {
        openSingleShiftDrawer(created[0]);
        toast.success(
          created.length === 1
            ? "Open shift added. Assign someone from the shift panel."
            : `${created.length} open shifts added. Assign someone from the shift panel.`
        );
      } else {
        setMorePanel("open");
        const dayCount = value.dates.length;
        toast.success(
          dayCount > 1
            ? `Posted ${created.length || value.dates.length * value.slots} open ${value.title} shifts across ${dayCount} days`
            : `Posted ${created.length || value.slots} open ${value.title} shift${(created.length || value.slots) === 1 ? "" : "s"}`
        );
      }
    } catch (err) {
      setQuickAddError(err instanceof Error ? err.message : "Error creating shift.");
    } finally {
      setQuickAddBusy(false);
    }
  };

  const openShiftModal = (shift: EmployeeScheduleShift, mode: "view" | "edit" = "view") => {
    setSelectedShift(shift);
    setShiftModalMode(mode);
    setEditShiftTitle(shift.title);
    setEditShiftCustomPosition(false);
    setEditShiftFacilityId(shift.facilityId ?? "");
    setEditShiftDepartmentId(shift.departmentId ?? "");
    // BUG-520: keep open/unassigned shifts as "" so Employee stays optional on Save.
    setEditShiftWorkerId(shift.workerId?.trim() || "");
    setEditShiftDate(shift.workDate.slice(0, 10));
    setEditShiftStartTime(toTimeInputValue(shift.startTime));
    setEditShiftEndTime(toTimeInputValue(shift.endTime));
    setEditShiftUnpaidBreak(shift.unpaidBreakMinutes ?? 0);
    setEditShiftRepeatRule(shift.repeatRule ?? "");
    setEditShiftRepeatDays(Array.isArray(shift.repeatDays) ? shift.repeatDays : []);
    setEditShiftRepeatWeeks(shift.repeatWeeks ?? 4);
    setEditShiftTags(Array.isArray(shift.tags) ? shift.tags : []);
    setEditShiftTasks(Array.isArray(shift.tasks) ? shift.tasks : []);
    setEditShiftTaskDraft("");
    setEditShiftColor(normalizeShiftColor(shift.color) ?? "");
    setEditShiftNotes(shift.notes ?? "");
  };

  const closeShiftModal = () => {
    setSelectedShift(null);
    setShiftModalMode("view");
    setSavingEditShift(false);
  };

  const handleDeleteShift = () => {
    if (!selectedShift || deletingShift) return;
    const shiftToDelete = selectedShift;
    setConfirmModal({
      title: "Delete shift?",
      description: `Delete shift "${shiftToDelete.title}"? This action cannot be undone.`,
      confirmLabel: "Yes, delete",
      cancelLabel: "No",
      busyLabel: "Deleting…",
      tone: "danger",
      onConfirm: async () => {
        const beforeSnapshot = snapshotShiftForUndo(shiftToDelete);
        setDeletingShift(true);
        try {
          const response = await screenFetch("/api/admin/scheduling/week", {
            method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: shiftToDelete.id }),
          });
          const payload = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(payload.error || "Failed to delete shift.");
          const { id: _omittedId, ...recreatePayload } = beforeSnapshot;
          void _omittedId;
          pushUndo({ label: `Deleted ${shiftToDelete.title}`, recreatedShifts: [recreatePayload] });
          closeShiftModal();
          await loadSchedule();
          toast.success("Shift deleted.");
        } catch (error) { toast.error(error instanceof Error ? error.message : "Failed to delete shift."); }
        finally { setDeletingShift(false); }
      },
    });
  };

  const selectedShiftEmployee = useMemo(() => {
    if (!selectedShift) return null;
    return employees.find((employee) => employee.id === selectedShift.workerId) ?? null;
  }, [employees, selectedShift]);

  const handleUpdateShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShift) return;

    // BUG-520: open/unassigned shifts may omit employee; never require workerId here.
    const input = {
      title: editShiftTitle.trim(),
      facilityId: editShiftFacilityId || null,
      departmentId: editShiftDepartmentId || null,
      workerId: editShiftWorkerId || null,
      workDate: editShiftDate,
      startTime: editShiftStartTime,
      endTime: editShiftEndTime,
      ratePerHour: selectedShift.ratePerHour ?? null,
      notes: editShiftNotes.trim() || null,
    };
    const validation = parseEmployeeScheduleShiftInput(input);
    if (!validation.ok) {
      toast.error(validation.error);
      return;
    }
    let nextTasks = editShiftTasks;
    if (editShiftTaskDraft.trim()) {
      const committed = commitShiftTaskDraft(editShiftTasks, editShiftTaskDraft);
      if (committed === editShiftTasks) {
        toast.error(
          editShiftTasks.length >= SHIFT_TASK_LIMIT
            ? `A shift can include up to ${SHIFT_TASK_LIMIT} tasks.`
            : "Add a unique plain-text task, or clear the task field.",
        );
        return;
      }
      nextTasks = committed;
      setEditShiftTasks(committed);
      setEditShiftTaskDraft("");
    }

    const localConflict = validation.value.workerId
      ? findLoadedOverlap(
          validation.value.workerId,
          editShiftDate,
          editShiftStartTime,
          editShiftEndTime,
          selectedShift.id
        )
      : undefined;
    if (localConflict) {
      toast.error(
        formatEmployeeShiftOverlapMessage({
          title: localConflict.title,
          workDate: localConflict.workDate.slice(0, 10),
          startTime: localConflict.startTime,
          endTime: localConflict.endTime,
        })
      );
      return;
    }

    const beforeSnapshot = snapshotShiftForUndo(selectedShift);
    setSavingEditShift(true);
    try {
      const payload = await sendWeekMutationWithOverrides(
        "PATCH",
        {
          id: selectedShift.id,
          ...input,
          billRatePerHour: selectedShift.billRatePerHour ?? null,
          unpaidBreakMinutes: editShiftUnpaidBreak,
          repeatRule: editShiftRepeatRule || (editShiftRepeatDays.length > 0 ? "Weekly" : null),
          repeatDays: editShiftRepeatDays,
          repeatWeeks:
            editShiftRepeatDays.length > 0 || editShiftRepeatRule ? editShiftRepeatWeeks : null,
          seriesId: selectedShift.seriesId ?? null,
          groupId: selectedShift.groupId ?? null,
          tags: editShiftTags,
          tasks: nextTasks,
          color: editShiftColor || null,
        },
        Boolean(input.workerId),
        "Failed to update shift.",
      );
      pushUndo({ label: `Updated ${input.title}`, restoredShifts: [beforeSnapshot] });
      toast.success("Shift updated successfully!");
      if (payload.shift) {
        openShiftModal(payload.shift, "view");
      } else {
        setShiftModalMode("view");
      }
      await loadSchedule();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error updating shift.");
    } finally {
      setSavingEditShift(false);
    }
  };

  const clientOptions = useMemo(
    () => clients.map((client) => ({ value: client.id, label: client.name })),
    [clients],
  );
  const locationOptions = useMemo(
    () => facilities.map((facility) => ({ value: facility.id, label: facility.name })),
    [facilities],
  );
  const departmentOptions = useMemo(
    () => collectDepartmentOptions(departments, shifts),
    [departments, shifts],
  );
  const positionOptions = useMemo(() => {
    const base = collectPositionOptions(employees, shifts);
    const seen = new Set(base.map((item) => item.label.toLowerCase()));
    const extra: typeof base = [];
    for (const fd of facilityDepartments) {
      for (const pos of fd.positions) {
        const clean = pos.trim();
        if (!clean || seen.has(clean.toLowerCase())) continue;
        seen.add(clean.toLowerCase());
        extra.push({ value: clean, label: clean });
      }
    }
    return [...base, ...extra].sort((a, b) => a.label.localeCompare(b.label));
  }, [employees, shifts, facilityDepartments]);

  const positionsForModalFacility = useCallback(
    (facilityId: string, currentValue?: string) =>
      collectFacilityPositionOptions({
        facilityId,
        coverageGroups,
        facilityDepartments,
        shifts,
        positionRequiredCredentials,
        tenantPositions: positionOptions,
        currentValue,
      }),
    [coverageGroups, facilityDepartments, shifts, positionRequiredCredentials, positionOptions],
  );
  const newShiftPositionChoices = useMemo(
    () => positionsForModalFacility(newShiftFacilityId, newShiftCustomPosition ? undefined : newShiftTitle),
    [positionsForModalFacility, newShiftFacilityId, newShiftCustomPosition, newShiftTitle],
  );
  const editShiftPositionChoices = useMemo(
    () => positionsForModalFacility(editShiftFacilityId, editShiftCustomPosition ? undefined : editShiftTitle),
    [positionsForModalFacility, editShiftFacilityId, editShiftCustomPosition, editShiftTitle],
  );
  const applyModalFacilityChange = (
    nextFacilityId: string,
    state: {
      title: string;
      customMode: boolean;
      setFacility: (value: string) => void;
      setTitle: (value: string) => void;
      setCustomMode: (value: boolean) => void;
    },
  ) => {
    state.setFacility(nextFacilityId);
    const nextPositions = positionsForModalFacility(nextFacilityId);
    if (
      !state.customMode &&
      state.title &&
      !nextPositions.some((pos) => pos.toLowerCase() === state.title.trim().toLowerCase())
    ) {
      state.setTitle("");
    }
  };
  const applyModalPositionChange = (
    nextTitle: string,
    state: {
      facilityId: string;
      departmentId: string;
      setTitle: (value: string) => void;
      setDepartment: (value: string) => void;
      clearError?: () => void;
    },
  ) => {
    state.setTitle(nextTitle);
    state.clearError?.();
    if (!state.departmentId && state.facilityId && nextTitle.trim()) {
      const mappedDept = departmentForFacilityPosition({
        coverageGroups,
        facilityDepartments,
        facilityId: state.facilityId,
        position: nextTitle,
      });
      if (mappedDept) state.setDepartment(mappedDept);
    }
  };
  const tagOptions = useMemo(() => collectTagOptions(shifts), [shifts]);
  const savedViews = useMemo(
    () => [...defaultSavedScheduleViews(isSmb), ...customSavedViews],
    [customSavedViews, isSmb],
  );
  const filtersAreActive = hasActiveScheduleFilters(scheduleFilters, openOnly);

  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-[#F8FAFC] px-2 py-2 md:px-3"
      data-schedule-viewport="true"
    >
      <p role="status" className="sr-only">{filteredShifts.length} shifts in this range · {filteredEmployees.length} employees · {scheduledHours.toLocaleString("en-US", { maximumFractionDigits: 2 })} scheduled hours (elapsed Eastern time, including daylight saving changes)</p>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px] border border-[#E2E8F0] bg-white shadow-sm">
        {/* Toolbar — reference: Schedule · location · ‹ Today › · range · Day/Week/2 Weeks/Month · layout · Filters · attention · Add */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#E2E8F0] px-3 py-3 sm:px-4">
          <div className="mr-1 min-w-0">
            <h1 className="text-xl font-semibold leading-6 tracking-tight text-[#0F172A]">Schedule</h1>
            <div className="mt-0.5 flex items-center gap-1 text-xs text-[#64748B]">
              <ScheduleLocationSwitcher
                locations={locationOptions}
                selected={scheduleFilters.locations}
                isScoped={Boolean(locationScope?.isScoped)}
                onChange={(locations) => {
                  setScheduleFilters((current) => ({ ...current, locations }));
                  setActiveViewName("All coverage");
                }}
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handlePrevRange}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#E2E8F0] bg-white text-[#334155] transition hover:bg-[#F8FAFC]"
              aria-label="Previous date range"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => applyCalendarView(calendarRangeView === "custom" ? "week" : calendarRangeView, new Date())}
              className="h-9 cursor-pointer rounded-[8px] border border-[#E2E8F0] bg-white px-3 text-sm font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handleNextRange}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#E2E8F0] bg-white text-[#334155] transition hover:bg-[#F8FAFC]"
              aria-label="Next date range"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="relative">
            <button
              ref={rangeTriggerRef}
              type="button"
              onClick={() => {
                setDraftStart(startDateStr);
                setDraftEnd(endDateStr);
                setRangeMenuOpen((open) => !open);
              }}
              aria-label="Select date range"
              aria-haspopup="dialog"
              aria-expanded={rangeMenuOpen}
              aria-controls={rangeListId}
              className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-[8px] px-1.5 text-sm font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC]"
            >
              <span className="whitespace-nowrap">{rangeLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden />
            </button>

                {rangeMenuOpen && typeof document !== "undefined"
                  ? createPortal(
                      <div
                        ref={rangeMenuRef}
                        id={rangeListId}
                        role="dialog"
                        aria-label="Date range options"
                        style={rangeMenuStyle}
                        className="rounded-[8px] border border-[#CBD5E1] bg-white p-2 shadow-lg"
                      >
                        <div className="space-y-0.5">
                          {(
                            [
                              { id: "this_week", label: "This week (7 days)" },
                              { id: "next_7", label: "Next 7 days" },
                              { id: "next_14", label: "Next 14 days" },
                              { id: "next_30", label: "Next 30 days" },
                            ] as const
                          ).map((preset) => {
                            const active = rangePreset === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => applyPreset(preset.id)}
                                style={
                                  active
                                    ? {
                                        color: rangeBrandPrimary,
                                        borderColor: rangeBrandPrimary,
                                      }
                                    : undefined
                                }
                                className={`flex w-full cursor-pointer rounded-[6px] px-2.5 py-2 text-left text-[11px] transition ${
                                  active
                                    ? "border bg-white font-semibold"
                                    : "border border-transparent text-[#0F172A] hover:bg-[#F8FAFC]"
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="mt-2 border-t border-[#F1F5F9] pt-2">
                          <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                            Custom range
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span className="block px-0.5 text-[10px] text-[#64748B]">Start</span>
                              <input
                                type="date"
                                value={draftStart}
                                onChange={(event) => {
                                  setDraftStart(event.target.value);
                                  setRangePreset("custom");
                                }}
                                className="h-[30px] w-full cursor-pointer rounded-[8px] border border-[#CBD5E1] px-2 text-[10px] text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block px-0.5 text-[10px] text-[#64748B]">End</span>
                              <input
                                type="date"
                                value={draftEnd}
                                onChange={(event) => {
                                  setDraftEnd(event.target.value);
                                  setRangePreset("custom");
                                }}
                                className="h-[30px] w-full cursor-pointer rounded-[8px] border border-[#CBD5E1] px-2 text-[10px] text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                              />
                            </label>
                          </div>
                          <button
                            type="button"
                            onClick={applyCustomRange}
                            style={{ backgroundColor: rangeBrandPrimary }}
                            className="mt-2 inline-flex h-[30px] w-full cursor-pointer items-center justify-center rounded-[8px] text-[10px] font-semibold text-white transition hover:brightness-95"
                          >
                            Apply range
                          </button>
                          <p className="mt-1.5 px-0.5 text-[10px] text-[#94A3B8]">
                            Up to {MAX_RANGE_DAYS} days.
                          </p>
                        </div>
                      </div>,
                      document.body
                    )
                  : null}
          </div>

          <div role="group" aria-label="Calendar range view" className="inline-flex items-center rounded-[10px] bg-[#F1F5F9] p-0.5">
            {RANGE_VIEW_OPTIONS.map((option) => {
              const active = calendarRangeView === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => applyCalendarView(option.id)}
                  className={`h-8 cursor-pointer rounded-[8px] px-2.5 text-[13px] transition ${
                    active ? "bg-white font-semibold text-[#0F172A] shadow-sm" : "font-medium text-[#64748B] hover:text-[#0F172A]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <div role="group" aria-label="Schedule layout" className="inline-flex items-center rounded-[10px] bg-[#F1F5F9] p-0.5">
            {(
              [
                { id: "coverage", label: "Coverage view", icon: LayoutGrid },
                { id: "workers", label: "Workers view", icon: User },
                { id: "list", label: "List view", icon: ListIcon },
              ] as const
            ).map((option) => {
              const active = activeLayout === option.id;
              const Icon = option.icon;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-label={option.label}
                  title={option.label}
                  aria-pressed={active}
                  onClick={() =>
                    option.id === "list"
                      ? handleScheduleViewChange("list")
                      : handleScheduleViewChange("calendar", option.id)
                  }
                  className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] transition ${
                    active ? "bg-white shadow-sm" : "text-[#64748B] hover:text-[#0F172A]"
                  }`}
                  style={active ? { color: "var(--brand-secondary,#012352)" } : undefined}
                >
                  <Icon className="h-4 w-4" aria-hidden />
                </button>
              );
            })}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search schedule"
              title="Search workers, shifts, locations (/)"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[#E2E8F0] bg-white text-[#475569] transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            >
              <Search className="h-4 w-4" aria-hidden />
            </button>

            <ScheduleFiltersControl
              isSmb={isSmb}
              filters={scheduleFilters}
              gaps={openOnly}
              selectMode={selectMode}
              groupByDepartment={groupByDepartment}
              coverageOn={coverageSummaryOn}
              showCoverage={showCoverageSummaryControls && scheduleView !== "list"}
              showSelect={scheduleView !== "list" && calendarRangeView !== "month" && urlLayout === "coverage"}
              showGroupByDepartment={!isSmb && scheduleView !== "list" && calendarRangeView !== "month" && urlLayout === "coverage"}
              clientOptions={clientOptions}
              locationOptions={locationOptions}
              departmentOptions={departmentOptions}
              positionOptions={positionOptions}
              tagOptions={tagOptions}
              savedViews={savedViews}
              activeViewName={activeViewName}
              onFiltersChange={(next) => {
                setScheduleFilters(next);
                setActiveViewName("All coverage");
              }}
              onToggleGaps={toggleOpenOnly}
              onToggleSelect={() => {
                setSelectMode((current) => {
                  if (current) setSelectedKeys(new Set());
                  return !current;
                });
              }}
              onToggleGroupByDepartment={() => setGroupByDepartment((current) => !current)}
              onToggleCoverage={() => setCoverageSummary(!coverageSummaryOn)}
              onApplyView={applySavedView}
              onSaveView={saveCurrentView}
              onDeleteView={deleteSavedView}
              onClearFilters={clearAllFilters}
            />

            <button
              type="button"
              onClick={() => setAttentionOpen(true)}
              aria-label={`Needs attention (${attentionItems.length + credentialReviews.length})`}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 text-sm font-semibold transition ${
                attentionItems.length + credentialReviews.length > 0
                  ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden />
              <span>Attention</span>
              {attentionItems.length + credentialReviews.length > 0 ? (
                <span className="rounded-full bg-[#D97706] px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                  {attentionItems.length + credentialReviews.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={openOnly}
              aria-expanded={morePanel === "open"}
              aria-label="Open shifts only"
              title={
                openOnly
                  ? "Showing only rows with open shifts — click to open the Open shifts panel"
                  : "View open shifts and claims"
              }
              onClick={() => {
                setAttentionOpen(false);
                if (openOnly) toggleOpenOnly();
                setMorePanel((current) => (current === "open" ? null : "open"));
              }}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition ${
                openOnly || morePanel === "open"
                  ? "border-[#B91C1C] bg-[#B91C1C] text-white"
                  : coverageSummary.open > 0
                    ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]"
                    : "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
              }`}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden />
              <b>{coverageSummary.open}</b>
              <span className="font-medium">open {coverageSummary.open === 1 ? "shift" : "shifts"}</span>
            </button>

            <button
              type="button"
              onClick={() => setMorePanel("publish")}
              className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-sm font-semibold transition ${
                unpublishedChangeCount > 0
                  ? "bg-[color:var(--brand-secondary,#012352)] text-white"
                  : "border border-[#E2E8F0] bg-white text-[#475569]"
              }`}
            >
              {unpublishedChangeCount > 0 ? `Publish ${unpublishedChangeCount}` : "Published"}
            </button>

            <button
              type="button"
              onClick={handleExport}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[color:var(--brand-secondary,#012352)] bg-white px-3 text-sm font-semibold text-[color:var(--brand-secondary,#012352)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_6%,white)]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              Export
            </button>

            <div ref={addMenuRef} className="relative inline-flex">
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false);
                  openAddShift();
                }}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-l-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95"
              >
                <Plus className="h-4 w-4" aria-hidden />
                Add
              </button>
              <button
                type="button"
                aria-label="More ways to add"
                aria-haspopup="menu"
                aria-expanded={addMenuOpen}
                onClick={() => setAddMenuOpen((open) => !open)}
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-r-[8px] border-l border-white/25 bg-[color:var(--brand-primary,#BC8B41)] px-2 text-white shadow-sm transition hover:brightness-95"
              >
                <ChevronDown className="h-4 w-4" aria-hidden />
              </button>

              {addMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Add schedule item"
                  className="absolute right-0 top-10 z-40 w-60 rounded-[12px] border border-[#E2E8F0] bg-white py-1.5 shadow-xl"
                >
                  <div className="px-3 pb-1 pt-0.5 text-[10.5px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    Add
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      openAddShift();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                    <span className="flex-1">Shift…</span>
                    <kbd className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#64748B]">
                      N
                    </kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      openAddShift({ workerId: "" });
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Bell className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                    <span>Open shift for pickup…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      openQuickAdd();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                    <span>Quick add for a day…</span>
                  </button>
                  <div className="my-1 border-t border-[#F1F5F9]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setAddTimeOffWorkerId(employees[0]?.id ?? "");
                      setMorePanel("add-time-off");
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Plane className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                    <span>Time off…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setDayNotesDate(easternDateString(new Date()));
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <StickyNote className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                    <span>Day note…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setMorePanel("apply-template");
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <CalendarDays className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                    <span>Shifts from a template…</span>
                  </button>
                </div>
              ) : null}
            </div>

            <ScheduleMoreMenu
              openShiftsCount={openShiftMenuCount}
              isSmb={isSmb}
              groupByDepartment={groupByDepartment}
              showCosts={displayPrefs.showCosts}
              selectMode={selectMode}
              onAction={handleMoreAction}
            />
          </div>
        </div>

        <ScheduleActiveFilterChips
          isSmb={isSmb}
          filters={scheduleFilters}
          gaps={openOnly}
          clientOptions={clientOptions}
          locationOptions={locationOptions}
          departmentOptions={departmentOptions}
          positionOptions={positionOptions}
          tagOptions={tagOptions}
          onFiltersChange={(next) => {
            setScheduleFilters(next);
            setActiveViewName("All coverage");
          }}
          onClearGaps={() => setGapsOnly(false)}
          onClearAll={clearAllFilters}
        />
        {scheduleView === "list" ? (
          <div className="schedule-calendar-scroll min-h-0 flex-1 overflow-auto px-4 py-4 sm:px-5">
            {loading ? (
              <div className="py-12">
                <DashboardPageLoader />
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {listDays.map((dayRow) => (
                    <div
                      key={dayRow.dateKey}
                      className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-4"
                    >
                      <div className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-[#64748B] sm:pt-2">
                        {dayRow.label}
                      </div>
                      <div className="min-w-0 space-y-2">
                        {dayRow.entries.length === 0 ? (
                          <div className="flex h-10 items-center text-[#CBD5E1]">
                            <span className="block h-px w-8 bg-[#CBD5E1]" aria-hidden />
                          </div>
                        ) : (
                          dayRow.entries.map((entry) => {
                            const content = (
                              <>
                                <span className="inline-flex min-w-0 items-center gap-2">
                                  {entry.kind === "pto" ? (
                                    <Plane className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                  ) : (
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full"
                                      style={{ backgroundColor: entry.text }}
                                      aria-hidden
                                    />
                                  )}
                                  <span className="truncate font-semibold">{entry.title}</span>
                                </span>
                                <span className="truncate text-right font-medium opacity-90">
                                  {entry.detail}
                                </span>
                              </>
                            );

                            if (entry.kind === "shift" && entry.shift) {
                              return (
                                <button
                                  key={entry.id}
                                  type="button"
                                  onClick={() => openShiftModal(entry.shift!, "view")}
                                  className="flex h-10 w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] px-3 text-left text-[11px] transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand-secondary,#012352)]"
                                  style={{ backgroundColor: entry.bg, color: entry.text }}
                                >
                                  {content}
                                </button>
                              );
                            }

                            return (
                              <div
                                key={entry.id}
                                className="flex h-10 w-full items-center justify-between gap-3 rounded-[8px] px-3 text-[11px]"
                                style={{ backgroundColor: entry.bg, color: entry.text }}
                              >
                                {content}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-4 border-t border-[#F1F5F9] pt-4 text-[10px] text-[#64748B]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#1D4ED8]" aria-hidden />
                    Work Shift
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#D97706]" aria-hidden />
                    PTO
                  </span>
                </div>
              </>
            )}
          </div>
        ) : calendarRangeView === "month" ? (
          <div className="schedule-calendar-scroll min-h-0 flex-1 overflow-auto bg-[#F8FAFC] [-webkit-overflow-scrolling:touch]">
            {loading ? (
              <div className="py-12">
                <DashboardPageLoader />
              </div>
            ) : (
              <ScheduleMonthGrid
                monthStart={rangeStart}
                monthEnd={rangeEnd}
                shifts={coverageShifts}
                workersView={urlLayout === "workers"}
                onOpenDay={(day) => applyCalendarView("day", day)}
                onAddShift={(dateKey) => openQuickAdd({ date: dateKey })}
              />
            )}
          </div>
        ) : calendarRangeView === "day" ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F8FAFC]">
            {loading || (urlLayout === "workers" && workersLoading) ? (
              <div className="py-12">
                <DashboardPageLoader />
              </div>
            ) : (
              <ScheduleDayTimeline
                activeDay={rangeStart}
                layout={urlLayout}
                weekShifts={weekCoverageShifts}
                dayScopedShifts={coverageShifts}
                employees={filteredEmployees}
                facilities={facilities}
                clients={clients}
                offRecords={offRecords}
                gapsOnly={openOnly}
                isSmb={isSmb}
                siteLabel={siteTerms.one}
                dayNoteCountByDate={dayNoteCountByDate}
                onSelectDay={(day) => applyCalendarView("day", day)}
                onAddShift={(prefill) => (prefill.workerId ? openAddShift(prefill) : openQuickAdd(prefill))}
                onOpenShift={(shift, rowShifts) => {
                  const dateKey = shift.workDate.slice(0, 10);
                  setCellDrawer({
                    position: shift.title,
                    facility: shift.facility || `No ${siteTerms.one.toLowerCase()}`,
                    department: shift.department,
                    facilityId: shift.facilityId,
                    departmentId: shift.departmentId,
                    dateKey,
                    shifts: rowShifts.length > 0 ? rowShifts : [shift],
                    initialShiftId: shift.id,
                    initialFindOpen: !shift.workerId,
                  });
                }}
              />
            )}
          </div>
        ) : urlLayout === "coverage" ? (
          <div className="schedule-calendar-scroll min-h-0 flex-1 overflow-auto bg-[#F8FAFC] px-3 pb-16 [-webkit-overflow-scrolling:touch] sm:px-4">
            {clipboard ? (
              <div
                style={{
                  borderColor: "color-mix(in srgb, var(--brand-secondary,#012352) 25%, transparent)",
                  backgroundColor: "color-mix(in srgb, var(--brand-secondary,#012352) 6%, white)",
                  color: "var(--brand-secondary,#012352)",
                }}
                className="mb-2 mt-2 flex flex-wrap items-center gap-2 rounded-[10px] border px-3 py-2 text-xs"
              >
                <span>
                  {clipboard.items.length} cell{clipboard.items.length === 1 ? "" : "s"} copied. Paste them into this range as open shifts.
                </span>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkPaste}
                  style={{ backgroundColor: "var(--brand-primary,#BC8B41)" }}
                  className="h-7 cursor-pointer rounded-[8px] px-2.5 font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
                >
                  Paste into this range
                </button>
                <button type="button" onClick={() => setClipboard(null)} className="h-7 cursor-pointer rounded-[8px] px-2 font-semibold text-[#334155] hover:bg-white">
                  Dismiss
                </button>
              </div>
            ) : null}
            {loading ? (
              <div className="py-12">
                <DashboardPageLoader />
              </div>
            ) : (
              <ScheduleCoverageGrid
                days={rangeDays}
                groups={visibleCoverageGroups}
                employees={employees}
                forceCompact={displayPrefs.compact}
                highlightUnconfirmed={displayPrefs.highlightUnconfirmed}
                gapsOnly={openOnly}
                siteLabel="Location"
                isSmb={isSmb}
                coverageSummaryOn={coverageSummaryOn}
                showCoverageToggle={showCoverageSummaryControls}
                onCoverageSummaryChange={setCoverageSummary}
                selectMode={selectMode}
                selectedKeys={selectedKeys}
                hasClipboard={Boolean(clipboard)}
                onToggleSelect={toggleSelect}
                onToggleDaySelect={toggleDaySelect}
                onCopyCell={handleCopySingleCell}
                onPasteCell={handlePasteAtDate}
                onOpenCell={openCoverageCell}
                onAddShift={(prefill) => openQuickAdd(prefill)}
                onClearFilters={clearAllFilters}
                hasActiveFilters={filtersAreActive}
                dayNoteCountByDate={dayNoteCountByDate}
                onOpenDayNotes={(dateKey) => setDayNotesDate(dateKey)}
                showCosts={displayPrefs.showCosts}
                canViewBilling={canViewBilling}
                budgets={budgets}
              />
            )}
          </div>
        ) : (
          <div className="schedule-calendar-scroll min-h-0 flex-1 overflow-auto bg-[#F8FAFC] [-webkit-overflow-scrolling:touch]">
            {loading || workersLoading ? (
              <div className="py-12">
                <DashboardPageLoader />
              </div>
            ) : (
              <ScheduleWorkersGrid
                days={rangeDays}
                employees={displayWorkers}
                shifts={coverageShifts}
                forceCompact={displayPrefs.compact}
                highlightUnconfirmed={displayPrefs.highlightUnconfirmed}
                offRecords={offRecords}
                coverageSummaryOn={coverageSummaryOn}
                showCoverageToggle={showCoverageSummaryControls}
                coverageDayStats={coverageDayStats}
                onCoverageSummaryChange={setCoverageSummary}
                onOpenShift={openSingleShiftDrawer}
                onAddShift={(workerId, dateKey) => {
                  const worker = employees.find((employee) => employee.id === workerId);
                  openAddShift({ date: dateKey, workerId, title: worker?.jobRole ?? "" });
                }}
                onAssignOpenShift={async (shift, workerId) => {
                  await handleAssignWorker(shift, workerId);
                }}
                onMoveShift={handleMoveWorkerShift}
                dayNoteCountByDate={dayNoteCountByDate}
                onOpenDayNotes={(dateKey) => setDayNotesDate(dateKey)}
              />
            )}
          </div>
        )}
        {selectedKeys.size > 0 ? (
          <ScheduleBulkBar
            count={selectedKeys.size}
            busy={bulkBusy}
            onCopy={handleBulkCopy}
            onRepeat={handleBulkRepeat}
            onAutoFill={handleBulkAutoFill}
            onPostOpen={handleBulkPostOpen}
            onClear={clearSelection}
          />
        ) : null}
        {scheduleView !== "list" ? (
          <div className="relative flex shrink-0 flex-wrap items-baseline gap-x-6 gap-y-1 border-t border-[#E2E8F0] bg-white px-4 py-2.5 sm:px-5" aria-label="Schedule summary">
            <span className="inline-flex items-baseline gap-1.5">
              <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Scheduled hours</small>
              <b className="text-[15px] text-[#0F172A]">{Math.round(coverageSummary.hours).toLocaleString("en-US")}h</b>
            </span>
            <span className="inline-flex items-baseline gap-1.5">
              <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Fill rate</small>
              <b
                className="text-[15px]"
                style={{ color: !coverageSummary.need ? "#64748B" : coverageSummary.pct >= 95 ? "#047857" : coverageSummary.pct >= 80 ? "#C2410C" : "#B91C1C" }}
              >
                {coverageSummary.need ? `${coverageSummary.pct}%` : "–"}
              </b>
              <span className="text-xs text-[#64748B]">
                {coverageSummary.filled} of {coverageSummary.need} shifts
              </span>
            </span>
            <span className="inline-flex items-baseline gap-1.5">
              <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Overtime</small>
              <b className="text-[15px]" style={{ color: coverageSummary.overtime > 0 ? "#B91C1C" : "#047857" }}>
                {coverageSummary.overtime}h
              </b>
            </span>
            {displayPrefs.showCosts && coverageSummary.payroll.ratedCount > 0 ? (
              <span className="inline-flex items-baseline gap-1.5">
                <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Labor cost</small>
                <b className="text-[15px] text-[#0F172A]">
                  {formatScheduleMoney(coverageSummary.payroll.total)}
                </b>
              </span>
            ) : null}
            {displayPrefs.showCosts ? (
              <button
                type="button"
                onClick={() => setMorePanel("budget")}
                className="inline-flex cursor-pointer items-baseline gap-1.5 text-left"
              >
                <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Budget</small>
                <b className="text-[15px] text-[#0F172A]">
                  {budgets.some((item) => item.weekAmount != null)
                    ? `$${budgets.reduce((sum, item) => sum + (item.weekAmount ?? 0), 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`
                    : "Set"}
                </b>
              </button>
            ) : null}
            {displayPrefs.showCosts && !isSmb && canViewBilling ? (
              <>
                <span className="inline-flex items-baseline gap-1.5">
                  <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Billed</small>
                  <b className="text-[15px] text-[#0F172A]">
                    {formatScheduleMoney(coverageSummary.billing.billTotal)}
                  </b>
                </span>
                <span className="inline-flex items-baseline gap-1.5">
                  <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Margin</small>
                  <b
                    className="text-[15px]"
                    style={{ color: coverageSummary.billing.marginTotal >= 0 ? "#047857" : "#B91C1C" }}
                  >
                    {coverageSummary.billing.marginPct ?? 0}%
                  </b>
                </span>
              </>
            ) : null}
            <div className="ml-auto flex items-center gap-4">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setStatusKeyOpen((open) => !open)}
                  aria-expanded={statusKeyOpen}
                  style={{ color: "var(--brand-secondary,#012352)" }}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold hover:underline"
                >
                  <HelpCircle className="h-3.5 w-3.5" aria-hidden />
                  Status key
                </button>
                {statusKeyOpen ? (
                  <div
                    role="dialog"
                    aria-label="Schedule status key"
                    className="absolute bottom-8 right-0 z-40 w-[270px] rounded-[12px] border border-[#E2E8F0] bg-white p-3 text-xs shadow-xl"
                  >
                    <div className="mb-2 flex items-center justify-between font-bold text-[#0F172A]">
                      <span>Status key</span>
                      <button
                        type="button"
                        onClick={() => setStatusKeyOpen(false)}
                        aria-label="Close status key"
                        className="cursor-pointer rounded p-0.5 text-[#94A3B8] hover:text-[#0F172A]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                    <div className="space-y-2 text-[11.5px]">
                      <div className="flex items-center gap-2">
                        <span className="h-3.5 w-1.5 rounded-full bg-[#10B981]" aria-hidden />
                        <span><b>Covered</b> · all slots assigned</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-3.5 w-1.5 rounded-full bg-[#F59E0B]" aria-hidden />
                        <span><b>Partial</b> · ≥50% of slots filled</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-3.5 w-1.5 rounded-full bg-[#EF4444]" aria-hidden />
                        <span><b>Open / Gap</b> · under 50% filled</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" aria-hidden />
                        <span><b>Unconfirmed</b> · awaiting worker confirmation</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" aria-hidden />
                        <span><b>Call-out</b> · replacement needed</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-5 rounded bg-[repeating-linear-gradient(-45deg,#F1F5F9,#F1F5F9_3px,#E2E8F0_3px,#E2E8F0_6px)] border border-[#CBD5E1]" aria-hidden />
                        <span><b>Time off</b> · approved PTO</span>
                      </div>
                      <div className="border-t border-[#F1F5F9] pt-1.5 text-[11px] text-[#64748B]">
                        Bottom bar shows 24h coverage: green = filled, red = open, amber = gap.
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
              <span className="inline-flex items-baseline gap-1.5">
                <small className="text-[11px] font-semibold uppercase tracking-[0.5px] text-[#64748B]">Showing</small>
                <b className="text-[12.5px] text-[#0F172A]">
                  {calendarRangeView === "day" ? "1 day" : calendarRangeView === "week" ? "1 week" : calendarRangeView === "2week" ? "2 weeks" : calendarRangeView === "month" ? "Month" : `${rangeLength} days`}
                </b>
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {selectedShift ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl transition-all">
            <div className="flex shrink-0 items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-[#0F172A]">
                  {shiftModalMode === "edit" ? "Edit Shift" : "View Shift"}
                </h3>
                <p className="text-xs text-[#64748B]">
                  {shiftModalMode === "edit"
                    ? "Update shift details and save changes"
                    : "Shift details for this employee"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeShiftModal}
                className="cursor-pointer rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {shiftModalMode === "view" ? (
              <div className="min-h-0 flex-1 overflow-y-auto space-y-4 px-6 py-5">
                <div className="rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                    Time
                  </p>
                  <p className="mt-1 text-base font-semibold text-[#0F172A]">
                    {formatShiftRange(selectedShift.startTime, selectedShift.endTime, selectedShift.workDate)}
                  </p>
                  <p className="mt-0.5 text-sm text-[#475569]">
                    {formatShiftDateLabel(selectedShift.workDate)}
                  </p>
                </div>

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Employee
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {selectedShiftEmployee?.name || "Unassigned"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Title / Role
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">{selectedShift.title}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      {siteTerms.one}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {selectedShift.facility || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Department
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {selectedShift.department || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Unpaid break
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {selectedShift.unpaidBreakMinutes ? `${selectedShift.unpaidBreakMinutes} min` : "No break"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Paid hours
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {(() => {
                        const interval = shiftIntervalMinutes({
                          workDate: selectedShift.workDate,
                          startTime: selectedShift.startTime,
                          endTime: selectedShift.endTime,
                        });
                        if (!interval) return "—";
                        const netMinutes = Math.max(
                          0,
                          interval.end - interval.start - (selectedShift.unpaidBreakMinutes ?? 0),
                        );
                        return `${Math.round((netMinutes / 60) * 100) / 100} h`;
                      })()}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Repeat rule
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {selectedShift.repeatRule || "Does not repeat"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Repeat days
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {formatShiftRepeatDays(selectedShift.repeatDays)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                      Repeat horizon
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0F172A]">
                      {formatShiftRepeatWeeks(selectedShift.repeatWeeks)}
                    </dd>
                  </div>
                </dl>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                    Tags
                  </p>
                  {selectedShift.tags && selectedShift.tags.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {selectedShift.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-semibold text-[#334155]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-[#334155]">No tags</p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                    Task checklist
                  </p>
                  {selectedShift.tasks && selectedShift.tasks.length > 0 ? (
                    <ul className="mt-1.5 space-y-1.5">
                      {selectedShift.tasks.map((task) => (
                        <li
                          key={task}
                          className="flex items-start gap-2 rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A]"
                        >
                          <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#ECFDF5] text-[10px] font-bold text-[#047857]">
                            ✓
                          </span>
                          {task}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-sm text-[#334155]">No tasks</p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                    Color
                  </p>
                  {normalizeShiftColor(selectedShift.color) ? (
                    <div className="mt-1.5 flex items-center gap-2">
                      <span
                        className="h-5 w-5 rounded-full border border-white shadow-sm"
                        style={{ backgroundColor: normalizeShiftColor(selectedShift.color) ?? undefined }}
                      />
                      <span className="text-sm font-medium text-[#0F172A]">
                        {SHIFT_COLOR_OPTIONS.find((option) => option.value === normalizeShiftColor(selectedShift.color))?.label}
                      </span>
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-[#334155]">No color</p>
                  )}
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                    Notes
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-[#334155]">
                    {selectedShift.notes?.trim() || "No notes"}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-3 border-t border-[#E2E8F0] pt-3">
                  <button
                    type="button"
                    onClick={closeShiftModal}
                    className="h-10 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-4 text-sm font-semibold text-[#475569] hover:bg-[#F1F5F9]"
                  >
                    Close
                  </button>
                  <button type="button" disabled={deletingShift} onClick={() => void handleDeleteShift()}
                    className="mr-auto h-10 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-700 disabled:opacity-50">
                    {deletingShift ? "Deleting…" : "Delete Shift"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShiftModalMode("edit")}
                    className="flex h-10 cursor-pointer items-center justify-center rounded-[8px] bg-[color:var(--brand-primary,#012352)] px-5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95"
                  >
                    Edit Shift
                  </button>
                </div>
              </div>
            ) : (
              <form noValidate onSubmit={handleUpdateShift} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">{siteTerms.one}</label>
                    <SettingsSelect
                      aria-label={`Select ${siteTerms.one.toLowerCase()}`}
                      value={editShiftFacilityId}
                      onChange={(nextFacilityId) =>
                        applyModalFacilityChange(nextFacilityId, {
                          title: editShiftTitle,
                          customMode: editShiftCustomPosition,
                          setFacility: setEditShiftFacilityId,
                          setTitle: setEditShiftTitle,
                          setCustomMode: setEditShiftCustomPosition,
                        })
                      }
                      placeholder={siteTerms.select}
                      triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                      options={[
                        { value: "", label: siteTerms.select },
                        ...facilities.map((f) => {
                          const cl = !isSmb && f.clientId ? clients.find((c) => c.id === f.clientId)?.name : null;
                          return {
                            value: f.id,
                            label: cl ? `${f.name} · ${cl}` : f.name,
                          };
                        }),
                      ]}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">
                      Employee (optional)
                    </label>
                    <SettingsSelect
                      aria-label="Select employee"
                      value={editShiftWorkerId}
                      onChange={setEditShiftWorkerId}
                      placeholder="Open shift (unassigned)"
                      searchable
                      searchPlaceholder="Search employees..."
                      triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                      options={[
                        { value: "", label: "Open shift (unassigned)" },
                        ...employees.map((employee) => ({
                          value: employee.id,
                          label: employee.name,
                        })),
                      ]}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">Department</label>
                    <SettingsSelect
                      aria-label="Select department"
                      value={editShiftDepartmentId}
                      onChange={setEditShiftDepartmentId}
                      placeholder="No department"
                      triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                      options={[
                        { value: "", label: "No department" },
                        ...departments.map((department) => ({
                          value: department.id,
                          label: department.name,
                        })),
                      ]}
                    />
                  </div>

                  <ScheduleShiftPositionField
                    id="edit-shift-title"
                    value={editShiftTitle}
                    positions={editShiftPositionChoices}
                    customMode={editShiftCustomPosition}
                    onCustomModeChange={setEditShiftCustomPosition}
                    inputClassName={modalTextFieldClassName}
                    onChange={(nextTitle) =>
                      applyModalPositionChange(nextTitle, {
                        facilityId: editShiftFacilityId,
                        departmentId: editShiftDepartmentId,
                        setTitle: setEditShiftTitle,
                        setDepartment: setEditShiftDepartmentId,
                      })
                    }
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.25fr_1fr_1fr_1.15fr_auto] sm:items-end">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">
                      Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={editShiftDate}
                      onChange={(e) => setEditShiftDate(e.target.value)}
                      className={modalPickerFieldClassName}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">
                      Start Time
                    </label>
                    <input
                      type="time"
                      value={editShiftStartTime}
                      onChange={(e) => setEditShiftStartTime(e.target.value)}
                      className={`${modalPickerFieldClassName} [&::-webkit-calendar-picker-indicator]:cursor-pointer`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">End Time</label>
                    <input
                      type="time"
                      value={editShiftEndTime}
                      onChange={(e) => setEditShiftEndTime(e.target.value)}
                      className={`${modalPickerFieldClassName} [&::-webkit-calendar-picker-indicator]:cursor-pointer`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block whitespace-nowrap text-xs font-semibold text-[#334155]">
                      Unpaid break
                    </label>
                    <SettingsSelect
                      aria-label="Unpaid break"
                      value={String(editShiftUnpaidBreak)}
                      onChange={(val) => setEditShiftUnpaidBreak(Number(val))}
                      triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                      options={UNPAID_BREAK_OPTIONS.map((mins) => ({
                        value: String(mins),
                        label: mins === 0 ? "No break" : `${mins} min`,
                      }))}
                    />
                  </div>

                  <div className="flex h-10 flex-col justify-center rounded-[8px] bg-[#F8FAFC] px-3 text-right">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                      Paid hours
                    </span>
                    <b className="whitespace-nowrap text-sm font-bold text-[#0F172A]" aria-label="Paid hours">
                      {editShiftPaidHoursLabel}
                    </b>
                  </div>
                </div>

                <div className="rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                  <div className="text-xs font-semibold text-[#0F172A]">Repeat</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {SHIFT_REPEAT_WEEKDAYS.map((item) => {
                      const checked = editShiftRepeatDays.includes(item.day);
                      return (
                        <button
                          key={item.day}
                          type="button"
                          aria-pressed={checked}
                          onClick={() =>
                            setEditShiftRepeatDays((cur) =>
                              checked ? cur.filter((day) => day !== item.day) : [...cur, item.day],
                            )
                          }
                          style={
                            checked
                              ? {
                                  borderColor: "var(--brand-primary,#BC8B41)",
                                  backgroundColor: "color-mix(in srgb, var(--brand-primary,#BC8B41) 12%, white)",
                                  color: "var(--brand-secondary,#012352)",
                                }
                              : undefined
                          }
                          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                            checked ? "" : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#334155]">Repeat rule</label>
                      <SettingsSelect
                        aria-label="Repeat"
                        value={editShiftRepeatRule}
                        onChange={(val) => setEditShiftRepeatRule(val as ShiftRepeatRule | "")}
                        triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                        options={[
                          { value: "", label: editShiftRepeatDays.length > 0 ? "Weekly (from selected days)" : "Does not repeat" },
                          ...SHIFT_REPEAT_OPTIONS.map((rule) => ({
                            value: rule,
                            label: rule,
                          })),
                        ]}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#334155]">Repeat horizon</label>
                      <SettingsSelect
                        aria-label="Repeat horizon"
                        value={String(editShiftRepeatWeeks)}
                        onChange={(val) => setEditShiftRepeatWeeks(Number(val))}
                        triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                        options={SHIFT_REPEAT_WEEK_OPTIONS.map((weeks) => ({
                          value: String(weeks),
                          label: weeks === 4 ? "Next 4 weeks (default)" : `Next ${weeks} weeks`,
                        }))}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-semibold text-[#334155]">Shift tags</span>
                  <div className="flex flex-wrap gap-1.5">
                    {SCHEDULE_SHIFT_TAGS.map((tag) => {
                      const active = editShiftTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setEditShiftTags((current) =>
                              active ? current.filter((item) => item !== tag) : [...current, tag],
                            )
                          }
                          style={
                            active
                              ? {
                                  borderColor: "var(--brand-primary,#BC8B41)",
                                  backgroundColor: "color-mix(in srgb, var(--brand-primary,#BC8B41) 12%, white)",
                                  color: "var(--brand-secondary,#012352)",
                                }
                              : undefined
                          }
                          className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                            active ? "" : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <ScheduleShiftChecklistFields
                  tasks={editShiftTasks}
                  taskDraft={editShiftTaskDraft}
                  color={editShiftColor}
                  onTasksChange={setEditShiftTasks}
                  onTaskDraftChange={setEditShiftTaskDraft}
                  onColorChange={setEditShiftColor}
                />

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Notes / Instructions
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Optional shift notes"
                    value={editShiftNotes}
                    onChange={(e) => setEditShiftNotes(e.target.value)}
                    className="w-full cursor-text rounded-[8px] border border-[#CBD5E1] p-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary,#012352)] focus:ring-1 focus:ring-[color:var(--brand-primary,#012352)]"
                  />
                </div>
                </div>

                <div className="flex shrink-0 items-center justify-end gap-3 border-t border-[#E2E8F0] bg-white px-6 py-3.5">
                  <button
                    type="button"
                    onClick={() => openShiftModal(selectedShift, "view")}
                    className="h-10 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-4 text-sm font-semibold text-[#475569] hover:bg-[#F1F5F9]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEditShift}
                    className="flex h-10 cursor-pointer items-center justify-center rounded-[8px] bg-[color:var(--brand-primary,#012352)] px-5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingEditShift ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}

      {addShiftOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl transition-all">
            <div className="flex shrink-0 items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-[#0F172A]">Post a Shift</h3>
                <p className="text-xs text-[#64748B]">
                  Just the essentials. Add repeat, notes, tags, tasks, or color only if you need them.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddShiftOpen(false)}
                className="cursor-pointer rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleCreateShift} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
              {createShiftError ? <p role="alert" className="text-sm text-red-600">{createShiftError}</p> : null}

              {/* Row 1: Assign to / Employee + Slots per day */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_210px]">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Assign to
                  </label>
                  <SettingsSelect
                    aria-label="Select employee"
                    value={newShiftWorkerId}
                    onChange={setNewShiftWorkerId}
                    placeholder="Open shift (no one assigned)"
                    searchable
                    searchPlaceholder="Search employees..."
                    triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                    options={[
                      { value: "", label: "Open shift (unassigned)" },
                      ...employees.map((employee) => ({
                        value: employee.id,
                        label: employee.name,
                      })),
                    ]}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Open slots
                  </label>
                  <div className="flex h-10 items-center justify-between rounded-[8px] border border-[#CBD5E1] bg-white px-1">
                    <button
                      type="button"
                      aria-label="Decrease slots"
                      onClick={() => setNewShiftSlots((n) => Math.max(1, n - 1))}
                      className="h-8 w-9 cursor-pointer rounded-[6px] text-sm font-bold text-[#334155] hover:bg-[#F8FAFC]"
                    >
                      −
                    </button>
                    <span className="text-sm font-bold text-[#0F172A]">
                      {newShiftSlots}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase slots"
                      onClick={() => setNewShiftSlots((n) => Math.min(20, n + 1))}
                      className="h-8 w-9 cursor-pointer rounded-[6px] text-sm font-bold text-[#334155] hover:bg-[#F8FAFC]"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {newShiftDates.length > 1 ? (
                <div className="rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[#334155]">
                    <span>Selected days ({newShiftDates.length})</span>
                    <button
                      type="button"
                      onClick={() => setNewShiftDates([])}
                      className="cursor-pointer text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A]"
                    >
                      Use single date
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {newShiftDates.map((date) => (
                      <span
                        key={date}
                        style={{
                          borderColor: "color-mix(in srgb, var(--brand-secondary,#012352) 25%, transparent)",
                          backgroundColor: "#FFFFFF",
                          color: "var(--brand-secondary,#012352)",
                        }}
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                      >
                        {formatEastern(date, { weekday: "short", month: "short", day: "numeric" })}
                        {newShiftDates.length > 1 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setNewShiftDates((cur) => cur.filter((d) => d !== date))
                            }
                            aria-label={`Remove ${date}`}
                            className="cursor-pointer text-[#94A3B8] hover:text-[#0F172A]"
                          >
                            <X className="h-3 w-3" aria-hidden />
                          </button>
                        ) : null}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Row 2: Date + Start + End + Unpaid break + Live Paid hours */}
              <div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1.25fr_1fr_1fr_1.15fr_auto] sm:items-start">
                  <div>
                    <label htmlFor="post-shift-date" className="mb-1 block text-xs font-semibold text-[#334155]">
                      Date <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="post-shift-date"
                      type="date"
                      required
                      aria-invalid={Boolean(createShiftFieldErrors.date) || undefined}
                      value={newShiftDate}
                      onChange={(e) => {
                        setNewShiftDate(e.target.value);
                        if (newShiftDates.length > 1) setNewShiftDates([]);
                        setCreateShiftFieldErrors((cur) => (cur.date ? { ...cur, date: undefined } : cur));
                      }}
                      className={`${modalPickerFieldClassName} ${
                        createShiftFieldErrors.date ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""
                      }`}
                    />
                    {createShiftFieldErrors.date ? (
                      <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                        {createShiftFieldErrors.date}
                      </p>
                    ) : null}
                  </div>

                  <div>
                    <label htmlFor="post-shift-start-time" className="mb-1 block text-xs font-semibold text-[#334155]">Start Time</label>
                    <input
                      id="post-shift-start-time"
                      type="time"
                      aria-invalid={Boolean(createShiftFieldErrors.time) || undefined}
                      value={newShiftStartTime}
                      onChange={(e) => {
                        setNewShiftStartTime(e.target.value);
                        setCreateShiftFieldErrors((cur) => (cur.time ? { ...cur, time: undefined } : cur));
                      }}
                      className={`${modalPickerFieldClassName} [&::-webkit-calendar-picker-indicator]:cursor-pointer ${
                        createShiftFieldErrors.time ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""
                      }`}
                    />
                  </div>

                  <div>
                    <label htmlFor="post-shift-end-time" className="mb-1 block text-xs font-semibold text-[#334155]">End Time</label>
                    <input
                      id="post-shift-end-time"
                      type="time"
                      aria-invalid={Boolean(createShiftFieldErrors.time) || undefined}
                      value={newShiftEndTime}
                      onChange={(e) => {
                        setNewShiftEndTime(e.target.value);
                        setCreateShiftFieldErrors((cur) => (cur.time ? { ...cur, time: undefined } : cur));
                      }}
                      className={`${modalPickerFieldClassName} [&::-webkit-calendar-picker-indicator]:cursor-pointer ${
                        createShiftFieldErrors.time ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : ""
                      }`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block whitespace-nowrap text-xs font-semibold text-[#334155]">
                      Unpaid break
                    </label>
                    <SettingsSelect
                      aria-label="Unpaid break"
                      value={String(newShiftUnpaidBreak)}
                      onChange={(val) => setNewShiftUnpaidBreak(Number(val))}
                      triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                      options={UNPAID_BREAK_OPTIONS.map((mins) => ({
                        value: String(mins),
                        label: mins === 0 ? "No break" : `${mins} min`,
                      }))}
                    />
                  </div>

                  <div className="mt-5 flex h-10 flex-col justify-center rounded-[8px] bg-[#F8FAFC] px-3 text-right">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                      Paid hours
                    </span>
                    <b className="text-sm font-bold text-[#0F172A] whitespace-nowrap" aria-label="Paid hours">
                      {newShiftPaidHoursLabel}
                    </b>
                  </div>
                </div>
                {createShiftFieldErrors.time ? (
                  <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                    {createShiftFieldErrors.time}
                  </p>
                ) : null}
              </div>

              {/* Quick presets */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Quick presets:
                </span>
                {SHIFT_TIME_PRESETS.map((preset) => {
                  const active = newShiftStartTime === preset.start && newShiftEndTime === preset.end;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        setNewShiftStartTime(preset.start);
                        setNewShiftEndTime(preset.end);
                      }}
                      style={
                        active
                          ? {
                              borderColor: "var(--brand-primary,#BC8B41)",
                              backgroundColor: "color-mix(in srgb, var(--brand-primary,#BC8B41) 12%, white)",
                              color: "var(--brand-secondary,#012352)",
                            }
                          : undefined
                      }
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                        active
                          ? ""
                          : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {newShiftEndTime < newShiftStartTime ? (
                <p role="status" className="text-xs text-[#475569]">
                  Overnight shift: ends the following day.
                </p>
              ) : null}

              {/* Row 3: Location / Work site + Department + Position / Shift Title */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">{siteTerms.one}</label>
                  <SettingsSelect
                    aria-label={`Select ${siteTerms.one.toLowerCase()}`}
                    value={newShiftFacilityId}
                    onChange={(nextFacilityId) =>
                      applyModalFacilityChange(nextFacilityId, {
                        title: newShiftTitle,
                        customMode: newShiftCustomPosition,
                        setFacility: setNewShiftFacilityId,
                        setTitle: setNewShiftTitle,
                        setCustomMode: setNewShiftCustomPosition,
                      })
                    }
                    placeholder={siteTerms.select}
                    triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                    options={[
                      { value: "", label: siteTerms.select },
                      ...facilities.map((f) => {
                        const cl = !isSmb && f.clientId ? clients.find((c) => c.id === f.clientId)?.name : null;
                        return {
                          value: f.id,
                          label: cl ? `${f.name} · ${cl}` : f.name,
                        };
                      }),
                    ]}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">Department</label>
                  <SettingsSelect
                    aria-label="Select department"
                    value={newShiftDepartmentId}
                    onChange={setNewShiftDepartmentId}
                    placeholder="No department"
                    triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                    options={[
                      { value: "", label: "No department" },
                      ...departments.map((department) => ({
                        value: department.id,
                        label: department.name,
                      })),
                    ]}
                  />
                </div>

                <ScheduleShiftPositionField
                  id="post-shift-title"
                  value={newShiftTitle}
                  positions={newShiftPositionChoices}
                  customMode={newShiftCustomPosition}
                  onCustomModeChange={setNewShiftCustomPosition}
                  inputClassName={modalTextFieldClassName}
                  error={createShiftFieldErrors.title}
                  onChange={(nextTitle) =>
                    applyModalPositionChange(nextTitle, {
                      facilityId: newShiftFacilityId,
                      departmentId: newShiftDepartmentId,
                      setTitle: setNewShiftTitle,
                      setDepartment: setNewShiftDepartmentId,
                      clearError: () =>
                        setCreateShiftFieldErrors((cur) => (cur.title ? { ...cur, title: undefined } : cur)),
                    })
                  }
                />
              </div>

              {/* Progressive disclosure: Add more shift details (Repeat days, Notes, Tags, Pay & Bill rates) */}
              <div className="rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
                <button
                  type="button"
                  aria-expanded={newShiftMoreOpen}
                  onClick={() => setNewShiftMoreOpen((open) => !open)}
                  className="flex w-full cursor-pointer items-center gap-2 text-left"
                >
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 text-[#475569] transition-transform ${newShiftMoreOpen ? "rotate-90" : ""}`}
                    aria-hidden
                  />
                  <div>
                    <div className="text-xs font-semibold text-[#0F172A]">Add more shift details</div>
                    <div className="text-[11px] text-[#64748B]">
                      Repeat days, notes, tags, tasks, and color
                    </div>
                  </div>
                </button>
                {newShiftMoreOpen ? (
                  <div className="mt-3 space-y-4 border-t border-[#E2E8F0] pt-3">
                    {/* REPEAT weekday pills + horizon + metadata label */}
                    <div>
                      <span className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">
                        Repeat
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { day: 1, label: "Mon" },
                          { day: 2, label: "Tue" },
                          { day: 3, label: "Wed" },
                          { day: 4, label: "Thu" },
                          { day: 5, label: "Fri" },
                          { day: 6, label: "Sat" },
                          { day: 0, label: "Sun" },
                        ].map((item) => {
                          const checked = newShiftRepeatDays.includes(item.day);
                          return (
                            <button
                              key={item.day}
                              type="button"
                              aria-pressed={checked}
                              onClick={() =>
                                setNewShiftRepeatDays((cur) =>
                                  checked ? cur.filter((d) => d !== item.day) : [...cur, item.day],
                                )
                              }
                              style={
                                checked
                                  ? {
                                      borderColor: "var(--brand-primary,#BC8B41)",
                                      backgroundColor: "color-mix(in srgb, var(--brand-primary,#BC8B41) 12%, white)",
                                      color: "var(--brand-secondary,#012352)",
                                    }
                                  : undefined
                              }
                              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                                checked
                                  ? ""
                                  : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                              }`}
                            >
                              <span
                                className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-[9px] font-bold ${
                                  checked ? "border-current bg-current/15" : "border-[#94A3B8]"
                                }`}
                              >
                                {checked ? "✓" : ""}
                              </span>
                              {item.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#334155]">
                            Repeat rule
                          </label>
                          <SettingsSelect
                            aria-label="Repeat"
                            value={newShiftRepeatRule}
                            onChange={(val) => setNewShiftRepeatRule(val as ShiftRepeatRule | "")}
                            triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                            options={[
                              { value: "", label: newShiftRepeatDays.length > 0 ? "Weekly (from selected days)" : "Does not repeat" },
                              ...SHIFT_REPEAT_OPTIONS.map((rule) => ({
                                value: rule,
                                label: rule,
                              })),
                            ]}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#334155]">
                            Repeat horizon
                          </label>
                          <SettingsSelect
                            aria-label="Repeat horizon"
                            value={String(newShiftRepeatWeeks)}
                            onChange={(val) => setNewShiftRepeatWeeks(Number(val))}
                            triggerClassName="cursor-pointer rounded-[8px] border-[#CBD5E1]"
                            options={[
                              { value: "2", label: "Next 2 weeks" },
                              { value: "4", label: "Next 4 weeks (default)" },
                              { value: "6", label: "Next 6 weeks" },
                              { value: "8", label: "Next 8 weeks" },
                            ]}
                          />
                        </div>
                      </div>
                      {newShiftRepeatDays.length > 0 ? (
                        <p className="mt-1.5 text-[11px] font-medium text-[#475569]">
                          Creates shifts for <b>{newShiftTargetDates.length}</b> date{newShiftTargetDates.length === 1 ? "" : "s"} ({newShiftSlots} slot{newShiftSlots === 1 ? "" : "s"} each).
                        </p>
                      ) : null}
                    </div>

                    {/* Notes or instructions for the worker */}
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#334155]">
                        Notes or instructions for the worker
                      </label>
                      <textarea
                        rows={2}
                        placeholder="Optional shift notes"
                        value={newShiftNotes}
                        onChange={(e) => {
                          setNewShiftNotes(e.target.value);
                          setCreateShiftFieldErrors((cur) => (cur.notes ? { ...cur, notes: undefined } : cur));
                        }}
                        className={`w-full cursor-text rounded-[8px] border bg-white p-3 text-sm text-[#0F172A] outline-none transition focus:ring-1 ${
                          createShiftFieldErrors.notes
                            ? "border-red-500 focus:border-red-500 focus:ring-red-500/20"
                            : "border-[#CBD5E1] focus:border-[color:var(--brand-primary,#012352)] focus:ring-[color:var(--brand-primary,#012352)]"
                        }`}
                      />
                      {createShiftFieldErrors.notes ? (
                        <p role="alert" className="mt-1 text-xs font-medium text-red-600">
                          {createShiftFieldErrors.notes}
                        </p>
                      ) : null}
                    </div>

                    {/* TAGS */}
                    <div>
                      <span className="mb-1.5 block text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">
                        Tags
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {SCHEDULE_SHIFT_TAGS.map((tag) => {
                          const active = newShiftTags.includes(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setNewShiftTags((current) =>
                                  active ? current.filter((item) => item !== tag) : [...current, tag],
                                )
                              }
                              style={
                                active
                                  ? {
                                      borderColor: "var(--brand-primary,#BC8B41)",
                                      backgroundColor: "color-mix(in srgb, var(--brand-primary,#BC8B41) 12%, white)",
                                      color: "var(--brand-secondary,#012352)",
                                    }
                                  : undefined
                              }
                              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                                active
                                  ? ""
                                  : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                              }`}
                            >
                              <span
                                className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-[9px] font-bold ${
                                  active ? "border-current bg-current/15" : "border-[#94A3B8]"
                                }`}
                              >
                                {active ? "✓" : ""}
                              </span>
                              {tag}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <ScheduleShiftChecklistFields
                      tasks={newShiftTasks}
                      taskDraft={newShiftTaskDraft}
                      color={newShiftColor}
                      onTasksChange={setNewShiftTasks}
                      onTaskDraftChange={setNewShiftTaskDraft}
                      onColorChange={setNewShiftColor}
                    />
                  </div>
                ) : null}
              </div>

              {/* Live Conflict & Assignment Status Banner */}
              <div
                role="status"
                className={`flex items-center gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-medium ${
                  newShiftConflictStatus.kind === "conflict"
                    ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
                    : "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                }`}
              >
                {newShiftConflictStatus.kind === "conflict" ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10B981]" aria-hidden />
                )}
                <span>{newShiftConflictStatus.message}</span>
              </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-3 border-t border-[#E2E8F0] bg-white px-6 py-3.5">
                <button
                  type="button"
                  onClick={() => setAddShiftOpen(false)}
                  className="h-10 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-4 text-sm font-semibold text-[#475569] hover:bg-[#F1F5F9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingShift}
                  className="flex h-10 cursor-pointer items-center justify-center rounded-[8px] bg-[color:var(--brand-primary,#012352)] px-5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingShift ? "Saving..." : "Create Shift"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {quickAdd ? (
        <ScheduleQuickAdd
          draft={quickAdd}
          todayKey={easternDateString(new Date())}
          siteLabel={siteTerms.one}
          workerLabel={isSmb ? "employee" : "worker"}
          isSmb={isSmb}
          facilities={facilities}
          clients={clients}
          coverageGroups={coverageGroups}
          busy={quickAddBusy}
          error={quickAddError}
          onClose={() => {
            if (!quickAddBusy) setQuickAdd(null);
          }}
          onPost={(value) => void submitQuickAdd("post", value)}
          onAssign={(value) => void submitQuickAdd("assign", value)}
          onMore={(value) => {
            setQuickAdd(null);
            openAddShift({
              date: value.dates[0],
              dates: value.dates,
              facilityId: value.facilityId,
              departmentId: value.departmentId,
              title: value.title,
              startTime: value.startTime,
              endTime: value.endTime,
              slots: value.slots,
            });
          }}
        />
      ) : null}
      {cellDrawer ? (
        <ScheduleCellDrawer
          target={cellDrawer}
          employees={employees}
          allShifts={shifts}
          offRecords={offRecords}
          availability={availability}
          siteLabel={siteTerms.one}
          isSmb={isSmb}
          canOverrideCredentials={canOverrideCredentials}
          facilityClientId={
            cellDrawer.facilityId
              ? facilities.find((f) => f.id === cellDrawer.facilityId)?.clientId ?? null
              : null
          }
          requiredCredentials={positionRequiredCredentials}
          requireApprovedCredentials={schedulingRules.requireApprovedCredentials}
          availabilityFeedsAutoFill={schedulingRules.availabilityFeedsAutoFill}
          busy={drawerBusy}
          onClose={() => setCellDrawer(null)}
          onAddShift={() => {
            const { dateKey, facilityId, departmentId, position } = cellDrawer;
            setCellDrawer(null);
            openQuickAdd({ date: dateKey, facilityId, departmentId, title: position });
          }}
          onEditShift={(shift) => {
            setCellDrawer(null);
            openShiftModal(shift, "edit");
          }}
          onAssignWorker={handleAssignWorker}
          onDeleteShift={async (shift) => handleDrawerDeleteShift(shift)}
          onTransitionStatus={handleTransitionShiftStatus}
          onOpenPostModal={(shift) => setPostOpenModalShift(shift)}
          onOpenNotifyModal={(shift) => setNotifyModalShift(shift)}
          onOfferShift={handleOfferShift}
          onCloseOrReopenOpenShift={handleCloseOrReopenOpenShift}
          onReviewClaim={handleReviewClaim}
          onOpenAppPreview={(shift) => {
            setCellDrawer(null);
            openAppPreview(shift);
          }}
        />
      ) : null}
      {attentionOpen ? (
        <ScheduleAttentionDrawer
          items={attentionItems}
          credentialReviews={credentialReviews}
          initialTab={urlAttentionTab}
          isSmb={isSmb}
          unfilledCount={attentionUnfilledCount}
          busy={drawerBusy || bulkBusy}
          onClose={() => setAttentionOpen(false)}
          onOpenShiftCell={(shift, findOpen) => {
            setAttentionOpen(false);
            const dateKey = shift.workDate.slice(0, 10);
            const pool = attentionShifts.length > 0 ? attentionShifts : coverageShifts;
            const sameCellShifts = pool.filter(
              (item) =>
                item.workDate.slice(0, 10) === dateKey &&
                (item.facilityId ?? null) === (shift.facilityId ?? null) &&
                (isSmb || groupByDepartment ? (item.departmentId ?? null) === (shift.departmentId ?? null) : true) &&
                item.title.trim().toLowerCase() === shift.title.trim().toLowerCase(),
            );
            setCellDrawer({
              position: shift.title,
              facility: shift.facility || `No ${siteTerms.one.toLowerCase()}`,
              department: shift.department,
              facilityId: shift.facilityId,
              departmentId: shift.departmentId,
              dateKey,
              shifts: sameCellShifts.length > 0 ? sameCellShifts : [shift],
              initialShiftId: shift.id,
              initialFindOpen: findOpen,
            });
          }}
          onRequestConfirmation={async (shift) => {
            await handleTransitionShiftStatus(shift, "request_confirmation");
            await loadAttention();
          }}
          onApproveClaim={async (claimId) => {
            await handleReviewClaim(claimId, "approved");
          }}
          onApproveAllClaims={handleApproveAllClaims}
          onAutoFillUnfilled={handleAttentionAutoFill}
          onRequestAllConfirmations={handleRequestAllConfirmations}
          onKeepAssigned={async (shift) => {
            const response = await screenFetch("/api/admin/scheduling/availability", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "keep_assigned", shiftId: shift.id }),
            });
            const payload = (await response.json().catch(() => ({}))) as { error?: string };
            if (!response.ok) {
              toast.error(payload.error || "Could not keep this assignment.");
              return;
            }
            toast.success("Shift kept assigned.");
            await loadAttention();
          }}
          onReviewCredential={async (id, decision, reason) => {
            setDrawerBusy(true);
            try {
              const response = await screenFetch("/api/admin/scheduling/credential-reviews", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id, decision, reason: reason ?? null }),
              });
              const payload = (await response.json().catch(() => ({}))) as { error?: string };
              if (!response.ok) {
                throw new Error(payload.error || "Could not review credential.");
              }
              toast.success(
                decision === "approved"
                  ? "Credential approved — worker cleared for matching shifts."
                  : "Credential sent back to worker.",
              );
              await loadAttention();
              await loadSchedule();
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "Could not review credential.");
            } finally {
              setDrawerBusy(false);
            }
          }}
        />
      ) : null}
      {dayNotesDate ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
          onClick={() => {
            setDayNotesDate(null);
            setNewDayNoteText("");
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Day notes for ${dayNotesDate}`}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-5 py-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <StickyNote className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden />
                <h3 className="truncate text-sm font-bold text-[#0F172A]">
                  Day notes · {formatShiftDateLabel(dayNotesDate)}
                </h3>
              </div>
              <input
                type="date"
                aria-label="Note date"
                value={dayNotesDate}
                onChange={(e) => {
                  if (e.target.value) setDayNotesDate(e.target.value);
                }}
                className="h-7 rounded-[6px] border border-[#CBD5E1] bg-white px-2 text-xs text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
              />
              <button
                type="button"
                aria-label="Close day notes"
                onClick={() => {
                  setDayNotesDate(null);
                  setNewDayNoteText("");
                }}
                className="cursor-pointer rounded-md p-1 text-[#64748B] hover:bg-[#F1F5F9]"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <div className="max-h-64 space-y-2 overflow-y-auto px-5 py-3.5">
              {dayNotes.filter((n) => n.noteDate === dayNotesDate).length === 0 ? (
                <p className="py-4 text-center text-xs text-[#64748B]">
                  No notes for this day yet.
                </p>
              ) : (
                dayNotes
                  .filter((n) => n.noteDate === dayNotesDate)
                  .map((note) => (
                    <div
                      key={note.id}
                      className="flex items-start gap-2 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#78350F]"
                    >
                      <p className="min-w-0 flex-1 whitespace-pre-wrap leading-relaxed">{note.noteText}</p>
                      <button
                        type="button"
                        aria-label="Delete day note"
                        onClick={() => void handleDeleteDayNote(note.id)}
                        className="shrink-0 cursor-pointer rounded p-1 text-[#B45309] hover:bg-[#FEF3C7]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  ))
              )}
            </div>
            <form onSubmit={handleSaveDayNote} className="border-t border-[#E2E8F0] px-5 py-3.5">
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                Add note
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={newDayNoteText}
                onChange={(e) => setNewDayNoteText(e.target.value)}
                placeholder="Reminder, parking notice, state survey visit..."
                className="w-full rounded-[8px] border border-[#CBD5E1] p-2.5 text-xs text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
              />
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDayNotesDate(null);
                    setNewDayNoteText("");
                  }}
                  className="h-8 cursor-pointer rounded-[8px] border border-[#CBD5E1] px-3 text-xs font-semibold text-[#475569] hover:bg-[#F8FAFC]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={savingDayNote}
                  style={{ backgroundColor: "var(--brand-primary,#BC8B41)" }}
                  className="h-8 cursor-pointer rounded-[8px] px-3.5 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
                >
                  {savingDayNote ? "Saving..." : "Save note"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {searchOpen ? (
        <ScheduleSearchModal
          isSmb={isSmb}
          sitePluralLabel={isSmb ? "Work sites" : "Locations"}
          employees={employees}
          facilities={facilities}
          clients={clients}
          shifts={shifts}
          onClose={() => setSearchOpen(false)}
          onSelectWorker={() => handleScheduleViewChange("calendar", "workers")}
          onSelectFacility={(facilityId) => {
            setScheduleFilters((current) => ({ ...current, locations: [facilityId] }));
            setActiveViewName("All coverage");
          }}
          onSelectShift={(shift) => {
            const dateKey = shift.workDate.slice(0, 10);
            const sameCellShifts = shifts.filter(
              (item) =>
                item.workDate.slice(0, 10) === dateKey &&
                (item.facilityId ?? null) === (shift.facilityId ?? null) &&
                (isSmb || groupByDepartment ? (item.departmentId ?? null) === (shift.departmentId ?? null) : true) &&
                item.title.trim().toLowerCase() === shift.title.trim().toLowerCase(),
            );
            setCellDrawer({
              position: shift.title,
              facility: shift.facility || `No ${siteTerms.one.toLowerCase()}`,
              department: shift.department,
              facilityId: shift.facilityId,
              departmentId: shift.departmentId,
              dateKey,
              shifts: sameCellShifts.length > 0 ? sameCellShifts : [shift],
              initialShiftId: shift.id,
              initialFindOpen: !shift.workerId,
            });
          }}
        />
      ) : null}
      {morePanel === "open" ? (
        <ScheduleOpenShiftsPanel
          shifts={coverageShifts}
          employees={employees}
          isSmb={isSmb}
          onClose={() => setMorePanel(null)}
          onOpenShift={(shift) => {
            setMorePanel(null);
            openSingleShiftDrawer(shift);
          }}
          onOpenAppPreview={(shift) => {
            openAppPreview(shift);
          }}
          onReviewed={() => {
            void loadSchedule();
          }}
        />
      ) : null}
      {morePanel === "publish" ? (
        <SchedulePublishModal
          start={startDateStr}
          end={endDateStr}
          unpublishedCount={unpublishedChangeCount}
          isSmb={isSmb}
          onClose={() => setMorePanel(null)}
          onPublished={(message) => {
            setMorePanel(null);
            toast.success(message);
            void loadSchedule();
          }}
        />
      ) : null}
      {morePanel === "availability" ? (
        <ScheduleAvailabilityModal
          employees={employees}
          availability={availability}
          onClose={() => setMorePanel(null)}
          onAddTimeOff={(selectedWorkerId) => {
            setAddTimeOffWorkerId(selectedWorkerId || employees[0]?.id || "");
            setMorePanel("add-time-off");
          }}
          onSaved={() => {
            setMorePanel(null);
            toast.success("Availability saved");
            void loadSchedule();
            void loadAttention();
          }}
        />
      ) : null}
      {morePanel === "add-time-off" ? (
        <ScheduleAddTimeOffModal
          employees={employees}
          shifts={shifts}
          isSmb={isSmb}
          initialWorkerId={addTimeOffWorkerId || employees[0]?.id}
          initialDate={
            easternDateString(new Date()) >= startDateStr && easternDateString(new Date()) <= endDateStr
              ? easternDateString(new Date())
              : startDateStr
          }
          onClose={() => setMorePanel(null)}
          onSaved={(result: AddTimeOffSavedResult) => {
            setMorePanel(null);
            const suffix = result.releasedCount
              ? ` · ${result.releasedCount} shift${result.releasedCount === 1 ? "" : "s"} released`
              : "";
            toast.success(`Time off added for ${result.workerName}${suffix}`);
            const targetDate = parseEasternDateInput(result.timeOff.startDate);
            if (targetDate && (result.timeOff.startDate < startDateStr || result.timeOff.startDate > endDateStr)) {
              applyCalendarView(calendarRangeView === "custom" ? "week" : calendarRangeView, targetDate);
            } else {
              void loadSchedule();
            }
            void loadAttention();
          }}
        />
      ) : null}
      {morePanel === "save-template" || morePanel === "apply-template" ? (
        <ScheduleTemplatesModal
          mode={morePanel === "save-template" ? "save" : "apply"}
          start={startDateStr}
          end={endDateStr}
          onClose={() => setMorePanel(null)}
          onApplied={() => {
            setMorePanel(null);
            toast.success(morePanel === "save-template" ? "Template saved" : "Template applied");
            void loadSchedule();
          }}
        />
      ) : null}
      {morePanel === "budget" ? (
        <ScheduleBudgetModal
          budgets={budgets}
          weekStart={startDateStr}
          payrollTotal={coverageSummary.payroll.total}
          onClose={() => setMorePanel(null)}
          onOpenDemandImport={() => setMorePanel("demand")}
          onSaved={() => {
            setMorePanel(null);
            toast.success("Weekly budget saved");
            void loadSchedule();
          }}
        />
      ) : null}
      {morePanel === "demand" ? (
        <ScheduleDemandImportModal
          siteLabel={siteTerms.one}
          facilities={facilities}
          positions={positionOptions.map((o) => o.label)}
          shifts={shifts}
          weekStart={startDateStr}
          onClose={() => setMorePanel(null)}
          onImported={(result) => {
            setMorePanel(null);
            if (result.createdCount > 0) {
              pushUndo({
                label: `Imported ${result.createdCount} open shift${result.createdCount === 1 ? "" : "s"} from demand`,
                createdShiftIds: result.createdShiftIds,
              });
            }
            toast.success(
              result.createdCount > 0
                ? `Demand applied · ${result.createdCount} open shift${result.createdCount === 1 ? "" : "s"} added`
                : "Demand applied · schedule already covers it",
            );
            void loadSchedule();
            void loadAttention();
          }}
        />
      ) : null}
      {morePanel === "autofill" ? (
        <ScheduleAutoFillReview
          proposals={autoFillProposals}
          busy={bulkBusy}
          onClose={() => setMorePanel(null)}
          onApply={(selected) => {
            void runBulk(async () => {
              const restored: ReturnType<typeof snapshotShiftForUndo>[] = [];
              let appliedCount = 0;
              for (const item of selected) {
                if (!item.workerId) continue;
                restored.push(snapshotShiftForUndo(item.shift));
                await patchShift(item.shift, item.workerId);
                appliedCount += 1;
              }
              setMorePanel(null);
              if (appliedCount > 0) {
                pushUndo({
                  label: `Auto-filled ${appliedCount} shift${appliedCount === 1 ? "" : "s"}`,
                  restoredShifts: restored,
                });
              }
              toast.success(
                appliedCount
                  ? `Auto-filled ${appliedCount} shift${appliedCount === 1 ? "" : "s"}.`
                  : "No matching workers were free for those open shifts.",
              );
            });
          }}
        />
      ) : null}
      {morePanel === "clear" ? (
        <ScheduleClearModal
          count={clearTargets.length}
          keepConfirmed={clearKeepConfirmed}
          busy={bulkBusy}
          rangeLabel={rangeLabel}
          onKeepConfirmed={setClearKeepConfirmed}
          onClose={() => setMorePanel(null)}
          onConfirm={() => {
            const targets = clearTargets;
            void runBulk(async () => {
              const response = await screenFetch("/api/admin/scheduling/clear", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  start: startDateStr,
                  end: endDateStr,
                  keepConfirmed: clearKeepConfirmed,
                  shiftIds: targets.map((shift) => shift.id),
                }),
              });
              const payload = (await response.json().catch(() => ({}))) as {
                clearedCount?: number;
                beforeShifts?: ReturnType<typeof snapshotShiftForUndo>[];
                error?: string;
              };
              if (!response.ok) throw new Error(payload.error || "Failed to clear schedule.");
              setMorePanel(null);
              const clearedCount = payload.clearedCount ?? 0;
              if (clearedCount > 0 && Array.isArray(payload.beforeShifts) && payload.beforeShifts.length > 0) {
                pushUndo({
                  label: `Cleared ${clearedCount} assignment${clearedCount === 1 ? "" : "s"}`,
                  restoredShifts: payload.beforeShifts,
                });
              }
              toast.success(`Cleared ${clearedCount} assignment${clearedCount === 1 ? "" : "s"}.`);
            });
          }}
        />
      ) : null}
      {morePanel === "display" ? (
        <ScheduleDisplayOptions
          prefs={displayPrefs}
          isSmb={isSmb}
          onChange={updateDisplayPrefs}
          onClose={() => setMorePanel(null)}
        />
      ) : null}
      {morePanel === "shortcuts" ? <ScheduleShortcutsModal isSmb={isSmb} onClose={() => setMorePanel(null)} /> : null}
      {undoEntry ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 right-5 z-40 flex items-center gap-2.5 rounded-xl border border-[#CBD5E1] bg-[#0F172A] px-3.5 py-2 text-xs font-medium text-white shadow-xl"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden />
          <span className="max-w-[260px] truncate">{undoEntry.label}</span>
          <button
            type="button"
            disabled={undoBusy}
            onClick={() => void handleUndo()}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[color:var(--brand-primary,#BC8B41)] px-2.5 text-[11.5px] font-bold text-white hover:brightness-95 disabled:opacity-50"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden />
            {undoBusy ? "Undoing…" : "Undo"}
          </button>
          <button
            type="button"
            aria-label="Dismiss undo"
            onClick={() => setUndoEntry(null)}
            className="cursor-pointer rounded p-0.5 text-slate-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      ) : null}
      {morePanel === "print" ? (
        <SchedulePrintExportModal
          onClose={() => setMorePanel(null)}
          onPrint={() => {
            setMorePanel(null);
            window.print();
          }}
          onExportCsv={() => {
            setMorePanel(null);
            handleExport();
          }}
        />
      ) : null}
      {morePanel === "preview" ? (
        <ScheduleAppPreviewModal
          isSmb={isSmb}
          employees={employees}
          shifts={coverageShifts}
          offRecords={offRecords}
          availability={availability}
          facilities={facilities}
          clients={clients}
          requiredCredentials={positionRequiredCredentials}
          highlightShiftId={previewHighlightShiftId}
          workerId={previewWorkerId}
          onWorkerChange={setPreviewWorkerId}
          onClose={() => {
            setMorePanel(null);
            setPreviewHighlightShiftId(null);
          }}
        />
      ) : null}
      {morePanel === "eligibility" ? (
        <ScheduleEligibilityConfigModal
          isSmb={isSmb}
          employees={employees}
          clients={clients}
          facilities={facilities}
          positions={positionOptions.map((o) => o.label)}
          qualifications={qualifications}
          requiredCredentials={positionRequiredCredentials}
          onClose={() => setMorePanel(null)}
          onChanged={async () => {
            await loadSchedule();
          }}
        />
      ) : null}
      {postOpenModalShift ? (
        <SchedulePostOpenShiftModal
          shift={postOpenModalShift}
          busy={drawerBusy}
          onClose={() => setPostOpenModalShift(null)}
          onSubmit={handleSaveOpenShiftRules}
        />
      ) : null}
      {notifyModalShift ? (
        <ScheduleNotifyEligibleModal
          shift={notifyModalShift}
          busy={drawerBusy}
          onClose={() => setNotifyModalShift(null)}
          onPreviewAlert={(shift) => {
            setNotifyModalShift(null);
            openAppPreview(shift);
          }}
          onSend={handleSendNotifyEligible}
        />
      ) : null}
      <BulkDeleteConfirmModal
        open={Boolean(confirmModal)}
        title={confirmModal?.title}
        description={confirmModal?.description}
        confirmLabel={confirmModal?.confirmLabel}
        cancelLabel={confirmModal?.cancelLabel}
        busyLabel={confirmModal?.busyLabel}
        tone={confirmModal?.tone}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmModal(null);
        }}
        onConfirm={() => {
          if (!confirmModal || confirmBusy) return;
          const runConfirm = confirmModal.onConfirm;
          setConfirmModal(null);
          setConfirmBusy(true);
          Promise.resolve(runConfirm()).finally(() => setConfirmBusy(false));
        }}
      />
    </div>
  );
}

export default withScreenCache("scheduling", SchedulePageClient, "SchedulePageClient.shifts");
