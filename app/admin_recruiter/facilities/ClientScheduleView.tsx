"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  LockKeyhole,
  MapPin,
  PhoneOff,
  Tag,
  User,
  X,
} from "lucide-react";
import { addEasternDays, easternDateString, formatEastern, startOfEasternDay, startOfEasternWeek } from "@/lib/datetime/eastern";
import { exportRowsAsCsv } from "@/lib/admin/export-list-download";
import type { ClientAttendanceLog, ClientScheduleShift } from "@/lib/facilities/client-portal-data";
import { coverageLevel, positionAbbreviation, shortShiftRange, type CoverageLevel } from "@/lib/scheduling/schedule-coverage";
import { positionBadgeTheme, workerAvatarColor, workerInitials } from "@/lib/scheduling/schedule-match";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

const LEVEL_EDGE: Record<CoverageLevel, string> = {
  full: "#10B981",
  partial: "#F59E0B",
  gap: "#EF4444",
  empty: "#CBD5E1",
};

const LEVEL_TEXT: Record<CoverageLevel, string> = {
  full: "#047857",
  partial: "#B45309",
  gap: "#B91C1C",
  empty: "#64748B",
};

type ClientScheduleTab = "week" | "today";

type ClientScheduleViewProps = {
  shifts: ClientScheduleShift[];
  attendanceLogs: ClientAttendanceLog[];
  selectedFacilityId: string;
  loading?: boolean;
  onVisibleRangeChange?: (start: string, end: string) => void;
};

type GroupedRow = {
  key: string;
  facilityId: string;
  facilityName: string;
  departmentName: string | null;
  position: string;
  cells: Map<string, ClientScheduleShift[]>;
  total: number;
  filled: number;
};

function statusLabel(shift: ClientScheduleShift): { label: string; className: string } {
  if (shift.status === "callout") {
    return { label: "Call-out", className: "bg-[#FEF2F2] text-[#B91C1C]" };
  }
  if (!shift.worker_id) {
    return { label: shift.status === "offered" ? "Being filled" : "Open", className: "bg-[#FEF2F2] text-[#B91C1C]" };
  }
  if (shift.status === "unconfirmed") {
    return { label: "Unconfirmed", className: "bg-[#FFFBEB] text-[#B45309]" };
  }
  return { label: "Confirmed", className: "bg-[#ECFDF5] text-[#047857]" };
}

