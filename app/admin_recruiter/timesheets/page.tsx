"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Users,
  Clock,
  AlertCircle,
  TrendingUp,
  MoreVertical,
  X,
  CheckCircle2,
  FileText,
} from "lucide-react";
import toast from "react-hot-toast";
import DashboardPageLoader from "@/app/admin_recruiter/components/DashboardPageLoader";
import type { TimesheetRow, TimesheetMetrics, DayDetail } from "@/app/api/admin/timesheets/route";
import { useModulePermission, useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";
import { editionTerms } from "@/lib/tenant/edition-terminology";
import { staffFetchInit } from "@/lib/staff-auth-headers";
import { addEasternDays, easternDateString, easternWeekdayIndex, formatEastern } from "@/lib/datetime/eastern";

function toIsoDate(date: Date): string {
  return easternDateString(date);
}

function statusBadge(status: string) {
  switch (status.toLowerCase()) {
    case "complete":
      return "bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0]";
    case "incomplete":
      return "bg-[#FEE2E2] text-[#DC2626] border border-[#FECDD3]";
    case "with ot":
      return "bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]";
    default:
      return "bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0]";
  }
}

  function TimesheetsPage() {
  const screenFetch = useScreenFetch();
  const { canEdit } = useModulePermission("scheduling");
  const terms = editionTerms(useSeededTenantEdition());
  const approvingRef = useRef(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [loading, setLoading] = useScreenLoading(true, "TimesheetsPage.rows");
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadRequestRef = useRef<AbortController | null>(null);
  const [rows, setRows] = useScreenState<TimesheetRow[]>("TimesheetsPage.rows", [], true);
  const [totalResults, setTotalResults] = useScreenState("TimesheetsPage.totalResults", 0, true);
  const [page, setPage] = useScreenState("TimesheetsPage.page", 1);
  const [pageSize, setPageSize] = useScreenState("TimesheetsPage.pageSize", 5);
  const [totalPages, setTotalPages] = useScreenState("TimesheetsPage.totalPages", 1, true);

  // Filters
  const [searchInput, setSearchInput] = useScreenState("TimesheetsPage.searchInput", "");
  const [appliedSearch, setAppliedSearch] = useScreenState("TimesheetsPage.appliedSearch", "");
  const [selectedFacility, setSelectedFacility] = useScreenState("TimesheetsPage.selectedFacility", "all");
  const [selectedDepartment, setSelectedDepartment] = useScreenState("TimesheetsPage.selectedDepartment", "all");
  const [selectedJobTitle, setSelectedJobTitle] = useScreenState("TimesheetsPage.selectedJobTitle", "all");

  // Filter options
  const [facilities, setFacilities] = useScreenState<string[]>("TimesheetsPage.facilities", [], true);
  const [departments, setDepartments] = useScreenState<string[]>("TimesheetsPage.departments", [], true);
  const [jobTitles, setJobTitles] = useScreenState<string[]>("TimesheetsPage.jobTitles", [], true);

  // Metrics
  const [metrics, setMetrics] = useScreenState<TimesheetMetrics>("TimesheetsPage.metrics", {
    totalHours: "0h",
    employees: 0,
    withOvertime: 0,
    incomplete: 0,
  }, true);

  // Week navigation
  const [weekOffset, setWeekOffset] = useScreenState("TimesheetsPage.weekOffset", 0);
  const weekDates = useMemo(() => {
    const today = new Date();
    const weekday = easternWeekdayIndex(today);
    const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
    const baseMon = addEasternDays(today, mondayOffset + weekOffset * 7);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addEasternDays(baseMon, i);
      const dayName = formatEastern(d, { weekday: "short" }).toUpperCase();
      const monthDay = formatEastern(d, { month: "short", day: "numeric" });
      days.push({ dayName, monthDay, fullDate: d });
    }
    return days;
  }, [weekOffset]);

  const dateRangeLabel = useMemo(() => {
    if (weekDates.length < 7) return "";
    const start = weekDates[0].monthDay;
    const end = weekDates[6].monthDay;
    const year = toIsoDate(weekDates[6].fullDate).slice(0, 4);
    return `${start} - ${end}, ${year}`;
  }, [weekDates]);

  // Sorting
  const [sortField, setSortField] = useScreenState<keyof TimesheetRow>("TimesheetsPage.sortField", "name");
  const [sortAsc, setSortAsc] = useScreenState("TimesheetsPage.sortAsc", true);

  // Detail Modal / Row selection
  const [selectedTimesheet, setSelectedTimesheet] = useState<TimesheetRow | null>(null);
  const [rejectionNotes, setRejectionNotes] = useState("");
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    loadRequestRef.current?.abort();
    const controller = new AbortController();
    loadRequestRef.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        start: toIsoDate(weekDates[0].fullDate),
        end: toIsoDate(weekDates[6].fullDate),
      });
      if (appliedSearch) params.set("q", appliedSearch);
      if (selectedFacility && selectedFacility !== "all") params.set("facility", selectedFacility);
      if (selectedDepartment && selectedDepartment !== "all") params.set("department", selectedDepartment);
      if (selectedJobTitle && selectedJobTitle !== "all") params.set("jobTitle", selectedJobTitle);

      const res = await screenFetch(`/api/admin/timesheets?${params.toString()}`, {
        ...(await staffFetchInit()), cache: "no-store",
        signal,
      });
      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (signal.aborted) throw new Error("Timesheets took too long to load. Please try again.");
      if (res.ok) {
        setRows(data.timesheets ?? []);
        setTotalResults(data.total ?? 0);
        setTotalPages(data.totalPages ?? 1);
        if (data.metrics) setMetrics(data.metrics);
        setFacilities(data.filterOptions?.facilities ?? []);
        setDepartments(data.filterOptions?.departments ?? []);
        setJobTitles(data.filterOptions?.jobTitles ?? []);
      } else {
        throw new Error(typeof data.error === "string" ? data.error : "Could not load timesheets. Please try again.");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setRows([]);
      setTotalResults(0);
      setLoadError(signal.aborted ? "Timesheets took too long to load. Please try again." :
        error instanceof Error ? error.message : "Could not load timesheets. Please try again.");
    } finally {
      if (loadRequestRef.current === controller) setLoading(false);
    }
  }, [setLoading, page, pageSize, weekDates, appliedSearch, selectedFacility, selectedDepartment, selectedJobTitle, screenFetch, setRows, setTotalResults, setTotalPages, setMetrics, setFacilities, setDepartments, setJobTitles]);
  useScreenRefresh(loadData);

  const refreshRef = useRef(loadData);
  useEffect(() => {
    refreshRef.current = loadData;
    void loadData();
    return () => loadRequestRef.current?.abort();
  }, [loadData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  };

  const handleSort = (field: keyof TimesheetRow) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  // Client-side sort on loaded rows
  const sortedRows = useMemo(() => {
    return [...rows].sort((a, b) => {
      const valA = a[sortField];
      const valB = b[sortField];
      if (valA == null) return 1;
      if (valB == null) return -1;
      return sortAsc
        ? String(valA).localeCompare(String(valB))
        : String(valB).localeCompare(String(valA));
    });
  }, [rows, sortField, sortAsc]);

  // CSV Export
  const handleExportCsv = () => {
    const headers = [
      "Name",
      "Job Role",
      terms.facility,
      "Department",
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
      "Total Hours",
      "OT Hours",
      "Status",
    ];

    const lines = sortedRows.map((r) =>
      [
        `"${r.name}"`,
        `"${r.jobRole}"`,
        `"${r.facility}"`,
        `"${r.department}"`,
        `"${r.dailyHours.mon}"`,
        `"${r.dailyHours.tue}"`,
        `"${r.dailyHours.wed}"`,
        `"${r.dailyHours.thu}"`,
        `"${r.dailyHours.fri}"`,
        `"${r.dailyHours.sat}"`,
        `"${r.dailyHours.sun}"`,
        `"${r.totalHours}"`,
        `"${r.otHours}"`,
        `"${r.status}"`,
      ].join(",")
    );

    const csvContent = [headers.join(","), ...lines].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `timesheets_${dateRangeLabel.replace(/[\s,]+/g, "_")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Timesheets exported successfully!");
  };

  const handleApproveTimesheet = async (row: TimesheetRow, action: "approve" | "reject" = "approve") => {
    if (!canEdit || !row.timesheetId || row.approvalStatus !== "submitted" || approvingRef.current) return;
    const notes = rejectionNotes.trim();
    if (action === "reject" && !notes) return;
    const status = action === "approve" ? "approved" : "rejected";
    const decision = action === "approve" ? "Approval" : "Rejection";
    approvingRef.current = true;
    setApprovingId(row.timesheetId);
    try {
      const res = await screenFetch(`/api/v1/timesheets/${encodeURIComponent(row.timesheetId)}/${action}`, {
        ...(await staffFetchInit({ "Content-Type": "application/json" })),
        method: "POST",
        body: JSON.stringify(action === "reject" ? { notes } : {}),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) throw new Error(result?.error || `Could not ${action} timesheet. Please try again.`);
      if (result?.id !== row.timesheetId || result?.status !== status) {
        throw new Error(`${decision} was not confirmed. Refresh and try again.`);
      }
      toast.success(`Timesheet for ${row.name} ${status}.`);
      setRejectionNotes("");
      setActiveMenuId(null);
      setSelectedTimesheet((current) => current?.timesheetId === row.timesheetId ? null : current);
      await refreshRef.current();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : `Could not ${action} timesheet. Please try again.`);
    } finally {
      approvingRef.current = false;
      setApprovingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-6 md:px-8">
      {loadError ? <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        {loadError} <button type="button" className="ml-2 font-semibold underline" onClick={() => void loadData()}>Retry</button>
      </div> : null}
      {/* Page Header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Timesheets</h1>
          <p className="mt-1 text-sm text-[#64748B]">Manage Timesheets</p>
        </div>

        {/* Top Right: Date Range & Export */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center rounded-lg border border-[#E2E8F0] bg-white p-0.5 shadow-sm">
            <button
              type="button"
              onClick={() => {
                setWeekOffset(weekOffset - 1);
                setPage(1);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="Previous week"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[#1E293B]">
              <Calendar className="h-4 w-4 text-[#94A3B8]" />
              <span>{dateRangeLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                setWeekOffset(weekOffset + 1);
                setPage(1);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-md text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="Next week"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="flex h-10 items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 text-sm font-medium text-[#334155] shadow-sm transition hover:bg-[#F8FAFC] active:scale-[0.98]"
          >
            <Download className="h-4 w-4 text-[#64748B]" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <form onSubmit={handleSearchSubmit} className="flex w-full max-w-lg flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              placeholder={`Search by worker name, job title, or ${terms.facility.toLowerCase()}`}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white pl-9 pr-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary,#BC8B41)]"
            />
          </div>
          <button
            type="submit"
            className="flex h-10 w-full items-center justify-center rounded-lg px-6 text-sm font-medium text-white shadow-sm transition hover:brightness-95 active:scale-[0.98] sm:w-auto"
            style={{ backgroundColor: "var(--brand-primary, #BC8B41)" }}
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-3">
          {/* Facilities dropdown */}
          <div className="relative">
            <select
              value={selectedFacility}
              onChange={(e) => {
                setSelectedFacility(e.target.value);
                setPage(1);
              }}
              className="h-10 cursor-pointer appearance-none rounded-lg border border-[#E2E8F0] bg-white pl-3.5 pr-8 text-xs font-medium text-[#334155] shadow-sm outline-none transition hover:border-[#CBD5E1] focus:border-[color:var(--brand-primary,#BC8B41)]"
            >
              <option value="all">{terms.facilities} • All</option>
              {facilities.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>

          {/* Departments dropdown */}
          <div className="relative">
            <select
              value={selectedDepartment}
              onChange={(e) => {
                setSelectedDepartment(e.target.value);
                setPage(1);
              }}
              className="h-10 cursor-pointer appearance-none rounded-lg border border-[#E2E8F0] bg-white pl-3.5 pr-8 text-xs font-medium text-[#334155] shadow-sm outline-none transition hover:border-[#CBD5E1] focus:border-[color:var(--brand-primary,#BC8B41)]"
            >
              <option value="all">Departments • All</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {/* Job Titles dropdown */}
          <div className="relative">
            <select
              value={selectedJobTitle}
              onChange={(e) => {
                setSelectedJobTitle(e.target.value);
                setPage(1);
              }}
              className="h-10 cursor-pointer appearance-none rounded-lg border border-[#E2E8F0] bg-white pl-3.5 pr-8 text-xs font-medium text-[#334155] shadow-sm outline-none transition hover:border-[#CBD5E1] focus:border-[color:var(--brand-primary,#BC8B41)]"
            >
              <option value="all">Job Titles • All</option>
              {jobTitles.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 4 Metric Summary Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Total Hours */}
        <div className="flex items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#E0F2FE] text-[#0284C7]">
            <Clock className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold tracking-tight text-[#0F172A]">{metrics.totalHours}</div>
            <div className="text-xs font-medium text-[#64748B]">Total Hours</div>
          </div>
        </div>

        {/* Card 2: Employees */}
        <div className="flex items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#16A34A]">
            <Users className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold tracking-tight text-[#0F172A]">{metrics.employees}</div>
            <div className="text-xs font-medium text-[#64748B]">Workers</div>
          </div>
        </div>

        {/* Card 3: With Overtime */}
        <div className="flex items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706]">
            <TrendingUp className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold tracking-tight text-[#0F172A]">{metrics.withOvertime}</div>
            <div className="text-xs font-medium text-[#64748B]">With Overtime</div>
          </div>
        </div>

        {/* Card 4: Incomplete */}
        <div className="flex items-center gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FEE2E2] text-[#DC2626]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div>
            <div className="text-2xl font-bold tracking-tight text-[#0F172A]">{metrics.incomplete}</div>
            <div className="text-xs font-medium text-[#64748B]">Incomplete</div>
          </div>
        </div>
      </div>

      {/* Main Timesheets Table */}
      <div className="w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
        <div className="divide-y divide-[#E2E8F0] md:hidden">
          {loading ? (
            <div className="py-12">
              <DashboardPageLoader label="Loading timesheets..." className="min-h-[160px]" />
            </div>
          ) : sortedRows.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-[#64748B]">
              No timesheets found matching your filters.
            </p>
          ) : (
            sortedRows.map((row) => (
              <article
                key={`mobile-${row.id}`}
                className="cursor-pointer space-y-2 px-4 py-4 transition hover:bg-[#F8FAFC]/80"
                onClick={() => { setRejectionNotes(""); setSelectedTimesheet(row); }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[#0F172A]">{row.name}</h3>
                    <p className="mt-0.5 truncate text-xs text-[#475569]">{row.jobRole}</p>
                    <p className="truncate text-xs text-[#64748B]">{row.facility}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold leading-none ${statusBadge(
                        row.status
                      )}`}
                    >
                      {row.status}
                    </span>
                    <p className="mt-1 text-[10px] capitalize text-[#64748B]">
                      {row.approvalStatus ?? "Not submitted"}
                    </p>
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <dt className="text-[#94A3B8]">Total Hours</dt>
                    <dd className="font-semibold text-[#0F172A]">{row.totalHours}</dd>
                  </div>
                  <div>
                    <dt className="text-[#94A3B8]">OT Hours</dt>
                    <dd className="font-semibold text-[#0F172A]">{row.otHours}</dd>
                  </div>
                </dl>
              </article>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1050px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]">
                <th
                  onClick={() => handleSort("name")}
                  className="cursor-pointer px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  Name
                </th>
                <th
                  onClick={() => handleSort("jobRole")}
                  className="cursor-pointer px-4 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  Job Role
                </th>
                <th
                  onClick={() => handleSort("facility")}
                  className="cursor-pointer px-4 py-3.5 text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  {terms.facility}
                </th>

                {/* Day Columns (MON to SUN) */}
                {weekDates.map((day) => (
                  <th
                    key={day.dayName}
                    className="px-3 py-3.5 text-center text-xs font-semibold text-[#64748B]"
                  >
                    <div className="uppercase tracking-wider">{day.dayName}</div>
                    <div className="text-[10px] font-normal text-[#94A3B8]">{day.monthDay}</div>
                  </th>
                ))}

                <th
                  onClick={() => handleSort("totalHours")}
                  className="cursor-pointer px-3 py-3.5 text-center text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  Total Hours
                </th>
                <th
                  onClick={() => handleSort("otHours")}
                  className="cursor-pointer px-3 py-3.5 text-center text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  OT Hours
                </th>
                <th
                  onClick={() => handleSort("status")}
                  className="cursor-pointer px-4 py-3.5 text-center text-xs font-semibold uppercase tracking-wider text-[#64748B] hover:text-[#0F172A]"
                >
                  Status
                </th>
                <th className="w-10 px-2 py-3.5 text-center" />
              </tr>
            </thead>

            <tbody className="divide-y divide-[#E2E8F0]">
              {loading ? (
                <tr>
                  <td colSpan={14} className="py-12">
                    <DashboardPageLoader label="Loading timesheets..." className="min-h-[160px]" />
                  </td>
                </tr>
              ) : sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-12 text-center text-sm text-[#64748B]">
                    No timesheets found matching your filters.
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => (
                  <tr
                    key={row.id}
                    className="transition hover:bg-[#F8FAFC]/80 cursor-pointer"
                    onClick={() => { setRejectionNotes(""); setSelectedTimesheet(row); }}
                  >
                    <td className="px-5 py-4 font-semibold text-sm text-[#0F172A] whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="px-4 py-4 text-xs text-[#475569] whitespace-nowrap">
                      {row.jobRole}
                    </td>
                    <td className="px-4 py-4 text-xs text-[#475569] whitespace-nowrap">
                      {row.facility}
                    </td>

                    {/* Mon to Sun Daily Hours */}
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#334155]">
                      {row.dailyHours.mon}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#334155]">
                      {row.dailyHours.tue}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#334155]">
                      {row.dailyHours.wed}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#334155]">
                      {row.dailyHours.thu}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#334155]">
                      {row.dailyHours.fri}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#94A3B8]">
                      {row.dailyHours.sat}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-medium text-[#94A3B8]">
                      {row.dailyHours.sun}
                    </td>

                    <td className="px-3 py-4 text-center text-xs font-semibold text-[#0F172A]">
                      {row.totalHours}
                    </td>
                    <td className="px-3 py-4 text-center text-xs font-semibold text-[#0F172A]">
                      {row.otHours}
                    </td>
                    <td className="px-4 py-4 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold leading-none ${statusBadge(
                          row.status
                        )}`}
                      >
                        {row.status}
                      </span>
                      <div className="mt-1 text-xs capitalize text-[#64748B]">{row.approvalStatus ?? "Not submitted"}</div>
                    </td>
                    <td
                      className="px-2 py-4 text-center"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMenuId(activeMenuId === row.id ? null : row.id);
                      }}
                    >
                      <div className="relative inline-block">
                        <button
                          type="button"
                          className="rounded-md p-1.5 text-[#94A3B8] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                          title="Actions"
                          aria-label={`Actions for ${row.name}`}
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>

                        {activeMenuId === row.id && (
                          <div
                            className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-[#E2E8F0] bg-white py-1 shadow-lg"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setRejectionNotes(""); setSelectedTimesheet(row);
                                setActiveMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
                            >
                              <FileText className="h-3.5 w-3.5 text-[#64748B]" />
                              <span>View Breakdown</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApproveTimesheet(row)}
                              disabled={!canEdit || !row.timesheetId || row.approvalStatus !== "submitted" || approvingId !== null}
                              title={!canEdit ? "Scheduling edit permission is required" : row.approvalStatus !== "submitted" ? "Only submitted timesheets can be approved" : undefined}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[#15803D] hover:bg-[#F0FDF4]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A]" />
                              <span>{approvingId !== null && approvingId === row.timesheetId ? "Saving…" : row.approvalStatus === "approved" ? "Approved" : "Approve Timesheet"}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-col gap-4 border-t border-[#E2E8F0] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[#64748B]">
            Showing <span className="font-semibold text-[#0F172A]">{sortedRows.length}</span> of{" "}
            <span className="font-semibold text-[#0F172A]">{totalResults}</span> results
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
              <span>Show</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-md border border-[#E2E8F0] bg-white px-2 text-xs font-medium text-[#0F172A] outline-none"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#475569] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              <button
                type="button"
                onClick={() => setPage(1)}
                className="h-7 w-7 rounded-md text-xs font-semibold text-white transition shadow-xs"
                style={{
                  backgroundColor: page === 1 ? "var(--brand-secondary, #012352)" : "#FFFFFF",
                  color: page === 1 ? "#FFFFFF" : "#475569",
                  border: page === 1 ? "none" : "1px solid #E2E8F0",
                }}
              >
                1
              </button>

              {totalPages > 1 && (
                <button
                  type="button"
                  onClick={() => setPage(2)}
                  className="h-7 w-7 rounded-md text-xs font-semibold transition"
                  style={{
                    backgroundColor: page === 2 ? "var(--brand-secondary, #012352)" : "#FFFFFF",
                    color: page === 2 ? "#FFFFFF" : "#475569",
                    border: page === 2 ? "none" : "1px solid #E2E8F0",
                  }}
                >
                  2
                </button>
              )}

              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="rounded-md border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#475569] transition hover:bg-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Timesheet Details Drawer / Modal */}
      {selectedTimesheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setSelectedTimesheet(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl transition-all sm:rounded-2xl sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedTimesheet.name} timesheet`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-[#0F172A] sm:text-xl">{selectedTimesheet.name}</h2>
                  <span
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${statusBadge(
                      selectedTimesheet.status
                    )}`}
                  >
                    {selectedTimesheet.status}
                  </span>
                  <span className="text-xs capitalize text-[#64748B]">{selectedTimesheet.approvalStatus ?? "Not submitted"}</span>
                </div>
                <p className="mt-1 break-words text-xs text-[#64748B]">
                  {selectedTimesheet.jobRole} • {selectedTimesheet.facility} • {selectedTimesheet.department}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedTimesheet(null)}
                className="shrink-0 rounded-lg p-1.5 text-[#94A3B8] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick summary cards */}
            <div className="my-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-center">
                <div className="text-xs text-[#64748B]">Total Hours</div>
                <div className="mt-1 text-lg font-bold text-[#0F172A]">{selectedTimesheet.totalHours}</div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-center">
                <div className="text-xs text-[#64748B]">Overtime Hours</div>
                <div className="mt-1 text-lg font-bold text-[#D97706]">{selectedTimesheet.otHours}</div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-center">
                <div className="text-xs text-[#64748B]">Pay Period</div>
                <div className="mt-1 text-xs font-semibold text-[#0F172A]">{dateRangeLabel}</div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-center">
                <div className="text-xs text-[#64748B]">Days Worked</div>
                <div className="mt-1 text-lg font-bold text-[#0F172A]">
                  {selectedTimesheet.daysWorked} / {selectedTimesheet.daysDetails.length || 7}
                </div>
              </div>
            </div>

            {/* Day by Day Breakdown */}
            <h3 className="mb-3 text-sm font-semibold text-[#0F172A]">Daily Attendance & Shift Details</h3>
            <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
              <table className="w-full min-w-[480px] border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#64748B]">
                    <th className="px-3 py-2.5 font-semibold">Day / Date</th>
                    <th className="px-3 py-2.5 font-semibold">Clock In</th>
                    <th className="px-3 py-2.5 font-semibold">Clock Out</th>
                    <th className="px-3 py-2.5 font-semibold">Break</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {selectedTimesheet.daysDetails.map((item: DayDetail, i: number) => (
                    <tr key={i} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2.5 font-medium text-[#0F172A]">
                        {item.day} <span className="text-[#94A3B8]">({item.date})</span>
                      </td>
                      <td className="px-3 py-2.5 text-[#334155]">{item.clockIn || "—"}</td>
                      <td className="px-3 py-2.5 text-[#334155]">{item.clockOut || "—"}</td>
                      <td className="px-3 py-2.5 text-[#64748B]">{item.breaks || "—"}</td>
                      <td className="px-3 py-2.5 text-right font-semibold text-[#0F172A]">{item.hours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canEdit && selectedTimesheet.approvalStatus === "submitted" && <div className="mt-5">
              <label htmlFor="timesheet-rejection-notes" className="block text-sm font-medium text-[#334155]">Reason for rejection</label>
              <textarea id="timesheet-rejection-notes" value={rejectionNotes} onChange={e => setRejectionNotes(e.target.value)} maxLength={4000}
                className="mt-2 w-full rounded-lg border border-[#CBD5E1] p-3 text-sm" placeholder="Explain what needs to be corrected" disabled={approvingId !== null} />
            </div>}
            {/* Modal Actions */}
            <div className="mt-6 flex flex-col-reverse gap-2 border-t border-[#E2E8F0] pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
              <button
                type="button"
                onClick={() => setSelectedTimesheet(null)}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] px-4 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] sm:w-auto"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void handleApproveTimesheet(selectedTimesheet, "reject")}
                disabled={!canEdit || !selectedTimesheet.timesheetId || selectedTimesheet.approvalStatus !== "submitted" || !rejectionNotes.trim() || approvingId !== null}
                className="h-9 w-full rounded-lg border border-red-200 px-4 text-xs font-semibold text-red-700 disabled:opacity-50 sm:w-auto"
              >
                Reject Timesheet
              </button>
              <button
                type="button"
                onClick={() => handleApproveTimesheet(selectedTimesheet)}
                disabled={!canEdit || !selectedTimesheet.timesheetId || selectedTimesheet.approvalStatus !== "submitted" || approvingId !== null}
                title={!canEdit ? "Scheduling edit permission is required" : selectedTimesheet.approvalStatus !== "submitted" ? "Only submitted timesheets can be approved" : undefined}
                className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white shadow-sm transition hover:brightness-95 sm:w-auto"
                style={{ backgroundColor: "var(--brand-primary, #BC8B41)" }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{approvingId !== null && approvingId === selectedTimesheet.timesheetId ? "Saving…" : selectedTimesheet.approvalStatus === "approved" ? "Approved" : "Approve Timesheet"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


export default withScreenCache("timesheets", TimesheetsPage, "TimesheetsPage.rows");
