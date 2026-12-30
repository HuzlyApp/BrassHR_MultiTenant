"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import { type CSSProperties, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowUpDown, Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Plus, Search, Users, X } from "lucide-react";
import toast from "react-hot-toast";
import DashboardPageLoader from "@/app/admin_recruiter/components/DashboardPageLoader";
import { ScheduleAddTimeOffModal } from "@/app/admin_recruiter/scheduling/ScheduleAddTimeOffModal";
import { SchedulingSubNav } from "@/app/admin_recruiter/scheduling/SchedulingSubNav";
import { adminWorkerProfileHref } from "@/app/admin_recruiter/workers/worker-profile-links";
import type { OffRecord } from "@/app/api/admin/scheduling/who-is-off/route";
import { addEasternDays, easternDateString, easternWallClockToDate, formatEastern, startOfEasternDay, startOfEasternWeek } from "@/lib/datetime/eastern";
import { useModulePermission, useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";
import type {
  EmployeeScheduleEmployee,
  EmployeeScheduleShift,
  ScheduleWorkerAvailability,
} from "@/lib/scheduling/employee-schedule";
import { shortShiftRange } from "@/lib/scheduling/schedule-coverage";

type PendingTimeOffRequest = {
  id: string;
  worker_id: string;
  request_type: string;
  status: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  notes: string | null;
  off_type: string | null;
  facility_id: string | null;
  created_at: string;
  worker: { first_name: string | null; last_name: string | null } | null;
};

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAY_DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;
const MAX_WHO_IS_OFF_RANGE_DAYS = 90;

type WhoIsOffRangePreset =
  | "this_week"
  | "last_week"
  | "next_7"
  | "next_14"
  | "next_30"
  | "last_30"
  | "custom";

function parseEasternYmd(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = easternWallClockToDate(year, month, day, 0, 0, 0);
  return easternDateString(parsed) === value ? parsed : null;
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const parsed = parseEasternYmd(ymd);
  if (!parsed) return ymd;
  return easternDateString(addEasternDays(parsed, deltaDays));
}

function inclusiveDateSpanDays(startYmd: string, endYmd: string): number {
  const start = parseEasternYmd(startYmd);
  const end = parseEasternYmd(endYmd);
  if (!start || !end) return 7;
  const diff = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  return Math.max(1, Math.min(MAX_WHO_IS_OFF_RANGE_DAYS, diff));
}

function defaultWeekBounds() {
  const weekStart = startOfEasternWeek(new Date());
  return {
    start: easternDateString(weekStart),
    end: easternDateString(addEasternDays(weekStart, 6)),
  };
}

function offRecordLinks(item: OffRecord, employees: EmployeeScheduleEmployee[]) {
  const employee = employees.find((emp) => emp.profileId === item.workerId || emp.id === item.workerId);
  const profileHref = adminWorkerProfileHref(employee?.profileId || item.workerId);
  const jobId = item.jobId ?? employee?.jobId ?? null;
  const roleLabel = item.jobRole?.trim() ?? "";
  const jobHref = jobId
    ? `/admin_recruiter/jobs/${encodeURIComponent(jobId)}`
    : roleLabel && roleLabel !== "—"
      ? `/admin_recruiter/jobs?q=${encodeURIComponent(roleLabel)}`
      : null;
  return { profileHref, jobHref };
}

function offTypeBadge(type: string) {
  switch (type.toLowerCase()) {
    case "vacation":
      return "bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]";
    case "sick leave":
      return "bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]";
    case "personal leave":
      return "bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]";
    case "training":
      return "bg-[#F0F9FF] text-[#0284C7] border border-[#BAE6FD]";
    default:
      return "bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]";
  }
}

  function WhoIsOffPage() {
  const screenFetch = useScreenFetch();
  // SMB Edition (FSD T1): the employer's own work sites, never client "facilities".
  const edition = useSeededTenantEdition();
  const isSmb = edition === "smb";
  const siteLabel = isSmb ? "Work site" : "Facility";
  const workerPluralLabel = isSmb ? "employees" : "workers";
  const { canEdit } = useModulePermission("scheduling");
  const [addTimeOffOpen, setAddTimeOffOpen] = useState(false);
  const [employees, setEmployees] = useState<EmployeeScheduleEmployee[]>([]);
  const [weekShifts, setWeekShifts] = useState<EmployeeScheduleShift[]>([]);
  const [availability, setAvailability] = useState<ScheduleWorkerAvailability[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingTimeOffRequest[]>([]);
  const [reviewingRequestId, setReviewingRequestId] = useState<string | null>(null);
  const [denyTargetId, setDenyTargetId] = useState<string | null>(null);
  const [denyNotes, setDenyNotes] = useState("");
  const [openReplacementRequestId, setOpenReplacementRequestId] = useState<string | null>(null);
  const [approvedView, setApprovedView] = useState<"grouped" | "table">("grouped");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useScreenLoading(true, "WhoIsOffPage.records");
  const [records, setRecords] = useScreenState<OffRecord[]>("WhoIsOffPage.records", [], true);
  const [totalResults, setTotalResults] = useScreenState("WhoIsOffPage.totalResults", 0, true);
  const [page, setPage] = useScreenState("WhoIsOffPage.page", 1);
  const [pageSize, setPageSize] = useScreenState("WhoIsOffPage.pageSize", 5);
  const [totalPages, setTotalPages] = useScreenState("WhoIsOffPage.totalPages", 1, true);
  const initialWeekBounds = useMemo(() => defaultWeekBounds(), []);
  const [startDate, setStartDate] = useScreenState<string>("WhoIsOffPage.startDate", initialWeekBounds.start);
  const [endDate, setEndDate] = useScreenState<string>("WhoIsOffPage.endDate", initialWeekBounds.end);
  const [rangePreset, setRangePreset] = useScreenState<WhoIsOffRangePreset>("WhoIsOffPage.rangePreset", "this_week");
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const [rangeMenuStyle, setRangeMenuStyle] = useState<CSSProperties>({
    position: "fixed",
    top: 0,
    left: 0,
    visibility: "hidden",
    pointerEvents: "none",
    zIndex: 300,
  });
  const rangeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rangeMenuRef = useRef<HTMLDivElement | null>(null);
  const rangeDialogId = useId();

  // Filters
  const [searchInput, setSearchInput] = useScreenState("WhoIsOffPage.searchInput", "");
  const [appliedSearch, setAppliedSearch] = useScreenState("WhoIsOffPage.appliedSearch", "");
  const [selectedFacility, setSelectedFacility] = useScreenState("WhoIsOffPage.selectedFacility", "all");
  const [selectedOffType, setSelectedOffType] = useScreenState("WhoIsOffPage.selectedOffType", "all");

  // Options
  const [facilities, setFacilities] = useScreenState<Array<{ id: string; name: string }>>("WhoIsOffPage.facilities", [], true);
  const [offTypes, setOffTypes] = useScreenState<string[]>("WhoIsOffPage.offTypes", [
    "Vacation",
    "Sick Leave",
    "Personal Leave",
    "Training",
    "Regular Off",
  ], true);

  const dateRangeText = startDate === endDate
    ? formatEastern(startDate)
    : `${formatEastern(startDate)} - ${formatEastern(endDate)}`;

  const updateRangeMenuPosition = useCallback(() => {
    const trigger = rangeTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = 264;
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    setRangeMenuStyle({
      position: "fixed",
      top: rect.bottom + 4,
      left,
      width,
      visibility: "visible",
      pointerEvents: "auto",
      zIndex: 300,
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

  const applyDateRange = useCallback(
    (nextStart: string, nextEnd: string, nextPreset: WhoIsOffRangePreset) => {
      const parsedStart = parseEasternYmd(nextStart);
      const parsedEnd = parseEasternYmd(nextEnd);
      if (!parsedStart || !parsedEnd) {
        toast.error("Enter a valid start and end date.");
        return;
      }
      const orderedStart = parsedEnd < parsedStart ? nextEnd : nextStart;
      let orderedEnd = parsedEnd < parsedStart ? nextStart : nextEnd;
      if (inclusiveDateSpanDays(orderedStart, orderedEnd) >= MAX_WHO_IS_OFF_RANGE_DAYS) {
        const clampedEnd = shiftYmd(orderedStart, MAX_WHO_IS_OFF_RANGE_DAYS - 1);
        if (orderedEnd > clampedEnd) {
          orderedEnd = clampedEnd;
          toast.error(`Date range limited to ${MAX_WHO_IS_OFF_RANGE_DAYS} days.`);
        }
      }
      setPage(1);
      setStartDate(orderedStart);
      setEndDate(orderedEnd);
      setRangePreset(nextPreset);
      setDraftStart(orderedStart);
      setDraftEnd(orderedEnd);
      setRangeMenuOpen(false);
    },
    [setEndDate, setPage, setRangePreset, setStartDate],
  );

  const applyPresetRange = useCallback(
    (preset: Exclude<WhoIsOffRangePreset, "custom">) => {
      const today = startOfEasternDay(new Date());
      const thisWeekStart = startOfEasternWeek(today);
      if (preset === "this_week") {
        applyDateRange(
          easternDateString(thisWeekStart),
          easternDateString(addEasternDays(thisWeekStart, 6)),
          "this_week",
        );
        return;
      }
      if (preset === "last_week") {
        const prevWeekStart = addEasternDays(thisWeekStart, -7);
        applyDateRange(
          easternDateString(prevWeekStart),
          easternDateString(addEasternDays(prevWeekStart, 6)),
          "last_week",
        );
        return;
      }
      if (preset === "next_7") {
        applyDateRange(easternDateString(today), easternDateString(addEasternDays(today, 6)), "next_7");
        return;
      }
      if (preset === "next_14") {
        applyDateRange(easternDateString(today), easternDateString(addEasternDays(today, 13)), "next_14");
        return;
      }
      if (preset === "next_30") {
        applyDateRange(easternDateString(today), easternDateString(addEasternDays(today, 29)), "next_30");
        return;
      }
      applyDateRange(easternDateString(addEasternDays(today, -29)), easternDateString(today), "last_30");
    },
    [applyDateRange],
  );

  const handleStepRange = useCallback(
    (direction: -1 | 1) => {
      const spanDays = inclusiveDateSpanDays(startDate, endDate);
      const nextStart = shiftYmd(startDate, direction * spanDays);
      const nextEnd = shiftYmd(endDate, direction * spanDays);
      applyDateRange(nextStart, nextEnd, "custom");
    },
    [applyDateRange, endDate, startDate],
  );

  // Sorting
  const [sortField, setSortField] = useScreenState<keyof OffRecord>("WhoIsOffPage.sortField", "name");
  const [sortAsc, setSortAsc] = useScreenState("WhoIsOffPage.sortAsc", true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        start: startDate,
        end: endDate,
      });
      if (appliedSearch) params.set("q", appliedSearch);
      if (selectedFacility && selectedFacility !== "all") params.set("facility", selectedFacility);
      if (selectedOffType && selectedOffType !== "all") params.set("offType", selectedOffType);

      const [offRes, weekRes] = await Promise.all([
        screenFetch(`/api/admin/scheduling/who-is-off?${params.toString()}`),
        screenFetch(`/api/admin/scheduling/week?start=${startDate}&end=${endDate}&scope=full`).catch(() => null),
      ]);
      const data = await offRes.json().catch(() => ({}));
      if (!offRes.ok) {
        setRecords([]);
        setTotalResults(0);
        setTotalPages(1);
      } else {
        setRecords(Array.isArray(data.records) ? data.records : []);
        setTotalResults(typeof data.total === "number" ? data.total : 0);
        setTotalPages(typeof data.totalPages === "number" ? data.totalPages : 1);
        if (Array.isArray(data.facilities)) setFacilities(data.facilities);
        if (Array.isArray(data.offTypes) && data.offTypes.length > 0) setOffTypes(data.offTypes);
      }

      if (Array.isArray(data.pendingRequests)) {
        setPendingRequests(data.pendingRequests);
      } else {
        const reqRes = await screenFetch("/api/v1/worker-requests?type=time_off&status=pending&limit=50").catch(() => null);
        if (reqRes?.ok) {
          const reqData = (await reqRes.json().catch(() => ({}))) as { requests?: PendingTimeOffRequest[] };
          setPendingRequests(Array.isArray(reqData.requests) ? reqData.requests : []);
        } else {
          setPendingRequests([]);
        }
      }

      if (weekRes?.ok) {
        const weekData = (await weekRes.json().catch(() => ({}))) as {
          employees?: EmployeeScheduleEmployee[];
          shifts?: EmployeeScheduleShift[];
          availability?: ScheduleWorkerAvailability[];
        };
        setEmployees(Array.isArray(weekData.employees) ? weekData.employees : []);
        setWeekShifts(Array.isArray(weekData.shifts) ? weekData.shifts : []);
        setAvailability(Array.isArray(weekData.availability) ? weekData.availability : []);
      }
    } catch {
      setRecords([]);
      setTotalResults(0);
      setTotalPages(1);
      setPendingRequests([]);
    } finally {
      setLoading(false);
    }
  }, [setLoading, page, pageSize, startDate, endDate, appliedSearch, selectedFacility, selectedOffType, screenFetch, setRecords, setTotalResults, setTotalPages, setFacilities, setOffTypes]);
  useScreenRefresh(loadData);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openAddTimeOff = async () => {
    setAddTimeOffOpen(true);
    if (employees.length > 0) return;
    try {
      const res = await screenFetch(`/api/admin/scheduling/week?start=${startDate}&end=${endDate}&scope=workers`);
      const data = (await res.json().catch(() => ({}))) as { employees?: EmployeeScheduleEmployee[] };
      if (res.ok && Array.isArray(data.employees)) {
        setEmployees(data.employees);
      }
    } catch {
      // Handled gracefully by empty state inside modal
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleSort = (field: keyof OffRecord) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const handleReviewRequest = async (req: PendingTimeOffRequest, decision: "approved" | "rejected", notes?: string) => {
    setReviewingRequestId(req.id);
    try {
      const endpoint = decision === "approved" ? "approve" : "reject";
      const res = await screenFetch(`/api/v1/worker-requests/${encodeURIComponent(req.id)}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(notes?.trim() ? { notes: notes.trim() } : {}),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || `Failed to ${decision === "approved" ? "approve" : "deny"} request.`);
      }
      const workerName = `${req.worker?.first_name ?? ""} ${req.worker?.last_name ?? ""}`.trim() || "Worker";
      toast.success(
        decision === "approved"
          ? `Approved time off for ${workerName}`
          : `Denied time off for ${workerName}`,
      );
      setDenyTargetId(null);
      setDenyNotes("");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to review time-off request.");
    } finally {
      setReviewingRequestId(null);
    }
  };

  const availabilityRows = useMemo(() => {
    return availability
      .map((entry) => {
        const employee = employees.find((item) => item.id === entry.workerId || item.profileId === entry.workerId);
        const offWeekdays: string[] = [];
        const limitedWeekdays: string[] = [];
        for (const weekday of WEEKDAY_DISPLAY_ORDER) {
          const day = entry.days.find((item) => item.weekday === weekday);
          if (!day) continue;
          const activeCount = [day.morning, day.afternoon, day.evening, day.overnight].filter(Boolean).length;
          if (activeCount === 0) {
            offWeekdays.push(WEEKDAY_NAMES[weekday]);
          } else if (activeCount < 4) {
            limitedWeekdays.push(WEEKDAY_NAMES[weekday]);
          }
        }
        const unavailableDates = entry.unavailableDateNotes?.length
          ? entry.unavailableDateNotes
          : entry.unavailableDates.map((date) => ({ date, note: null }));
        const hasConstraints =
          offWeekdays.length > 0 ||
          limitedWeekdays.length > 0 ||
          unavailableDates.length > 0 ||
          (entry.maxHoursPerWeek > 0 && entry.maxHoursPerWeek !== 40);
        if (!hasConstraints) return null;
        return {
          workerId: entry.workerId,
          name: employee?.name ?? "Worker",
          jobRole: employee?.jobRole ?? "—",
          location: employee?.location ?? "—",
          maxHoursPerWeek: entry.maxHoursPerWeek,
          offWeekdays,
          limitedWeekdays,
          unavailableDates,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);
  }, [availability, employees]);

  const sortedRecords = useMemo(() => {
    return [...records].sort((a, b) => {
      const valA = a[sortField];
      const valB = b[sortField];
      if (valA == null) return 1;
      if (valB == null) return -1;
      if (typeof valA === "number" && typeof valB === "number") {
        return sortAsc ? valA - valB : valB - valA;
      }
      return sortAsc
        ? String(valA).localeCompare(String(valB))
        : String(valB).localeCompare(String(valA));
    });
  }, [records, sortField, sortAsc]);

  const groupedApprovedRecords = useMemo(() => {
    const groups = new Map<string, OffRecord[]>();
    for (const item of sortedRecords) {
      const employee = employees.find((emp) => emp.profileId === item.workerId || emp.id === item.workerId);
      const locName =
        item.facility && item.facility !== "—"
          ? item.facility
          : "";
      const cliName = !isSmb
        ? item.clientName?.trim() || employee?.client?.trim() || ""
        : "";
      const groupLabel =
        cliName && locName
          ? `${cliName} › ${locName}`
          : locName || cliName || "No current assignment";
      const list = groups.get(groupLabel);
      if (list) list.push(item);
      else groups.set(groupLabel, [item]);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [employees, isSmb, sortedRecords]);

  const filterControlClassName =
    "h-[30px] cursor-pointer appearance-none rounded-[8px] border border-[#CBD5E1] bg-white pl-2.5 pr-7 text-[10px] leading-[15px] text-[#0F172A] outline-none transition hover:border-[#94A3B8] focus-visible:border-[color:var(--brand-primary,#012352)]";

  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-6 md:px-8">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-8 tracking-tight text-[#0F172A]">
            Who is off
          </h1>
          <p className="mt-1 text-xs leading-4 text-[#6B7280]">
            View employees who are off during the selected date range.
          </p>
        </div>

        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
          {canEdit ? (
            <button
              type="button"
              onClick={() => void openAddTimeOff()}
              className="inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1 rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3 text-[11px] font-semibold text-white shadow-xs transition hover:brightness-95"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add time off
            </button>
          ) : null}
          <button
            type="button"
            className="inline-flex h-[30px] w-8 cursor-pointer items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white text-[#64748B] transition hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            aria-label="Previous range"
            onClick={() => handleStepRange(-1)}
          >
            <ChevronLeft className="h-3 w-3" />
          </button>
          <button
            ref={rangeTriggerRef}
            type="button"
            aria-label="Select date range"
            aria-haspopup="dialog"
            aria-expanded={rangeMenuOpen}
            aria-controls={rangeDialogId}
            onClick={() => {
              setDraftStart(startDate);
              setDraftEnd(endDate);
              setRangeMenuOpen((open) => !open);
            }}
            className="inline-flex h-[30px] min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[8px] border border-[#CBD5E1] bg-white px-2.5 text-[10px] leading-[15px] text-[#0F172A] transition hover:border-[#94A3B8] hover:bg-[#F8FAFC] sm:min-w-[160px] sm:flex-none"
          >
            <Calendar className="h-3 w-3 shrink-0 text-[#94A3B8]" aria-hidden />
            <span className="truncate">{dateRangeText}</span>
            <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-[#64748B]" aria-hidden />
          </button>
          <button
            type="button"
            className="inline-flex h-[30px] w-8 cursor-pointer items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white text-[#64748B] transition hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            aria-label="Next range"
            onClick={() => handleStepRange(1)}
          >
            <ChevronRight className="h-3 w-3" />
          </button>

          {rangeMenuOpen && typeof document !== "undefined"
            ? createPortal(
                <div
                  ref={rangeMenuRef}
                  id={rangeDialogId}
                  role="dialog"
                  aria-label="Date range options"
                  style={rangeMenuStyle}
                  className="rounded-[10px] border border-[#CBD5E1] bg-white p-2.5 shadow-lg"
                >
                  <div className="space-y-0.5">
                    {(
                      [
                        { id: "this_week", label: "This week (7 days)" },
                        { id: "last_week", label: "Last week (7 days)" },
                        { id: "next_7", label: "Next 7 days" },
                        { id: "next_14", label: "Next 14 days" },
                        { id: "next_30", label: "Next 30 days" },
                        { id: "last_30", label: "Last 30 days" },
                      ] as const
                    ).map((preset) => {
                      const active = rangePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyPresetRange(preset.id)}
                          className={`flex w-full cursor-pointer items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[11px] transition ${
                            active
                              ? "border border-[color:var(--brand-primary,#BC8B41)] bg-[#FFFBF2] font-semibold text-[#0F172A]"
                              : "border border-transparent text-[#0F172A] hover:bg-[#F8FAFC]"
                          }`}
                        >
                          <span>{preset.label}</span>
                          {active ? <Check className="h-3.5 w-3.5 text-[color:var(--brand-primary,#BC8B41)]" aria-hidden /> : null}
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
                          aria-label="Range start date"
                          value={draftStart}
                          onChange={(event) => setDraftStart(event.target.value)}
                          className="h-[30px] w-full cursor-pointer rounded-[8px] border border-[#CBD5E1] px-2 text-[10px] text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block px-0.5 text-[10px] text-[#64748B]">End</span>
                        <input
                          type="date"
                          aria-label="Range end date"
                          value={draftEnd}
                          onChange={(event) => setDraftEnd(event.target.value)}
                          className="h-[30px] w-full cursor-pointer rounded-[8px] border border-[#CBD5E1] px-2 text-[10px] text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => applyDateRange(draftStart, draftEnd, "custom")}
                      className="mt-2 inline-flex h-[30px] w-full cursor-pointer items-center justify-center rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] text-[11px] font-semibold text-white transition hover:brightness-95"
                    >
                      Apply range
                    </button>
                    <p className="mt-1.5 px-0.5 text-[10px] text-[#94A3B8]">
                      Up to {MAX_WHO_IS_OFF_RANGE_DAYS} days.
                    </p>
                  </div>
                </div>,
                document.body,
              )
            : null}
        </div>
      </div>

      <div className="mb-4">
        <Suspense fallback={null}>
          <SchedulingSubNav />
        </Suspense>
      </div>

      <div className="mb-5 rounded-[12px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Time-off requests</h2>
            <p className="text-xs text-[#64748B]">
              Pending worker requests with schedule coverage impact for the selected week.
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              pendingRequests.length > 0
                ? "bg-[#FEF3C7] text-[#B45309]"
                : "bg-[#F1F5F9] text-[#64748B]"
            }`}
          >
            {pendingRequests.length} pending
          </span>
        </div>

        {pendingRequests.length === 0 ? (
          <p className="px-5 py-5 text-xs text-[#64748B]">No pending time-off requests.</p>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {pendingRequests.map((req) => {
              const matchedEmployee = employees.find(
                (emp) => emp.profileId === req.worker_id || emp.id === req.worker_id,
              );
              const workerName =
                matchedEmployee?.name ||
                `${req.worker?.first_name ?? ""} ${req.worker?.last_name ?? ""}`.trim() ||
                "Worker";
              const conflictingShifts = weekShifts.filter(
                (shift) =>
                  (shift.workerId === matchedEmployee?.id || shift.workerId === req.worker_id) &&
                  shift.workDate >= req.start_date &&
                  shift.workDate <= req.end_date &&
                  (shift.status === "confirmed" || shift.status === "unconfirmed"),
              );
              const busyDates = new Set(req.start_date === req.end_date ? [req.start_date] : conflictingShifts.map((s) => s.workDate));
              const replacementCandidates = employees
                .filter((emp) => {
                  if (emp.id === matchedEmployee?.id || emp.profileId === req.worker_id) return false;
                  if (matchedEmployee?.jobRole && emp.jobRole && emp.jobRole !== matchedEmployee.jobRole) return false;
                  const hasBusyShift = weekShifts.some(
                    (shift) =>
                      shift.workerId === emp.id &&
                      busyDates.has(shift.workDate) &&
                      (shift.status === "confirmed" || shift.status === "unconfirmed"),
                  );
                  return !hasBusyShift;
                })
                .slice(0, 3);
              const offLabel = req.off_type ?? "Personal Leave";
              const dateRangeLabel =
                req.end_date && req.end_date !== req.start_date
                  ? `${formatEastern(req.start_date)} – ${formatEastern(req.end_date)}`
                  : formatEastern(req.start_date);
              const isBusy = reviewingRequestId === req.id;

              return (
                <div key={req.id} className="space-y-2.5 px-5 py-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#0F172A]">{workerName}</span>
                        {matchedEmployee?.jobRole ? (
                          <span className="text-xs text-[#64748B]">{matchedEmployee.jobRole}</span>
                        ) : null}
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-none ${offTypeBadge(
                            offLabel,
                          )}`}
                        >
                          {offLabel}
                        </span>
                        <span className="text-xs font-medium text-[#334155]">{dateRangeLabel}</span>
                      </div>
                      {req.reason || req.notes ? (
                        <p className="text-xs text-[#475569]">
                          {[req.reason, req.notes].filter(Boolean).join(" · ")}
                        </p>
                      ) : null}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {conflictingShifts.length > 0 ? (
                          <>
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">
                              <Clock className="h-3 w-3" aria-hidden />
                              Affects {conflictingShifts.length} assigned shift
                              {conflictingShifts.length === 1 ? "" : "s"}
                            </span>
                            <span className="text-xs text-[#64748B]">
                              {conflictingShifts
                                .slice(0, 2)
                                .map((s) => `${formatEastern(s.workDate)} ${shortShiftRange(s.startTime, s.endTime)}`)
                                .join(", ")}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenReplacementRequestId((cur) => (cur === req.id ? null : req.id))
                              }
                              className="cursor-pointer text-xs font-semibold text-[#012352] underline-offset-2 hover:underline"
                            >
                              {openReplacementRequestId === req.id ? "Hide replacements" : "Suggest replacements"}
                            </button>
                          </>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                            No assigned shift conflicts in selected week
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {canEdit ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleReviewRequest(req, "approved")}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[#059669] px-3 text-xs font-semibold text-white transition hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setDenyTargetId((cur) => (cur === req.id ? null : req.id));
                              setDenyNotes("");
                            }}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] px-3 text-xs font-semibold text-[#DC2626] transition hover:bg-[#FEE2E2] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden />
                            Deny
                          </button>
                        </>
                      ) : (
                        <span className="rounded-md bg-[#F1F5F9] px-2.5 py-1 text-xs font-medium text-[#64748B]">
                          Pending · read-only
                        </span>
                      )}
                    </div>
                  </div>

                  {openReplacementRequestId === req.id ? (
                    <div className="rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#334155]">
                      <span className="font-semibold text-[#0F172A]">Suggested free replacements: </span>
                      {replacementCandidates.length > 0
                        ? replacementCandidates.map((emp) => emp.name).join(", ")
                        : "No available same-role replacements in this range."}
                    </div>
                  ) : null}

                  {denyTargetId === req.id ? (
                    <div className="flex flex-col gap-2 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2]/60 p-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={denyNotes}
                        onChange={(e) => setDenyNotes(e.target.value)}
                        placeholder="Denial reason (optional)"
                        className="h-8 flex-1 rounded-[8px] border border-[#CBD5E1] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus-visible:border-[#012352]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReviewRequest(req, "rejected", denyNotes)}
                          className="h-8 cursor-pointer rounded-[8px] bg-[#DC2626] px-3 text-xs font-semibold text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
                        >
                          Confirm deny
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setDenyTargetId(null);
                            setDenyNotes("");
                          }}
                          className="h-8 cursor-pointer rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
        <form
          onSubmit={handleSearchSubmit}
          className="flex w-full min-w-0 flex-col gap-2 sm:max-w-[340px] sm:flex-row sm:items-center sm:gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              placeholder={isSmb ? "Search employee..." : "Search worker..."}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-[30px] w-full rounded-[8px] border border-[#CBD5E1] bg-white pl-8 pr-2.5 text-[10px] leading-[15px] text-[#0F172A] outline-none transition hover:border-[#94A3B8] placeholder:text-[#94A3B8] focus-visible:border-[color:var(--brand-primary,#012352)] focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-primary,#012352)_16%,transparent)]"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-[30px] w-full shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[color:var(--brand-secondary,#012352)] px-3 text-[10px] font-semibold leading-[15px] text-white transition hover:brightness-95 sm:w-auto"
          >
            Search
          </button>
        </form>

        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:flex-none">
            <select
              value={selectedFacility}
              onChange={(e) => {
                setSelectedFacility(e.target.value);
                setPage(1);
              }}
              aria-label={`Filter by ${siteLabel.toLowerCase()}`}
              className={`${filterControlClassName} w-full sm:w-auto`}
            >
              <option value="all">{siteLabel === "Facility" ? "All Facilities" : "All work sites"}</option>
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden
            />
          </div>

          <div className="relative min-w-0 flex-1 sm:flex-none">
            <select
              value={selectedOffType}
              onChange={(e) => {
                setSelectedOffType(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by off type"
              className={`${filterControlClassName} w-full sm:w-auto`}
            >
              <option value="all">All Off types</option>
              {offTypes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden
            />
          </div>
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-[12px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-5 py-3.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-sm font-semibold text-[#0F172A]">Approved time off</h2>
            <span className="text-xs text-[#64748B]">
              {isSmb ? `grouped by ${siteLabel}` : `grouped by Client › ${siteLabel}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-[8px] border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                aria-pressed={approvedView === "grouped"}
                onClick={() => setApprovedView("grouped")}
                className={`cursor-pointer rounded-[6px] px-2.5 py-1 transition ${
                  approvedView === "grouped"
                    ? "bg-white font-semibold text-[#0F172A] shadow-2xs"
                    : "text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                Grouped
              </button>
              <button
                type="button"
                aria-pressed={approvedView === "table"}
                onClick={() => setApprovedView("table")}
                className={`cursor-pointer rounded-[6px] px-2.5 py-1 transition ${
                  approvedView === "table"
                    ? "bg-white font-semibold text-[#0F172A] shadow-2xs"
                    : "text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                Table
              </button>
            </div>
            <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-xs font-semibold text-[#475569]">
              {totalResults} total
            </span>
          </div>
        </div>

        {approvedView === "grouped" ? (
          <div className="divide-y divide-[#F1F5F9]">
            {loading ? (
              <div className="py-12">
                <DashboardPageLoader />
              </div>
            ) : groupedApprovedRecords.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-[#64748B]">
                No employees are off during this date range.
              </p>
            ) : (
              groupedApprovedRecords.map(([groupLabel, groupItems]) => {
                const isCollapsed = collapsedGroups[groupLabel] === true;
                return (
                  <div key={groupLabel} className="bg-white">
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={() =>
                        setCollapsedGroups((cur) => ({ ...cur, [groupLabel]: !cur[groupLabel] }))
                      }
                      className="flex w-full cursor-pointer items-center justify-between gap-3 bg-[#F8FAFC]/70 px-5 py-3 text-left transition hover:bg-[#F1F5F9]/70"
                    >
                      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#0F172A]">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden />
                        )}
                        <span className="truncate">{groupLabel}</span>
                      </span>
                      <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[#E2E8F0]/70 px-2 text-xs font-semibold text-[#334155]">
                        {groupItems.length}
                      </span>
                    </button>

                    {!isCollapsed ? (
                      <div className="divide-y divide-[#F1F5F9] pl-6">
                        {groupItems.map((item) => {
                          const { profileHref, jobHref } = offRecordLinks(item, employees);
                          const dateLabel =
                            item.endDate && item.endDate !== item.startDate
                              ? `${formatEastern(item.startDate)} – ${formatEastern(item.endDate)}`
                              : formatEastern(item.startDate);
                          const timeWindow =
                            item.allDay === false && item.startTime && item.endTime
                              ? shortShiftRange(item.startTime, item.endTime)
                              : item.allDay === false
                                ? "part of day"
                                : null;

                          return (
                            <div
                              key={`grp-${item.id}`}
                              className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <Link
                                  href={profileHref}
                                  className="text-sm font-semibold text-[#0F172A] hover:text-[color:var(--brand-secondary,#012352)] hover:underline"
                                >
                                  {item.name}
                                </Link>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#64748B]">
                                  {item.departmentName ? (
                                    <>
                                      <span>{item.departmentName}</span>
                                      <span aria-hidden>·</span>
                                    </>
                                  ) : null}
                                  {jobHref ? (
                                    <Link
                                      href={jobHref}
                                      className="font-medium text-[#334155] hover:text-[color:var(--brand-primary,#C59B27)] hover:underline"
                                    >
                                      {item.jobRole}
                                    </Link>
                                  ) : (
                                    <span>{item.jobRole}</span>
                                  )}
                                  <span aria-hidden>·</span>
                                  <span>{item.offType}</span>
                                  <span aria-hidden>·</span>
                                  <span>{dateLabel}</span>
                                  {timeWindow ? (
                                    <>
                                      <span aria-hidden>·</span>
                                      <span>{timeWindow}</span>
                                    </>
                                  ) : null}
                                  {item.notes ? (
                                    <>
                                      <span aria-hidden>·</span>
                                      <span>{item.notes}</span>
                                    </>
                                  ) : null}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span
                                  className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-none ${offTypeBadge(
                                    item.offType,
                                  )}`}
                                >
                                  {item.offType}
                                </span>
                                <span className="rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#059669]">
                                  Approved
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <>
        {/* Mobile cards — desktop table unchanged below */}
        <div className="divide-y divide-[#F1F5F9] md:hidden">
          {loading ? (
            <div className="py-12">
              <DashboardPageLoader />
            </div>
          ) : sortedRecords.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-[#64748B]">
              No employees are off during this date range.
            </p>
          ) : (
            sortedRecords.map((item) => {
              const { profileHref, jobHref } = offRecordLinks(item, employees);
              return (
              <article key={`mobile-${item.id}`} className="space-y-2 px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[#0F172A]">
                      <Link
                        href={profileHref}
                        className="hover:text-[color:var(--brand-secondary,#012352)] hover:underline"
                      >
                        {item.name}
                      </Link>
                    </h3>
                    <p className="mt-0.5 truncate text-xs text-[#475569]">
                      {jobHref ? (
                        <Link
                          href={jobHref}
                          className="hover:text-[color:var(--brand-primary,#C59B27)] hover:underline"
                        >
                          {item.jobRole}
                        </Link>
                      ) : (
                        item.jobRole
                      )}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-md px-2.5 py-1 text-xs font-semibold leading-none ${offTypeBadge(
                      item.offType
                    )}`}
                  >
                    {item.offType}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[#94A3B8]">{siteLabel}</dt>
                    <dd className="font-medium text-[#334155]">{item.facility}</dd>
                  </div>
                  <div>
                    <dt className="text-[#94A3B8]">Days</dt>
                    <dd className="font-medium text-[#0F172A]">{item.days}</dd>
                  </div>
                  <div>
                    <dt className="text-[#94A3B8]">Start</dt>
                    <dd className="font-medium text-[#334155]">
                      {formatEastern(item.startDate)}
                      {item.allDay === false && item.startTime && item.endTime
                        ? ` (${shortShiftRange(item.startTime, item.endTime)})`
                        : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#94A3B8]">End</dt>
                    <dd className="font-medium text-[#334155]">{formatEastern(item.endDate)}</dd>
                  </div>
                </dl>
              </article>
              );
            })
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[850px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]">
                <th
                  onClick={() => handleSort("name")}
                  className="cursor-pointer px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Name</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("jobRole")}
                  className="cursor-pointer px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Job Role</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th className="px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  {siteLabel}
                </th>
                <th
                  onClick={() => handleSort("offType")}
                  className="cursor-pointer px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Off Type</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("startDate")}
                  className="cursor-pointer px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Start Date</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("endDate")}
                  className="cursor-pointer px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center gap-1.5">
                    <span>End Date</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
                <th
                  onClick={() => handleSort("days")}
                  className="cursor-pointer px-5 py-3.5 text-right text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Days</span>
                    <ArrowUpDown className="h-3 w-3 text-[#94A3B8]" />
                  </div>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[#F1F5F9]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <DashboardPageLoader />
                  </td>
                </tr>
              ) : sortedRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-[#64748B]">
                    No employees are off during this date range.
                  </td>
                </tr>
              ) : (
                sortedRecords.map((item) => {
                  const { profileHref, jobHref } = offRecordLinks(item, employees);
                  return (
                  <tr key={item.id} className="transition-colors hover:bg-[#F8FAFC]/70">
                    <td className="px-5 py-4 font-semibold text-sm text-[#0F172A]">
                      <Link
                        href={profileHref}
                        className="hover:text-[color:var(--brand-secondary,#012352)] hover:underline"
                      >
                        {item.name}
                      </Link>
                    </td>
                    <td className="px-5 py-4 text-sm text-[#334155]">
                      {jobHref ? (
                        <Link
                          href={jobHref}
                          className="font-medium text-[#0F172A] hover:text-[color:var(--brand-primary,#C59B27)] hover:underline"
                        >
                          {item.jobRole}
                        </Link>
                      ) : (
                        item.jobRole
                      )}
                    </td>
                    <td className="px-5 py-4 text-sm text-[#475569]">{item.facility}</td>
                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold leading-none ${offTypeBadge(
                          item.offType
                        )}`}
                      >
                        {item.offType}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-sm text-[#334155]">
                      {formatEastern(item.startDate)}
                      {item.allDay === false && item.startTime && item.endTime ? (
                        <span className="ml-1.5 text-xs text-[#64748B]">
                          ({shortShiftRange(item.startTime, item.endTime)})
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-4 text-sm text-[#334155]">{formatEastern(item.endDate)}</td>
                    <td className="px-5 py-4 text-right font-medium text-sm text-[#0F172A]">
                      {item.days}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
          </>
        )}

        {/* Pagination Footer */}
        <div className="flex flex-col gap-4 border-t border-[#E2E8F0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[#64748B]">
            Showing <span className="font-semibold text-[#0F172A]">{sortedRecords.length}</span> of{" "}
            <span className="font-semibold text-[#0F172A]">{totalResults}</span> results
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Show N dropdown */}
            <div className="flex items-center gap-2.5 text-xs text-[#64748B]">
              <span className="whitespace-nowrap">Show</span>
              <div className="relative">
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="Rows per page"
                  className="h-8 cursor-pointer appearance-none rounded-[8px] border border-[#CBD5E1] bg-white py-0 pl-3 pr-8 text-xs font-semibold text-[#0F172A] outline-none transition hover:border-[#94A3B8] focus-visible:border-[color:var(--brand-secondary,#012352)] focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_16%,transparent)]"
                >
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
                <ChevronDown
                  className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                  aria-hidden
                />
              </div>
            </div>

            {/* Pagination Controls */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="rounded-[8px] border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-medium text-[#475569] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              <button
                type="button"
                onClick={() => setPage(1)}
                className={`h-8 w-8 rounded-[8px] text-xs font-semibold transition ${
                  page === 1
                    ? "bg-[color:var(--brand-secondary,#012352)] text-white"
                    : "border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                }`}
              >
                1
              </button>

              {totalPages > 1 ? (
                <button
                  type="button"
                  onClick={() => setPage(2)}
                  className={`h-8 w-8 rounded-[8px] text-xs font-semibold transition ${
                    page === 2
                      ? "bg-[color:var(--brand-secondary,#012352)] text-white"
                      : "border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                  }`}
                >
                  2
                </button>
              ) : null}

              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="rounded-[8px] border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-medium text-[#475569] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 w-full overflow-hidden rounded-[12px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#64748B]" aria-hidden />
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Availability set by {workerPluralLabel}
              </h2>
              <p className="text-xs text-[#64748B]">
                Recurring weekly off-days, partial window restrictions, and unavailable dates.
              </p>
            </div>
          </div>
          <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-xs font-semibold text-[#475569]">
            {availabilityRows.length}
          </span>
        </div>

        {availabilityRows.length === 0 ? (
          <p className="px-5 py-5 text-xs text-[#64748B]">
            {isSmb
              ? "No employee availability preferences saved yet."
              : "No worker availability preferences saved yet."}
          </p>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {availabilityRows.map((row) => (
              <div
                key={row.workerId}
                className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0F172A]">{row.name}</p>
                  <p className="text-xs text-[#64748B]">
                    {row.jobRole} · {row.location}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {row.offWeekdays.length > 0 ? (
                    <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 font-medium text-[#334155]">
                      Unavailable: {row.offWeekdays.join(", ")}
                    </span>
                  ) : null}
                  {row.limitedWeekdays.length > 0 ? (
                    <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 font-medium text-[#92400E]">
                      Partial hours: {row.limitedWeekdays.join(", ")}
                    </span>
                  ) : null}
                  {row.unavailableDates.length > 0 ? (
                    <span className="rounded-md bg-[#FEF2F2] px-2 py-0.5 font-medium text-[#B91C1C]">
                      Off dates:{" "}
                      {row.unavailableDates
                        .map((item) =>
                          item.note ? `${formatEastern(item.date)} (${item.note})` : formatEastern(item.date),
                        )
                        .join(", ")}
                    </span>
                  ) : null}
                  {row.maxHoursPerWeek > 0 && row.maxHoursPerWeek !== 40 ? (
                    <span className="rounded-md border border-[#E2E8F0] px-2 py-0.5 font-medium text-[#475569]">
                      Max {row.maxHoursPerWeek}h/wk
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {addTimeOffOpen ? (
        <ScheduleAddTimeOffModal
          employees={employees}
          isSmb={isSmb}
          initialDate={startDate}
          onClose={() => setAddTimeOffOpen(false)}
          onSaved={(result) => {
            setAddTimeOffOpen(false);
            const suffix = result.releasedCount
              ? ` · ${result.releasedCount} shift${result.releasedCount === 1 ? "" : "s"} released`
              : "";
            toast.success(`Time off added for ${result.workerName}${suffix}`);
            void loadData();
          }}
        />
      ) : null}
    </div>
  );
}


export default withScreenCache("scheduling", WhoIsOffPage, "WhoIsOffPage.records");