export default function ClientScheduleView({
  shifts,
  attendanceLogs,
  selectedFacilityId,
  loading = false,
  onVisibleRangeChange,
}: ClientScheduleViewProps) {
  const todayAnchor = useMemo(() => startOfEasternDay(new Date()), []);
  const todayKey = useMemo(() => easternDateString(todayAnchor), [todayAnchor]);
  const [tab, setTab] = useState<ClientScheduleTab>("week");
  const [weekStart, setWeekStart] = useState<Date>(() => startOfEasternWeek(todayAnchor));
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "confirmed" | "unconfirmed" | "open">("all");
  const [drawerShifts, setDrawerShifts] = useState<ClientScheduleShift[] | null>(null);
  const [activeShiftId, setActiveShiftId] = useState<string>("");

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addEasternDays(weekStart, i)),
    [weekStart],
  );
  const weekDayKeys = useMemo(() => weekDays.map((d) => easternDateString(d)), [weekDays]);
  const weekStartKey = weekDayKeys[0];
  const weekEndKey = weekDayKeys[6];

  useEffect(() => {
    if (!onVisibleRangeChange) return;
    if (tab === "today") onVisibleRangeChange(todayKey, todayKey);
    else onVisibleRangeChange(weekStartKey, weekEndKey);
  }, [onVisibleRangeChange, tab, todayKey, weekEndKey, weekStartKey]);

  const scopedShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shifts.filter((shift) => {
      if (selectedFacilityId && shift.facility_id !== selectedFacilityId) return false;
      if (statusFilter === "confirmed" && !(shift.worker_id && shift.status === "confirmed")) return false;
      if (statusFilter === "unconfirmed" && !(shift.worker_id && shift.status === "unconfirmed")) return false;
      if (statusFilter === "open" && Boolean(shift.worker_id) && shift.status !== "callout") return false;
      if (q) {
        const hay = [shift.facility_name, shift.department_name, shift.title, shift.worker_name]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shifts, selectedFacilityId, statusFilter, search]);

  const weekShifts = useMemo(
    () => scopedShifts.filter((s) => s.work_date >= weekStartKey && s.work_date <= weekEndKey),
    [scopedShifts, weekStartKey, weekEndKey],
  );

  const todayShifts = useMemo(
    () =>
      scopedShifts
        .filter((s) => s.work_date === todayKey)
        .sort((a, b) => a.start_time.localeCompare(b.start_time) || a.facility_name.localeCompare(b.facility_name)),
    [scopedShifts, todayKey],
  );

  const attendanceByWorkerFacility = useMemo(() => {
    const map = new Map<string, ClientAttendanceLog>();
    for (const log of attendanceLogs) {
      if (selectedFacilityId && log.facility_id !== selectedFacilityId) continue;
      const key = `${log.facility_id ?? ""}:${log.worker_id}`;
      if (!map.has(key)) map.set(key, log);
    }
    return map;
  }, [attendanceLogs, selectedFacilityId]);

  const groupedRows = useMemo<GroupedRow[]>(() => {
    const rowMap = new Map<string, GroupedRow>();
    for (const shift of weekShifts) {
      const key = `${shift.facility_id}|${shift.department_name ?? ""}|${shift.title.toLowerCase()}`;
      let row = rowMap.get(key);
      if (!row) {
        row = {
          key,
          facilityId: shift.facility_id,
          facilityName: shift.facility_name,
          departmentName: shift.department_name,
          position: shift.title,
          cells: new Map(),
          total: 0,
          filled: 0,
        };
        rowMap.set(key, row);
      }
      const list = row.cells.get(shift.work_date) ?? [];
      list.push(shift);
      list.sort((a, b) => a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id));
      row.cells.set(shift.work_date, list);
      row.total += 1;
      if (shift.worker_id) row.filled += 1;
    }
    return [...rowMap.values()].sort(
      (a, b) =>
        a.facilityName.localeCompare(b.facilityName) ||
        a.position.localeCompare(b.position),
    );
  }, [weekShifts]);

  const weekFilledCount = weekShifts.filter((s) => Boolean(s.worker_id)).length;
  const weekOpenCount = weekShifts.length - weekFilledCount;
  const fillPct = weekShifts.length ? Math.round((weekFilledCount / weekShifts.length) * 100) : 0;
  const todayClockedInCount = todayShifts.filter((s) => {
    if (!s.worker_id) return false;
    const log = attendanceByWorkerFacility.get(`${s.facility_id}:${s.worker_id}`);
    return log?.status === "clocked_in";
  }).length;

  useEffect(() => {
    if (!drawerShifts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerShifts(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerShifts]);

  const openShiftDrawer = (cellShifts: ClientScheduleShift[], shiftId?: string) => {
    setDrawerShifts(cellShifts);
    setActiveShiftId(shiftId ?? cellShifts[0]?.id ?? "");
  };

  const handleExportCsv = () => {
    const rows = (tab === "week" ? weekShifts : todayShifts).map((s) => ({ ...s }));
    exportRowsAsCsv(
      rows,
      [
        { header: "Facility", value: (s) => s.facility_name },
        { header: "Department", value: (s) => s.department_name ?? "" },
        { header: "Position", value: (s) => s.title },
        { header: "Date", value: (s) => s.work_date },
        { header: "Start", value: (s) => s.start_time.slice(0, 5) },
        { header: "End", value: (s) => s.end_time.slice(0, 5) },
        { header: "Worker", value: (s) => s.worker_name ?? "Open shift" },
        { header: "Status", value: (s) => statusLabel(s).label },
      ],
      tab === "week" ? `client-schedule-${weekStartKey}.csv` : `whos-coming-${todayKey}.csv`,
    );
  };

  const activeShift =
    drawerShifts?.find((s) => s.id === activeShiftId) ?? drawerShifts?.[0] ?? null;

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <section aria-label="Schedule summary" className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              Week coverage
            </span>
            <Calendar className="h-4 w-4" style={{ color: BRAND_PRIMARY }} aria-hidden />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#0F172A]">
              {weekFilledCount}/{weekShifts.length}
            </span>
            <span
              className="text-xs font-bold"
              style={{ color: weekShifts.length === 0 ? "#64748B" : fillPct >= 90 ? "#047857" : fillPct >= 60 ? "#B45309" : "#B91C1C" }}
            >
              {weekShifts.length ? `${fillPct}% filled` : "No shifts"}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              Open slots
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${weekOpenCount > 0 ? "text-[#DC2626]" : "text-[#10B981]"}`}
              aria-hidden
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold ${weekOpenCount > 0 ? "text-[#B91C1C]" : "text-[#047857]"}`}
            >
              {weekOpenCount}
            </span>
            <span className="text-xs text-[#64748B]">
              {weekOpenCount === 0 ? "All shifts covered" : "Awaiting assignment by staffing team"}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              Scheduled today
            </span>
            <User className="h-4 w-4" style={{ color: BRAND_SECONDARY }} aria-hidden />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#0F172A]">
              {todayShifts.filter((s) => Boolean(s.worker_id)).length}
            </span>
            <span className="text-xs text-[#64748B]">
              {todayClockedInCount > 0 ? `${todayClockedInCount} clocked in now` : "Today's roster"}
            </span>
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Schedule view" className="inline-flex rounded-[10px] bg-[#F1F5F9] p-0.5">
            {(
              [
                { id: "week", label: "Week view" },
                { id: "today", label: "Who's coming today" },
              ] as const
            ).map((option) => {
              const active = tab === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTab(option.id)}
                  style={active ? { color: BRAND_SECONDARY } : undefined}
                  className={`cursor-pointer rounded-[8px] px-3 py-1.5 text-xs font-semibold transition ${
                    active ? "bg-white shadow-xs" : "text-[#64748B] hover:text-[#0F172A]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {tab === "week" ? (
            <div className="inline-flex items-center gap-1 rounded-[9px] border border-[#E2E8F0] bg-white p-0.5">
              <button
                type="button"
                aria-label="Previous week"
                onClick={() => setWeekStart((d) => addEasternDays(d, -7))}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[#475569] hover:bg-[#F8FAFC]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <span className="px-2 text-xs font-semibold text-[#0F172A]">
                {formatEastern(weekStart, { month: "short", day: "numeric" })} –{" "}
                {formatEastern(weekDays[6], { month: "short", day: "numeric", year: "numeric" })}
              </span>
              <button
                type="button"
                aria-label="Next week"
                onClick={() => setWeekStart((d) => addEasternDays(d, 7))}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[#475569] hover:bg-[#F8FAFC]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setWeekStart(startOfEasternWeek(todayAnchor))}
                className="mr-0.5 cursor-pointer rounded-[7px] px-2 py-1 text-[11px] font-semibold text-[#475569] hover:bg-[#F1F5F9]"
              >
                Today
              </button>
            </div>
          ) : (
            <span className="text-xs font-semibold text-[#475569]">
              {formatEastern(todayAnchor, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label="Search schedule"
            placeholder="Search role, worker, facility"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-xs text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
          />
          <select
            aria-label="Filter schedule status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="h-9 rounded-[8px] border border-[#CBD5E1] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus:border-[color:var(--brand-primary,#BC8B41)]"
          >
            <option value="all">All statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="unconfirmed">Unconfirmed</option>
            <option value="open">Open / Call-out</option>
          </select>
          <button
            type="button"
            disabled={(tab === "week" ? weekShifts.length : todayShifts.length) === 0}
            onClick={handleExportCsv}
            style={{ borderColor: BRAND_SECONDARY, color: BRAND_SECONDARY }}
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border bg-white px-3 text-xs font-semibold transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export CSV
          </button>
        </div>
      </div>

      {/* Main Table View */}
      {tab === "week" ? (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#64748B]">
              <tr>
                <th scope="col" className="whitespace-nowrap border-b border-[#E2E8F0] px-4 py-3 font-semibold">
                  Facility
                </th>
                <th scope="col" className="whitespace-nowrap border-b border-[#E2E8F0] px-4 py-3 font-semibold">
                  Role
                </th>
                {weekDays.map((day, idx) => {
                  const key = weekDayKeys[idx];
                  const isToday = key === todayKey;
                  return (
                    <th
                      key={key}
                      scope="col"
                      className="min-w-[130px] border-b border-l border-[#E2E8F0] px-2.5 py-2.5 text-center font-semibold"
                    >
                      <div className="text-[10.5px]">{formatEastern(day, { weekday: "short" })}</div>
                      <span
                        className={`mt-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold ${
                          isToday ? "text-white" : "text-[#0F172A]"
                        }`}
                        style={isToday ? { backgroundColor: BRAND_SECONDARY } : undefined}
                      >
                        {formatEastern(day, { day: "numeric" })}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {groupedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-sm text-[#64748B]">
                    {loading
                      ? "Loading schedule…"
                      : "No scheduled shifts match your assigned facilities for this week."}
                  </td>
                </tr>
              ) : (
                groupedRows.map((row) => {
                  const abbr = positionAbbreviation(row.position);
                  const badge = positionBadgeTheme(abbr);
                  return (
                    <tr key={row.key} className="hover:bg-[#F8FAFC]/60">
                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <div className="font-semibold text-[#0F172A]">{row.facilityName}</div>
                        {row.departmentName ? (
                          <div className="text-xs text-[#64748B]">{row.departmentName}</div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 align-top">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold"
                            style={{ backgroundColor: badge.bg, color: badge.text }}
                          >
                            {abbr}
                          </span>
                          <span className="font-medium text-[#0F172A]">{row.position}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#64748B]">
                          {row.filled}/{row.total} filled
                        </div>
                      </td>
                      {weekDayKeys.map((dateKey) => {
                        const cell = row.cells.get(dateKey) ?? [];
                        if (cell.length === 0) {
                          return (
                            <td
                              key={dateKey}
                              className="border-l border-[#F1F5F9] px-2 py-2.5 text-center text-xs text-[#CBD5E1]"
                            >
                              —
                            </td>
                          );
                        }
                        const filled = cell.filter((s) => Boolean(s.worker_id)).length;
                        const level = coverageLevel(cell.length, filled);
                        return (
                          <td key={dateKey} className="border-l border-[#F1F5F9] p-1.5 align-top">
                            <button
                              type="button"
                              onClick={() => openShiftDrawer(cell)}
                              style={{ borderLeftColor: LEVEL_EDGE[level], borderLeftWidth: "3px" }}
                              className="flex w-full cursor-pointer flex-col gap-0.5 rounded-[8px] border border-[#E2E8F0] bg-white px-2 py-1.5 text-left transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:shadow-xs"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <b className="text-xs font-bold" style={{ color: LEVEL_TEXT[level] }}>
                                  {filled}/{cell.length}
                                </b>
                                {cell.some((s) => s.status === "callout") ? (
                                  <PhoneOff className="h-3 w-3 text-[#B91C1C]" aria-label="Call-out" />
                                ) : null}
                              </div>
                              {cell.slice(0, 2).map((shift) => (
                                <div key={shift.id} className="truncate text-[11px] text-[#0F172A]">
                                  {shift.worker_name ? (
                                    <span>
                                      {shift.worker_name.split(" ")[0]}{" "}
                                      <span className="text-[10px] text-[#94A3B8]">
                                        {shortShiftRange(shift.start_time, shift.end_time)}
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="font-semibold text-[#B91C1C]">
                                      {shift.status === "callout" ? "Call-out" : "Open"} ·{" "}
                                      {shortShiftRange(shift.start_time, shift.end_time)}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {cell.length > 2 ? (
                                <span className="text-[10px] font-semibold" style={{ color: BRAND_SECONDARY }}>
                                  +{cell.length - 2} more
                                </span>
                              ) : null}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#64748B]">
              <tr>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                  Facility
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                  Worker
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                  Role
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                  Shift time
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                  Status
                </th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {todayShifts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-sm text-[#64748B]">
                    {loading ? "Loading today's roster…" : "No shifts are scheduled for today."}
                  </td>
                </tr>
              ) : (
                todayShifts.map((shift) => {
                  const attendance = shift.worker_id
                    ? attendanceByWorkerFacility.get(`${shift.facility_id}:${shift.worker_id}`)
                    : undefined;
                  const status = statusLabel(shift);
                  return (
                    <tr key={shift.id}>
                      <td className="px-4 py-3.5 font-medium text-[#0F172A]">
                        <div>{shift.facility_name}</div>
                        {shift.department_name ? (
                          <div className="text-xs text-[#64748B]">{shift.department_name}</div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5">
                        {shift.worker_name ? (
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                              style={{ backgroundColor: workerAvatarColor(shift.worker_id || shift.id) }}
                            >
                              {workerInitials(shift.worker_name)}
                            </span>
                            <span className="font-semibold text-[#0F172A]">{shift.worker_name}</span>
                          </div>
                        ) : (
                          <span className="font-semibold text-[#B91C1C]">Unassigned (open)</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[#334155]">{shift.title}</td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-[#0F172A]">
                        {shortShiftRange(shift.start_time, shift.end_time)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${status.className}`}>
                            {status.label}
                          </span>
                          {attendance?.status === "clocked_in" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-xs font-semibold text-[#166534]">
                              <CheckCircle2 className="h-3 w-3" aria-hidden />
                              Clocked in
                            </span>
                          ) : attendance?.status === "clocked_out" ? (
                            <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-xs font-semibold text-[#475569]">
                              Clocked out
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => openShiftDrawer([shift], shift.id)}
                          style={{ borderColor: BRAND_SECONDARY, color: BRAND_SECONDARY }}
                          className="cursor-pointer rounded-[8px] border bg-white px-2.5 py-1 text-xs font-semibold hover:bg-[#F8FAFC]"
                        >
                          View shift
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Read-only Slide-over Shift Drawer */}
      {drawerShifts && activeShift ? (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]"
          onClick={() => setDrawerShifts(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={`${activeShift.title} shift details`}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-[420px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
          >
            <div
              className="border-b border-white/10 px-5 pb-3.5 pt-4 text-white"
              style={{
                background: `linear-gradient(135deg, ${BRAND_SECONDARY}, color-mix(in srgb, ${BRAND_SECONDARY} 82%, #000000))`,
              }}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-base font-bold leading-snug">
                    {activeShift.title} · {formatEastern(activeShift.work_date, { weekday: "short", month: "short", day: "numeric" })}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-white/75">
                    {activeShift.facility_name}
                    {activeShift.department_name ? ` · ${activeShift.department_name}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerShifts(null)}
                  aria-label="Close"
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-white/12 text-white hover:bg-white/25"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {drawerShifts.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {drawerShifts.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveShiftId(s.id)}
                      style={
                        s.id === activeShift.id
                          ? {
                              borderColor: BRAND_PRIMARY,
                              backgroundColor: `color-mix(in srgb, ${BRAND_PRIMARY} 10%, white)`,
                            }
                          : undefined
                      }
                      className={`cursor-pointer rounded-[8px] border px-2.5 py-1.5 text-xs font-semibold ${
                        s.id === activeShift.id ? "text-[#0F172A]" : "border-[#E2E8F0] text-[#475569]"
                      }`}
                    >
                      {shortShiftRange(s.start_time, s.end_time)} · {s.worker_name ? s.worker_name.split(" ")[0] : "Open"}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="rounded-[12px] border border-[#E2E8F0] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-[#0F172A]">
                    {shortShiftRange(activeShift.start_time, activeShift.end_time)}
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusLabel(activeShift).className}`}>
                    {statusLabel(activeShift).label}
                  </span>
                  {activeShift.repeat_rule ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-semibold text-[#475569]">
                      <Clock className="h-3 w-3" aria-hidden />
                      {activeShift.repeat_rule}
                    </span>
                  ) : null}
                </div>

                {activeShift.status === "callout" ? (
                  <div className="mb-3 rounded-[9px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                    <div className="font-bold">Call-out reported</div>
                    <div className="mt-0.5">
                      {activeShift.callout_reason || "Your staffing team is filling this slot."}
                    </div>
                  </div>
                ) : null}

                <div className="mb-3 flex items-center gap-2.5">
                  {activeShift.worker_name ? (
                    <>
                      <span
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                        style={{ backgroundColor: workerAvatarColor(activeShift.worker_id || activeShift.id) }}
                      >
                        {workerInitials(activeShift.worker_name)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[#0F172A]">
                          {activeShift.worker_name}
                        </div>
                        <div className="truncate text-xs text-[#64748B]">
                          {activeShift.worker_role || activeShift.title}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-[#94A3B8] bg-[#F1F5F9] text-[#64748B]">
                        <User className="h-3.5 w-3.5" aria-hidden />
                      </span>
                      <div>
                        <div className="text-sm font-bold text-[#0F172A]">Open shift</div>
                        <div className="text-xs text-[#64748B]">Awaiting assignment by staffing coordinator</div>
                      </div>
                    </>
                  )}
                </div>

                <div className="mb-3 flex items-center gap-1.5 text-xs text-[#64748B]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>
                    {activeShift.facility_name}
                    {activeShift.department_name ? ` · ${activeShift.department_name}` : ""}
                  </span>
                </div>

                {activeShift.tags.length > 0 ? (
                  <div className="mb-3 flex flex-wrap gap-1">
                    {activeShift.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#334155]"
                      >
                        <Tag className="h-2.5 w-2.5 text-[#64748B]" aria-hidden />
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}

                <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-1.5 border-t border-[#F1F5F9] pt-3 text-xs">
                  <dt className="text-[#64748B]">Unpaid break</dt>
                  <dd className="font-medium text-[#0F172A]">
                    {activeShift.unpaid_break_minutes ? `${activeShift.unpaid_break_minutes} min` : "None"}
                  </dd>
                  <dt className="text-[#64748B]">Notes</dt>
                  <dd className="whitespace-pre-wrap text-[#334155]">
                    {activeShift.notes?.trim() || "None"}
                  </dd>
                </dl>
              </div>

              <div className="flex items-start gap-2 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#475569]">
                <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden />
                <span>
                  Read-only schedule view. Contact your staffing coordinator to request shift changes or replacements.
                </span>
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
