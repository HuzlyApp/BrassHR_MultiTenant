"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Filter,
  Flag,
  LockKeyhole,
  MapPin,
  MoreHorizontal,
  Pencil,
  PhoneOff,
  Plus,
  Star,
  Tag,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  addEasternDays,
  easternDateString,
  easternWallClockToDate,
  formatEastern,
  startOfEasternDay,
  startOfEasternWeek,
} from "@/lib/datetime/eastern";
import { exportRowsAsCsv } from "@/lib/admin/export-list-download";
import type { ClientAttendanceLog, ClientScheduleShift } from "@/lib/facilities/client-portal-data";
import {
  canClientPerform,
  DEFAULT_VIEW_ONLY_PERMISSIONS,
  type ClientPortalPermissions,
  type ClientPortalSubRole,
} from "@/lib/facilities/client-portal-permissions";
import type {
  ClientDepartmentOption,
  ClientNotificationItem,
  ClientPendingApprovalItem,
} from "@/lib/facilities/client-portal-scheduling";
import {
  ClientApprovalsDrawer,
  ClientNotificationsDrawer,
  ClientScheduleModals,
  type ClientModalState,
} from "@/app/admin_recruiter/facilities/ClientScheduleModals";
import {
  positionAbbreviation,
  readCoverageSummaryPreference,
  shortShiftRange,
  writeCoverageSummaryPreference,
  type CoverageLevel,
} from "@/lib/scheduling/schedule-coverage";
import { positionBadgeTheme, workerAvatarColor, workerInitials } from "@/lib/scheduling/schedule-match";

const BRAND_SECONDARY = "var(--brand-secondary,#012352)";
const BRAND_PRIMARY = "var(--brand-primary,#BC8B41)";

const LEVEL_EDGE: Record<CoverageLevel, string> = {
  full: "#10B981",
  partial: "#F59E0B",
  gap: "#EF4444",
  empty: "#CBD5E1",
};

const MINI_BAR: Record<CoverageLevel, string> = {
  full: "#047857",
  partial: "#C2410C",
  gap: "#B91C1C",
  empty: "#94A3B8",
};

const HEADER_BAR: Record<CoverageLevel, { bg: string; text: string }> = {
  full: { bg: "#ECFDF5", text: "#047857" },
  partial: { bg: "#FFF7ED", text: "#C2410C" },
  gap: { bg: "#FEF2F2", text: "#B91C1C" },
  empty: { bg: "#F1F5F9", text: "#64748B" },
};

type ClientShiftState = "confirmed" | "pending" | "filling" | "requested" | "callout" | "cancelled";

const CLIENT_STATUS_META: Record<ClientShiftState, { label: string; edge: string; badge: string }> = {
  confirmed: { label: "Confirmed", edge: "#34D399", badge: "bg-[#ECFDF5] text-[#047857]" },
  pending: { label: "Needs your approval", edge: "#BC8B41", badge: "bg-[#FDF6E7] text-[#7A5719]" },
  filling: { label: "Agency filling", edge: "#F87171", badge: "bg-[#FEF2F2] text-[#B91C1C]" },
  requested: { label: "Requested · agency filling", edge: "#F87171", badge: "bg-[#FEF2F2] text-[#B91C1C]" },
  callout: { label: "Called out · agency replacing", edge: "#F87171", badge: "bg-[#FEF2F2] text-[#B91C1C]" },
  cancelled: { label: "Cancelled", edge: "#94A3B8", badge: "bg-[#F1F5F9] text-[#64748B]" },
};

function clientShiftState(shift: ClientScheduleShift, approvalMode: ClientPortalPermissions["approveAssignmentsMode"]): ClientShiftState {
  if (shift.cancelled_at) return "cancelled";
  if (shift.status === "callout") return "callout";
  if (shift.requested_by_client && !shift.worker_id) return "requested";
  if (shift.worker_id && (shift.status === "confirmed" || shift.status === "unconfirmed")) {
    if (shift.client_approval_status === "pending" && approvalMode !== "off") return "pending";
    return "confirmed";
  }
  return "filling";
}

function buildSimplePdf(title: string, lines: string[]): Blob {
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += 44) pages.push(lines.slice(i, i + 44));
  if (!pages.length) pages.push(["No scheduled shifts in view."]);
  const escPdf = (s: string) =>
    s.replace(/[^\x20-\x7E]/g, "-").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objs: string[] = [];
  const add = (s: string) => {
    objs.push(s);
    return objs.length;
  };
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const fontB = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  const pagesId = objs.length + 1 + pages.length * 2;
  const kids: number[] = [];
  pages.forEach((pl, pi) => {
    let st = `BT /F2 13 Tf 40 800 Td (${escPdf(title)}) Tj ET\nBT /F1 8 Tf 40 786 Td (Page ${pi + 1} of ${pages.length}) Tj ET\n`;
    pl.forEach((line, idx) => {
      st += `BT /F1 9 Tf 40 ${766 - idx * 16} Td (${escPdf(line)}) Tj ET\n`;
    });
    const contentId = add(`<< /Length ${st.length} >>\nstream\n${st}endstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${font} 0 R /F2 ${fontB} 0 R >> >> >>`
      )
    );
  });
  add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((obj, idx) => {
    offsets.push(out.length);
    out += `${idx + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefOffset = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((off) => `${String(off).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([out], { type: "application/pdf" });
}

type ClientScheduleTab = "week" | "today";

type ClientScheduleViewProps = {
  shifts: ClientScheduleShift[];
  attendanceLogs: ClientAttendanceLog[];
  selectedFacilityId: string;
  facilities?: Array<{ id: string; name: string; address?: string | null }>;
  departments?: ClientDepartmentOption[];
  clientPermissions?: ClientPortalPermissions;
  portalRole?: ClientPortalSubRole;
  pendingApprovalsCount?: number;
  notifications?: ClientNotificationItem[];
  loading?: boolean;
  onVisibleRangeChange?: (start: string, end: string) => void;
  onRefresh?: () => void;
};

type LocationRowGroup = {
  facilityId: string;
  facilityName: string;
  facilityAddress: string | null;
  confirmedCount: number;
  activeCount: number;
  rows: Array<{
    key: string;
    facilityId: string;
    departmentId: string | null;
    departmentName: string | null;
    position: string;
    cells: Map<string, ClientScheduleShift[]>;
  }>;
};

function attendanceBadgeForToday(
  shift: ClientScheduleShift,
  log: ClientAttendanceLog | undefined,
  todayKey: string
): { kind: "in" | "done" | "late" | "due" | "flag"; label: string } | null {
  if (shift.work_date !== todayKey || !shift.worker_id || shift.cancelled_at) return null;
  if (shift.attendance_flag) {
    const map = { late: "Flagged late by client", noshow: "Flagged no-show by client", early: "Flagged left early by client" };
    return { kind: "flag", label: map[shift.attendance_flag.flagType as "late" | "noshow" | "early"] || "Flagged" };
  }
  if (shift.status === "callout") return null;

  const [y, m, d] = shift.work_date.split("-").map(Number);
  const [sh, sm] = shift.start_time.split(":").map(Number);
  const startDate = easternWallClockToDate(y, m, d, sh || 0, sm || 0);
  const minsSinceStart = Math.round((Date.now() - startDate.getTime()) / 60_000);

  if (log?.status === "clocked_out") {
    return {
      kind: "done",
      label: `Clocked out ${log.clock_out_at ? formatEastern(log.clock_out_at, { hour: "numeric", minute: "2-digit" }) : ""}`.trim(),
    };
  }
  if (log?.status === "clocked_in") {
    const cin = new Date(log.clock_in_at);
    const lateMins = Math.round((cin.getTime() - startDate.getTime()) / 60_000);
    return {
      kind: "in",
      label: `Clocked in ${formatEastern(cin, { hour: "numeric", minute: "2-digit" })}${lateMins > 7 ? " · late" : ""}`,
    };
  }
  if (minsSinceStart > 60) return { kind: "late", label: `No clock-in · ${minsSinceStart} min` };
  if (minsSinceStart > 7) return { kind: "late", label: `Late · ${minsSinceStart} min` };
  return { kind: "due", label: `Starts ${formatEastern(startDate, { hour: "numeric", minute: "2-digit" })}` };
}

function fillLineText(shift: ClientScheduleShift): string {
  if ((shift.offered_count ?? 0) > 0) return `Offered to ${shift.offered_count} qualified worker(s)`;
  if ((shift.open_claims_count ?? 0) > 0) return `${shift.open_claims_count} worker(s) interested · agency reviewing`;
  if (shift.is_open_posted) return "Posted to qualified workers";
  if (shift.requested_by_client) return "Your request was received · agency is matching workers";
  return "Awaiting assignment by staffing coordinator";
}

export default function ClientScheduleView({
  shifts,
  attendanceLogs,
  selectedFacilityId,
  facilities = [],
  departments = [],
  clientPermissions = DEFAULT_VIEW_ONLY_PERMISSIONS,
  portalRole = "admin",
  pendingApprovalsCount = 0,
  notifications = [],
  loading = false,
  onVisibleRangeChange,
  onRefresh,
}: ClientScheduleViewProps) {
  const todayAnchor = useMemo(() => startOfEasternDay(new Date()), []);
  const todayKey = useMemo(() => easternDateString(todayAnchor), [todayAnchor]);

  const [tab, setTab] = useState<ClientScheduleTab>("week");
  const [weekStart, setWeekStart] = useState<Date>(() => startOfEasternWeek(todayAnchor));
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "confirmed" | "unconfirmed" | "open">("all");
  const [filterDepts, setFilterDepts] = useState<string[]>([]);
  const [filterPositions, setFilterPositions] = useState<string[]>([]);
  const [filterStates, setFilterStates] = useState<ClientShiftState[]>([]);
  const [coverageOn, setCoverageOn] = useState(false);

  const [openMenu, setOpenMenu] = useState<"filters" | "download" | "add" | "more" | null>(null);
  const [drawerShifts, setDrawerShifts] = useState<ClientScheduleShift[] | null>(null);
  const [activeShiftId, setActiveShiftId] = useState<string>("");
  const [drawerMoreOpen, setDrawerMoreOpen] = useState(false);
  const [drawerDetailsOpen, setDrawerDetailsOpen] = useState(false);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const [approvalsLoading, setApprovalsLoading] = useState(false);
  const [approvalsList, setApprovalsList] = useState<ClientPendingApprovalItem[]>([]);
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [modal, setModal] = useState<ClientModalState>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCoverageOn(readCoverageSummaryPreference());
  }, []);

  const toggleCoverage = (next: boolean) => {
    setCoverageOn(next);
    writeCoverageSummaryPreference(next);
  };

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [openMenu]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addEasternDays(weekStart, i)),
    [weekStart]
  );
  const weekDayKeys = useMemo(() => weekDays.map((d) => easternDateString(d)), [weekDays]);
  const weekStartKey = weekDayKeys[0];
  const weekEndKey = weekDayKeys[6];

  useEffect(() => {
    if (!onVisibleRangeChange) return;
    if (tab === "today") onVisibleRangeChange(todayKey, todayKey);
    else onVisibleRangeChange(weekStartKey, weekEndKey);
  }, [onVisibleRangeChange, tab, todayKey, weekEndKey, weekStartKey]);

  const canCreate = canClientPerform(clientPermissions, portalRole, "create");
  const canEdit = canClientPerform(clientPermissions, portalRole, "edit");
  const canCancel = canClientPerform(clientPermissions, portalRole, "cancel");
  const canDownload = canClientPerform(clientPermissions, portalRole, "download");
  const canApproveAssign = canClientPerform(clientPermissions, portalRole, "approveAssign");
  const canFlagAttendance = canClientPerform(clientPermissions, portalRole, "attendance");
  const canRate = canClientPerform(clientPermissions, portalRole, "rate");
  const canApproveTS = canClientPerform(clientPermissions, portalRole, "approveTS");

  const availableDepts = useMemo(() => {
    const names = new Set<string>();
    departments.forEach((d) => names.add(d.name));
    shifts.forEach((s) => {
      if (s.department_name) names.add(s.department_name);
    });
    return [...names].sort();
  }, [departments, shifts]);

  const availablePositions = useMemo(() => {
    const pos = new Set<string>();
    shifts.forEach((s) => {
      if (s.title) pos.add(s.title);
    });
    return [...pos].sort();
  }, [shifts]);

  const scopedShifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return shifts.filter((shift) => {
      if (selectedFacilityId && shift.facility_id !== selectedFacilityId) return false;
      if (statusFilter === "confirmed" && !(shift.worker_id && shift.status === "confirmed" && !shift.cancelled_at)) return false;
      if (statusFilter === "unconfirmed" && !(shift.worker_id && shift.status === "unconfirmed" && !shift.cancelled_at)) return false;
      if (statusFilter === "open" && Boolean(shift.worker_id) && shift.status !== "callout") return false;
      if (filterDepts.length > 0 && (!shift.department_name || !filterDepts.includes(shift.department_name))) return false;
      if (filterPositions.length > 0 && !filterPositions.includes(shift.title)) return false;
      const st = clientShiftState(shift, clientPermissions.approveAssignmentsMode);
      if (filterStates.length > 0 && !filterStates.includes(st)) return false;
      if (q) {
        const hay = [shift.facility_name, shift.department_name, shift.title, shift.worker_name]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shifts, selectedFacilityId, statusFilter, filterDepts, filterPositions, filterStates, clientPermissions.approveAssignmentsMode, search]);

  const weekShifts = useMemo(
    () => scopedShifts.filter((s) => s.work_date >= weekStartKey && s.work_date <= weekEndKey),
    [scopedShifts, weekStartKey, weekEndKey]
  );

  const todayShifts = useMemo(
    () =>
      scopedShifts
        .filter((s) => s.work_date === todayKey && !s.cancelled_at)
        .sort((a, b) => a.start_time.localeCompare(b.start_time) || a.facility_name.localeCompare(b.facility_name)),
    [scopedShifts, todayKey]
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

  const locationGroups = useMemo<LocationRowGroup[]>(() => {
    const facilityAddressMap = new Map(facilities.map((f) => [f.id, f.address ?? null]));
    const byFacility = new Map<string, LocationRowGroup>();
    for (const shift of weekShifts) {
      let group = byFacility.get(shift.facility_id);
      if (!group) {
        group = {
          facilityId: shift.facility_id,
          facilityName: shift.facility_name,
          facilityAddress: shift.facility_address ?? facilityAddressMap.get(shift.facility_id) ?? null,
          confirmedCount: 0,
          activeCount: 0,
          rows: [],
        };
        byFacility.set(shift.facility_id, group);
      }
      const st = clientShiftState(shift, clientPermissions.approveAssignmentsMode);
      if (st !== "cancelled") group.activeCount += 1;
      if (st === "confirmed") group.confirmedCount += 1;

      const rowKey = `${shift.facility_id}|${shift.department_id ?? shift.department_name ?? ""}|${shift.title.toLowerCase()}`;
      let row = group.rows.find((r) => r.key === rowKey);
      if (!row) {
        row = {
          key: rowKey,
          facilityId: shift.facility_id,
          departmentId: shift.department_id,
          departmentName: shift.department_name,
          position: shift.title,
          cells: new Map(),
        };
        group.rows.push(row);
      }
      const cell = row.cells.get(shift.work_date) ?? [];
      cell.push(shift);
      cell.sort((a, b) => a.start_time.localeCompare(b.start_time) || a.id.localeCompare(b.id));
      row.cells.set(shift.work_date, cell);
    }

    return [...byFacility.values()]
      .map((g) => ({
        ...g,
        rows: [...g.rows].sort(
          (a, b) =>
            (a.departmentName ?? "").localeCompare(b.departmentName ?? "") ||
            a.position.localeCompare(b.position)
        ),
      }))
      .sort((a, b) => a.facilityName.localeCompare(b.facilityName));
  }, [weekShifts, facilities, clientPermissions.approveAssignmentsMode]);

  const activeWeekShifts = weekShifts.filter((s) => !s.cancelled_at);
  const weekFilledCount = activeWeekShifts.filter((s) => Boolean(s.worker_id)).length;
  const weekOpenCount = activeWeekShifts.length - weekFilledCount;
  const fillPct = activeWeekShifts.length ? Math.round((weekFilledCount / activeWeekShifts.length) * 100) : 0;
  const todayClockedInCount = todayShifts.filter((s) => {
    if (!s.worker_id) return false;
    return attendanceByWorkerFacility.get(`${s.facility_id}:${s.worker_id}`)?.status === "clocked_in";
  }).length;

  const dayCoverage = (dateKey: string) => {
    const dayList = activeWeekShifts.filter((s) => s.work_date === dateKey);
    const need = dayList.length;
    const filled = dayList.filter((s) => Boolean(s.worker_id)).length;
    const pct = need ? Math.round((filled / need) * 100) : 100;
    const level: CoverageLevel = !need ? "empty" : filled >= need ? "full" : filled / need >= 0.5 ? "partial" : "gap";
    return { need, filled, gap: Math.max(0, need - filled), pct, level };
  };

  useEffect(() => {
    if (!drawerShifts) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerShifts(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerShifts]);

  // Keep open drawer synchronized when shifts reload
  useEffect(() => {
    if (!drawerShifts?.length) return;
    const ids = new Set(drawerShifts.map((s) => s.id));
    const refreshed = shifts.filter((s) => ids.has(s.id));
    if (refreshed.length > 0) setDrawerShifts(refreshed);
  }, [shifts]); // eslint-disable-line react-hooks/exhaustive-deps

  const openShiftDrawer = (cellShifts: ClientScheduleShift[], shiftId?: string) => {
    setDrawerShifts(cellShifts);
    setActiveShiftId(shiftId ?? cellShifts[0]?.id ?? "");
    setDrawerMoreOpen(false);
    setDrawerDetailsOpen(false);
  };

  const loadApprovals = useCallback(async () => {
    setApprovalsLoading(true);
    try {
      const res = await fetch("/api/client-portal/approvals", { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || "Could not load approvals.");
      setApprovalsList(payload.approvals ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load approvals.");
    } finally {
      setApprovalsLoading(false);
    }
  }, []);

  const handleOpenApprovals = () => {
    setApprovalsOpen(true);
    void loadApprovals();
  };

  const handleApproveShifts = async (shiftIds: string[]) => {
    const res = await fetch("/api/client-portal/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve", shiftIds }),
    });
    const payload = await res.json();
    if (!res.ok) {
      toast.error(payload.error || "Could not approve assignment.");
      return;
    }
    toast.success(`${payload.approvedCount} assignment(s) approved.`);
    onRefresh?.();
    if (approvalsOpen) void loadApprovals();
  };

  const handleExportCsv = () => {
    const rows = (tab === "week" ? activeWeekShifts : todayShifts).map((s) => ({ ...s }));
    const columns = [
      { header: "Facility", value: (s: ClientScheduleShift) => s.facility_name },
      { header: "Department", value: (s: ClientScheduleShift) => s.department_name ?? "" },
      { header: "Position", value: (s: ClientScheduleShift) => s.title },
      { header: "Date", value: (s: ClientScheduleShift) => s.work_date },
      { header: "Start", value: (s: ClientScheduleShift) => s.start_time.slice(0, 5) },
      { header: "End", value: (s: ClientScheduleShift) => s.end_time.slice(0, 5) },
      { header: "Worker", value: (s: ClientScheduleShift) => s.worker_name ?? "Open shift" },
      {
        header: "Status",
        value: (s: ClientScheduleShift) =>
          CLIENT_STATUS_META[clientShiftState(s, clientPermissions.approveAssignmentsMode)].label,
      },
      ...(clientPermissions.showBillRates
        ? [{ header: "Bill rate", value: (s: ClientScheduleShift) => (s.bill_rate_per_hour != null ? `$${s.bill_rate_per_hour}/h` : "") }]
        : []),
    ];
    exportRowsAsCsv(
      rows,
      columns,
      tab === "week" ? `client-schedule-${weekStartKey}.csv` : `whos-coming-${todayKey}.csv`
    );
    setOpenMenu(null);
  };

  const handleExportPdf = () => {
    const list = tab === "week" ? activeWeekShifts : todayShifts;
    const title = `Schedule · ${
      tab === "today"
        ? formatEastern(todayAnchor, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
        : `${formatEastern(weekStart, { month: "short", day: "numeric" })} - ${formatEastern(weekDays[6], { month: "short", day: "numeric", year: "numeric" })}`
    }`;
    const lines = list.map((s) => {
      const st = CLIENT_STATUS_META[clientShiftState(s, clientPermissions.approveAssignmentsMode)].label;
      return `${s.work_date}  ${shortShiftRange(s.start_time, s.end_time).padEnd(11)}  ${positionAbbreviation(s.title).padEnd(4)}  ${s.facility_name}${s.department_name ? ` / ${s.department_name}` : ""}  ${s.worker_name ?? "-"}  [${st}]`;
    });
    const blob = buildSimplePdf(title, lines);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `client-schedule-${tab === "today" ? todayKey : weekStartKey}.pdf`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 500);
    setOpenMenu(null);
  };

  const activeShift =
    drawerShifts?.find((s) => s.id === activeShiftId) ?? drawerShifts?.[0] ?? null;

  const extraFilterCount = filterDepts.length + filterPositions.length + filterStates.length;
  const effectivePendingCount =
    pendingApprovalsCount ||
    shifts.filter(
      (s) =>
        !s.cancelled_at &&
        clientShiftState(s, clientPermissions.approveAssignmentsMode) === "pending"
    ).length;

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
              {weekFilledCount}/{activeWeekShifts.length}
            </span>
            <span
              className="text-xs font-bold"
              style={{
                color:
                  activeWeekShifts.length === 0
                    ? "#64748B"
                    : fillPct >= 90
                      ? "#047857"
                      : fillPct >= 60
                        ? "#B45309"
                        : "#B91C1C",
              }}
            >
              {activeWeekShifts.length ? `${fillPct}% filled` : "No shifts"}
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
      <div
        ref={menuContainerRef}
        className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3"
      >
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

          {/* Filters popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === "filters" ? null : "filters"))}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[8px] border px-3 text-xs font-semibold ${
                extraFilterCount > 0
                  ? "border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]"
                  : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
              }`}
            >
              <Filter className="h-3.5 w-3.5" aria-hidden />
              Filters
              {extraFilterCount > 0 ? (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#155DFC] px-1 text-[10px] text-white">
                  {extraFilterCount}
                </span>
              ) : null}
            </button>
            {openMenu === "filters" ? (
              <div className="absolute right-0 top-11 z-30 w-64 rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-xl">
                {availableDepts.length > 0 ? (
                  <div className="mb-3">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Department</p>
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {availableDepts.map((dept) => (
                        <label key={dept} className="flex items-center gap-2 text-xs text-[#0F172A]">
                          <input
                            type="checkbox"
                            checked={filterDepts.includes(dept)}
                            onChange={() =>
                              setFilterDepts((prev) =>
                                prev.includes(dept) ? prev.filter((x) => x !== dept) : [...prev, dept]
                              )
                            }
                          />
                          {dept}
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
                {availablePositions.length > 0 ? (
                  <div className="mb-3">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Position</p>
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {availablePositions.map((pos) => (
                        <label key={pos} className="flex items-center gap-2 text-xs text-[#0F172A]">
                          <input
                            type="checkbox"
                            checked={filterPositions.includes(pos)}
                            onChange={() =>
                              setFilterPositions((prev) =>
                                prev.includes(pos) ? prev.filter((x) => x !== pos) : [...prev, pos]
                              )
                            }
                          />
                          {pos}
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="mb-3">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">State</p>
                  <div className="space-y-1">
                    {(Object.keys(CLIENT_STATUS_META) as ClientShiftState[])
                      .filter((k) => k !== "pending" || clientPermissions.approveAssignmentsMode !== "off")
                      .map((k) => (
                        <label key={k} className="flex items-center gap-2 text-xs text-[#0F172A]">
                          <input
                            type="checkbox"
                            checked={filterStates.includes(k)}
                            onChange={() =>
                              setFilterStates((prev) =>
                                prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]
                              )
                            }
                          />
                          {CLIENT_STATUS_META[k].label}
                        </label>
                      ))}
                  </div>
                </div>
                {tab === "week" ? (
                  <div className="mb-3 border-t border-[#F1F5F9] pt-2">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Show</p>
                    <button
                      type="button"
                      aria-pressed={coverageOn}
                      onClick={() => toggleCoverage(!coverageOn)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        coverageOn
                          ? "border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]"
                          : "border-[#CBD5E1] text-[#334155]"
                      }`}
                    >
                      Coverage summary
                    </button>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setFilterDepts([]);
                    setFilterPositions([]);
                    setFilterStates([]);
                  }}
                  className="text-xs font-semibold text-[#155DFC] hover:underline"
                >
                  Clear filters
                </button>
              </div>
            ) : null}
          </div>

          {/* Approvals pill */}
          {clientPermissions.approveAssignmentsMode !== "off" ? (
            effectivePendingCount > 0 ? (
              <button
                type="button"
                onClick={handleOpenApprovals}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#ECD9B0] bg-[#FDF6E7] px-3 text-xs font-semibold text-[#7A5719] hover:brightness-95"
              >
                <User className="h-3.5 w-3.5" aria-hidden />
                <b>{effectivePendingCount}</b> to approve
              </button>
            ) : (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#ECFDF5] px-3 text-xs font-semibold text-[#047857]">
                <Check className="h-3.5 w-3.5" aria-hidden />
                All approved
              </span>
            )
          ) : null}

          {/* Download menu (CSV + PDF) */}
          {canDownload ? (
            <div className="relative">
              <button
                type="button"
                disabled={(tab === "week" ? activeWeekShifts.length : todayShifts.length) === 0}
                onClick={() => setOpenMenu((m) => (m === "download" ? null : "download"))}
                style={{ borderColor: BRAND_SECONDARY, color: BRAND_SECONDARY }}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border bg-white px-3 text-xs font-semibold transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                Export CSV
              </button>
              {openMenu === "download" ? (
                <div className="absolute right-0 top-11 z-30 w-56 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#64748B]" />
                    CSV · for Excel
                  </button>
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
                  >
                    <Download className="h-3.5 w-3.5 text-[#64748B]" />
                    PDF · printable schedule
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Add shifts button */}
          {canCreate ? (
            <button
              type="button"
              onClick={() => setModal({ kind: "add", facilityId: selectedFacilityId || undefined })}
              className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[#155DFC] px-3 text-xs font-semibold text-white hover:bg-[#0F4FD8]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add shifts
            </button>
          ) : null}

          {/* Notifications bell */}
          <button
            type="button"
            onClick={() => setNotifsOpen(true)}
            aria-label="Schedule notifications"
            className="relative inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
          >
            <Bell className="h-4 w-4" aria-hidden />
            {notifications.length > 0 ? (
              <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B91C1C] px-1 text-[10px] font-bold text-white">
                {notifications.length}
              </span>
            ) : null}
          </button>

          {/* More / Your access */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === "more" ? null : "more"))}
              aria-label="Your access summary"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </button>
            {openMenu === "more" ? (
              <div className="absolute right-0 top-11 z-30 w-64 rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-xl">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Your access (set by staffing agency)
                </p>
                <ul className="space-y-1 text-xs">
                  {[
                    ["View schedule", true],
                    ["Download", canDownload],
                    ["Add shifts", canCreate],
                    ["Edit shifts", canEdit],
                    [`Cancel (≥${clientPermissions.cancellationCutoffHours} h free)`, canCancel],
                    ["Approve assignments", canApproveAssign],
                    ["Flag attendance", canFlagAttendance],
                    ["Rate & DNR", canRate],
                    ["Approve timesheets", canApproveTS],
                    ["See bill rates", clientPermissions.showBillRates],
                  ].map(([label, on]) => (
                    <li
                      key={String(label)}
                      className={`flex items-center gap-1.5 ${on ? "text-[#047857]" : "text-[#94A3B8] line-through"}`}
                    >
                      {on ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                      {label}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Read-only notice when mutations are disabled */}
      {!canCreate && !canEdit && !canCancel ? (
        <div className="flex items-center gap-2 rounded-xl bg-[#EFF6FF] px-4 py-2.5 text-xs text-[#1E3A8A]">
          <Eye className="h-4 w-4 shrink-0" aria-hidden />
          <span>
            {portalRole === "view_only" ? "Your account is view-only. " : ""}
            You can view{canDownload ? " and download" : ""} this schedule. To add or change shifts,
            contact your staffing coordinator.
          </span>
        </div>
      ) : null}

      {/* Main View */}
      {tab === "week" ? (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#64748B]">
                <tr>
                  <th scope="col" aria-label="Facility" className="min-w-[210px] border-b border-[#E2E8F0] px-4 py-2.5 font-semibold">
                    <div className="flex items-center justify-between gap-2">
                      <span>Location › Dept</span>
                      <button
                        type="button"
                        aria-expanded={coverageOn}
                        onClick={() => toggleCoverage(!coverageOn)}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold normal-case ${
                          coverageOn ? "bg-[#EFF6FF] text-[#155DFC]" : "text-[#475569] hover:bg-[#E2E8F0]/60"
                        }`}
                      >
                        <ChevronRight className={`h-3 w-3 transition ${coverageOn ? "rotate-90" : ""}`} />
                        Coverage
                      </button>
                    </div>
                  </th>
                  {weekDays.map((day, idx) => {
                    const key = weekDayKeys[idx];
                    const isToday = key === todayKey;
                    const cov = dayCoverage(key);
                    return (
                      <th
                        key={key}
                        scope="col"
                        className="min-w-[130px] border-b border-l border-[#E2E8F0] px-2.5 py-2 text-center font-semibold"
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
                        {!coverageOn ? (
                          <button
                            type="button"
                            onClick={() => toggleCoverage(true)}
                            title={`${cov.need ? `${cov.pct}% filled · ${cov.gap ? `${cov.gap} to cover` : "fully covered"}` : "No shifts"} · click to show Coverage row`}
                            className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]"
                          >
                            <span
                              className="block h-full rounded-full"
                              style={{
                                width: `${cov.need ? cov.pct : 0}%`,
                                backgroundColor: MINI_BAR[cov.level],
                              }}
                            />
                          </button>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
                {coverageOn ? (
                  <tr className="bg-white text-[11px] normal-case">
                    <th className="border-b border-[#E2E8F0] px-4 py-2 font-semibold text-[#475569]">
                      Coverage summary
                    </th>
                    {weekDayKeys.map((key) => {
                      const cov = dayCoverage(key);
                      const bar = HEADER_BAR[cov.level];
                      return (
                        <th
                          key={key}
                          className="border-b border-l border-[#E2E8F0] px-2 py-2 text-center font-semibold"
                          style={{ backgroundColor: bar.bg, color: bar.text }}
                        >
                          <div>{cov.need ? `${cov.pct}% filled` : "–"}</div>
                          <div className="text-[10px] font-normal">
                            {cov.need ? (cov.gap ? `${cov.gap} to cover` : "fully covered") : "No shifts"}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                ) : null}
              </thead>

              <tbody className="divide-y divide-[#F1F5F9]">
                {locationGroups.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-12 text-center text-sm text-[#64748B]">
                      {loading
                        ? "Loading schedule…"
                        : "No scheduled shifts match your assigned facilities for this week."}
                    </td>
                  </tr>
                ) : (
                  locationGroups.flatMap((group) => [
                    <tr key={`band-${group.facilityId}`} className="bg-[#F8FAFC]/80">
                      <td colSpan={8} className="border-b border-t border-[#E2E8F0] px-4 py-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <MapPin className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                          <b className="text-[#012352]">{group.facilityName}</b>
                          {group.facilityAddress ? (
                            <span className="text-[#64748B]">{group.facilityAddress}</span>
                          ) : null}
                          <span className="ml-auto font-medium text-[#64748B]">
                            {group.confirmedCount} of {group.activeCount} confirmed
                          </span>
                        </div>
                      </td>
                    </tr>,
                    ...group.rows.map((row) => {
                      const abbr = positionAbbreviation(row.position);
                      const badge = positionBadgeTheme(abbr);
                      return (
                        <tr key={row.key} className="group hover:bg-[#F8FAFC]/60">
                          <td className="whitespace-nowrap px-4 py-3 align-top">
                            <div className="flex items-center gap-2">
                              <span
                                className="rounded-[5px] px-1.5 py-0.5 text-[10px] font-bold"
                                style={{ backgroundColor: badge.bg, color: badge.text }}
                              >
                                {abbr}
                              </span>
                              <div>
                                <div className="text-xs font-semibold text-[#0F172A]">{row.position}</div>
                                {row.departmentName ? (
                                  <div className="text-[11px] text-[#64748B]">{row.departmentName}</div>
                                ) : null}
                              </div>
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
                                  {canCreate && dateKey >= todayKey ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setModal({
                                          kind: "add",
                                          facilityId: row.facilityId,
                                          departmentId: row.departmentId ?? undefined,
                                          position: row.position,
                                          workDate: dateKey,
                                        })
                                      }
                                      aria-label={`Add shift on ${dateKey}`}
                                      className="mx-auto inline-flex h-6 w-6 items-center justify-center rounded-md border border-dashed border-[#CBD5E1] text-[#64748B] opacity-0 transition hover:border-[#155DFC] hover:text-[#155DFC] group-hover:opacity-100"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                    </button>
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              );
                            }

                            const states = cell.map((s) =>
                              clientShiftState(s, clientPermissions.approveAssignmentsMode)
                            );
                            const worstEdge = states.includes("pending")
                              ? CLIENT_STATUS_META.pending.edge
                              : states.some((st) => st === "filling" || st === "requested" || st === "callout")
                                ? CLIENT_STATUS_META.filling.edge
                                : states.every((st) => st === "cancelled")
                                  ? CLIENT_STATUS_META.cancelled.edge
                                  : CLIENT_STATUS_META.confirmed.edge;

                            const filled = cell.filter((s) => Boolean(s.worker_id) && !s.cancelled_at).length;
                            const activeLen = cell.filter((s) => !s.cancelled_at).length;
                            const level: CoverageLevel =
                              activeLen === 0 ? "empty" : filled >= activeLen ? "full" : filled > 0 ? "partial" : "gap";

                            return (
                              <td key={dateKey} className="border-l border-[#F1F5F9] p-1.5 align-top">
                                <button
                                  type="button"
                                  onClick={() => openShiftDrawer(cell)}
                                  style={{ borderLeftColor: worstEdge || LEVEL_EDGE[level], borderLeftWidth: "3px" }}
                                  className="flex w-full cursor-pointer flex-col gap-0.5 rounded-[8px] border border-[#E2E8F0] bg-white px-2 py-1.5 text-left transition hover:border-[color:var(--brand-primary,#BC8B41)] hover:shadow-xs"
                                >
                                  {cell.slice(0, 3).map((shift) => {
                                    const st = clientShiftState(shift, clientPermissions.approveAssignmentsMode);
                                    const hasCredIssue =
                                      clientPermissions.workerDetailsLevel === "creds" &&
                                      Boolean(shift.worker_id) &&
                                      !shift.cancelled_at &&
                                      shift.credential_ok === false;
                                    const label =
                                      shift.worker_name && st !== "cancelled"
                                        ? `${shift.worker_name.split(" ")[0]} ${shift.worker_name.split(" ")[1]?.[0] ?? ""}.`.trim()
                                        : CLIENT_STATUS_META[st].label.split(" ·")[0];
                                    return (
                                      <div
                                        key={shift.id}
                                        className={`flex items-center gap-1 truncate text-[11px] ${
                                          st === "cancelled"
                                            ? "text-[#94A3B8] line-through"
                                            : st === "filling" || st === "requested" || st === "callout"
                                              ? "font-semibold text-[#B91C1C]"
                                              : "text-[#0F172A]"
                                        }`}
                                      >
                                        {st === "pending" ? (
                                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#BC8B41]" title="Needs approval" />
                                        ) : hasCredIssue ? (
                                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C2410C]" title="Credential issue" />
                                        ) : null}
                                        <span className="truncate font-medium">{label}</span>
                                        <span className="ml-auto shrink-0 text-[10px] text-[#64748B]">
                                          {shortShiftRange(shift.start_time, shift.end_time)}
                                        </span>
                                      </div>
                                    );
                                  })}
                                  {cell.length > 3 ? (
                                    <span className="text-[10px] font-semibold text-[#155DFC]">
                                      +{cell.length - 3} more
                                    </span>
                                  ) : null}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    }),
                  ])
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-4 px-1 text-xs text-[#64748B]">
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-3.5 w-1 rounded bg-[#34D399]" /> Confirmed
            </span>
            {clientPermissions.approveAssignmentsMode !== "off" ? (
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block h-3.5 w-1 rounded bg-[#BC8B41]" /> Needs your approval
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block h-3.5 w-1 rounded bg-[#F87171]" /> Agency filling / called out
            </span>
            {clientPermissions.workerDetailsLevel === "creds" ? (
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block h-2 w-2 rounded-full bg-[#C2410C]" /> Credential issue
              </span>
            ) : null}
            <span className="ml-auto">Times are Eastern</span>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F8FAFC] text-xs uppercase tracking-wide text-[#64748B]">
              <tr>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Facility</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Worker</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Role</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Credentials</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Shift time</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Status &amp; Attendance</th>
                <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9]">
              {todayShifts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-sm text-[#64748B]">
                    {loading ? "Loading today's roster…" : "No shifts are scheduled for today."}
                  </td>
                </tr>
              ) : (
                todayShifts.map((shift) => {
                  const log = shift.worker_id
                    ? attendanceByWorkerFacility.get(`${shift.facility_id}:${shift.worker_id}`)
                    : undefined;
                  const att = attendanceBadgeForToday(shift, log, todayKey);
                  const st = clientShiftState(shift, clientPermissions.approveAssignmentsMode);
                  const meta = CLIENT_STATUS_META[st];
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
                      <td className="px-4 py-3.5 text-xs">
                        {!shift.worker_id ? (
                          "—"
                        ) : clientPermissions.workerDetailsLevel === "creds" ? (
                          shift.credential_ok !== false ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
                              <CheckCircle2 className="h-3 w-3" /> Verified
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
                              <AlertTriangle className="h-3 w-3" />
                              {(shift.missing_credentials?.[0] || shift.expired_credentials?.[0] || "Credential issue")}
                            </span>
                          )
                        ) : (
                          <span className="text-[#64748B]">Verified by agency</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium text-[#0F172A]">
                        {shortShiftRange(shift.start_time, shift.end_time)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.badge}`}>
                            {meta.label}
                          </span>
                          {att ? (
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                att.kind === "in"
                                  ? "bg-[#DCFCE7] text-[#166534]"
                                  : att.kind === "done"
                                    ? "bg-[#EFF6FF] text-[#1D4ED8]"
                                    : att.kind === "late" || att.kind === "flag"
                                      ? "bg-[#FEF2F2] text-[#B91C1C]"
                                      : "bg-[#F1F5F9] text-[#475569]"
                              }`}
                            >
                              {att.label}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {shift.worker_id && canFlagAttendance && !shift.attendance_flag ? (
                            <button
                              type="button"
                              onClick={() =>
                                setModal({
                                  kind: "flag",
                                  shift,
                                  defaultType: att?.kind === "late" && att.label.startsWith("No") ? "noshow" : "late",
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-[8px] border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                            >
                              <Flag className="h-3 w-3" aria-hidden />
                              Flag
                            </button>
                          ) : null}
                          {shift.worker_id && canRate ? (
                            <button
                              type="button"
                              onClick={() => setModal({ kind: "rate", shift })}
                              aria-label={`Rate ${shift.worker_name ?? "worker"}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-[#CBD5E1] bg-white text-[#64748B] hover:text-[#BC8B41]"
                            >
                              <Star className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => openShiftDrawer([shift], shift.id)}
                            style={{ borderColor: BRAND_SECONDARY, color: BRAND_SECONDARY }}
                            className="cursor-pointer rounded-[8px] border bg-white px-2.5 py-1 text-xs font-semibold hover:bg-[#F8FAFC]"
                          >
                            View shift
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Slide-over Shift Drawer */}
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
            className="flex h-full w-full max-w-[440px] flex-col border-l border-[#E2E8F0] bg-white shadow-2xl"
          >
            <div
              className="border-b border-white/10 px-5 pb-3.5 pt-4 text-white"
              style={{
                background: `linear-gradient(135deg, ${BRAND_SECONDARY}, color-mix(in srgb, ${BRAND_SECONDARY} 82%, #000000))`,
              }}
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-base font-bold leading-snug !text-white">
                    {activeShift.title} ·{" "}
                    {formatEastern(activeShift.work_date, { weekday: "short", month: "short", day: "numeric" })}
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
                      onClick={() => {
                        setActiveShiftId(s.id);
                        setDrawerMoreOpen(false);
                      }}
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
                      {shortShiftRange(s.start_time, s.end_time)} ·{" "}
                      {s.worker_name && !s.cancelled_at ? s.worker_name.split(" ")[0] : "Open"}
                    </button>
                  ))}
                </div>
              ) : null}

              {(() => {
                const st = clientShiftState(activeShift, clientPermissions.approveAssignmentsMode);
                const meta = CLIENT_STATUS_META[st];
                const isFutureOrToday = activeShift.work_date >= todayKey;
                const att = attendanceBadgeForToday(
                  activeShift,
                  activeShift.worker_id
                    ? attendanceByWorkerFacility.get(`${activeShift.facility_id}:${activeShift.worker_id}`)
                    : undefined,
                  todayKey
                );

                return (
                  <div className="rounded-[12px] border border-[#E2E8F0] bg-white p-4">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-[#0F172A]">
                        {shortShiftRange(activeShift.start_time, activeShift.end_time)}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.badge}`}>
                        {meta.label}
                      </span>
                    </div>

                    {activeShift.status === "callout" ? (
                      <div className="mb-3 rounded-[9px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                        <div className="flex items-center gap-1.5 font-bold">
                          <PhoneOff className="h-3.5 w-3.5" aria-hidden />
                          Call-out reported
                        </div>
                        <div className="mt-0.5">
                          {activeShift.callout_reason || "Your staffing team is filling this slot."}
                        </div>
                      </div>
                    ) : null}

                    <div className="mb-3 flex items-center gap-2.5">
                      {activeShift.worker_name && st !== "cancelled" ? (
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
                              {st === "pending" ? "Proposed by staffing agency" : activeShift.worker_role || activeShift.title}
                              {clientPermissions.workerDetailsLevel === "creds" && activeShift.reliability_score != null
                                ? ` · ${activeShift.reliability_score}% reliability`
                                : ""}
                            </div>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-dashed border-[#94A3B8] bg-[#F1F5F9] text-[#64748B]">
                            <User className="h-3.5 w-3.5" aria-hidden />
                          </span>
                          <div>
                            <div className="text-sm font-bold text-[#0F172A]">
                              {st === "cancelled"
                                ? "Cancelled shift"
                                : st === "requested"
                                  ? "Requested by you"
                                  : "Agency is filling this shift"}
                            </div>
                            <div className="text-xs text-[#64748B]">
                              {st === "cancelled"
                                ? activeShift.cancel_reason || "Cancelled"
                                : fillLineText(activeShift)}
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {clientPermissions.workerDetailsLevel === "creds" &&
                    activeShift.worker_id &&
                    st !== "cancelled" ? (
                      <div className="mb-3 flex flex-wrap gap-1">
                        {activeShift.credential_ok !== false ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
                            <Check className="h-3 w-3" /> Credentials verified
                          </span>
                        ) : (
                          <>
                            {(activeShift.missing_credentials ?? []).map((c) => (
                              <span key={c} className="rounded-full bg-[#FFF7ED] px-2 py-0.5 text-[11px] font-semibold text-[#C2410C]">
                                {c} missing
                              </span>
                            ))}
                            {(activeShift.expired_credentials ?? []).map((c) => (
                              <span key={c} className="rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">
                                {c} expired
                              </span>
                            ))}
                          </>
                        )}
                      </div>
                    ) : null}

                    <div className="mb-3 flex items-center gap-1.5 text-xs text-[#64748B]">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span>
                        {activeShift.facility_name}
                        {activeShift.department_name ? ` · ${activeShift.department_name}` : ""}
                        {clientPermissions.showBillRates && activeShift.bill_rate_per_hour != null
                          ? ` · Bill rate $${activeShift.bill_rate_per_hour}/h`
                          : ""}
                      </span>
                    </div>

                    {att ? (
                      <div className="mb-3 flex items-center gap-1.5 text-xs">
                        <Clock className="h-3.5 w-3.5 text-[#64748B]" aria-hidden />
                        <span className="font-semibold text-[#0F172A]">{att.label}</span>
                      </div>
                    ) : null}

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

                    {/* Action buttons */}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {st === "pending" && canApproveAssign ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleApproveShifts([activeShift.id])}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#155DFC] px-3 text-xs font-semibold text-white hover:bg-[#0F4FD8]"
                          >
                            <Check className="h-3.5 w-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setModal({
                                kind: "decline",
                                shiftId: activeShift.id,
                                workerName: activeShift.worker_name || "Proposed worker",
                                subtitle: `${activeShift.title} · ${activeShift.work_date}`,
                              })
                            }
                            className="inline-flex h-8 items-center rounded-lg border border-[#CBD5E1] px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                          >
                            Decline
                          </button>
                        </>
                      ) : null}

                      {activeShift.worker_id && att && canFlagAttendance && !activeShift.attendance_flag ? (
                        <button
                          type="button"
                          onClick={() => setModal({ kind: "flag", shift: activeShift })}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                        >
                          <Flag className="h-3.5 w-3.5" /> Flag late / no-show
                        </button>
                      ) : null}

                      {canEdit && st !== "cancelled" && isFutureOrToday ? (
                        <button
                          type="button"
                          onClick={() => setModal({ kind: "edit", shift: activeShift })}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] px-3 text-xs font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                      ) : null}

                      {((activeShift.worker_id && canRate) || (canCancel && st !== "cancelled" && isFutureOrToday)) ? (
                        <button
                          type="button"
                          onClick={() => setDrawerMoreOpen((v) => !v)}
                          aria-label="More shift actions"
                          aria-expanded={drawerMoreOpen}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#CBD5E1] text-[#334155] hover:bg-[#F8FAFC]"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>

                    {drawerMoreOpen ? (
                      <div className="mt-2 space-y-1 rounded-xl border border-[#E2E8F0] bg-white p-1.5">
                        {activeShift.worker_id && canRate ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setModal({ kind: "rate", shift: activeShift })}
                              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
                            >
                              <Star className="h-3.5 w-3.5 text-[#64748B]" /> Rate this worker
                            </button>
                            <button
                              type="button"
                              onClick={() => setModal({ kind: "dnr", shift: activeShift })}
                              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                            >
                              <Flag className="h-3.5 w-3.5" /> Do not return
                            </button>
                          </>
                        ) : null}
                        {canCancel && st !== "cancelled" && isFutureOrToday ? (
                          <button
                            type="button"
                            onClick={() => setModal({ kind: "cancel", shift: activeShift })}
                            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Cancel shift
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {st === "pending" && clientPermissions.autoApproveHours > 0 ? (
                      <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#F8FAFC] p-2.5 text-xs text-[#475569]">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Auto-approves after {clientPermissions.autoApproveHours} h if no one decides.
                        </span>
                      </div>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setDrawerDetailsOpen((v) => !v)}
                      aria-expanded={drawerDetailsOpen}
                      className="mt-3 flex w-full items-center gap-1.5 border-t border-[#F1F5F9] pt-3 text-left text-xs font-semibold text-[#334155]"
                    >
                      <ChevronRight className={`h-3.5 w-3.5 transition ${drawerDetailsOpen ? "rotate-90" : ""}`} />
                      <span>Shift details</span>
                      {!drawerDetailsOpen ? (
                        <span className="ml-auto font-normal text-[#64748B]">Notes, tags, break</span>
                      ) : null}
                    </button>

                    {drawerDetailsOpen ? (
                      <dl className="mt-2 grid grid-cols-[100px_1fr] gap-x-3 gap-y-1.5 text-xs">
                        <dt className="text-[#64748B]">Unpaid break</dt>
                        <dd className="font-medium text-[#0F172A]">
                          {activeShift.unpaid_break_minutes ? `${activeShift.unpaid_break_minutes} min` : "None"}
                        </dd>
                        <dt className="text-[#64748B]">Tags</dt>
                        <dd className="text-[#334155]">
                          {activeShift.tags.length ? activeShift.tags.join(", ") : "None"}
                        </dd>
                        <dt className="text-[#64748B]">Notes</dt>
                        <dd className="whitespace-pre-wrap text-[#334155]">
                          {activeShift.notes?.trim() || "None"}
                        </dd>
                      </dl>
                    ) : null}
                  </div>
                );
              })()}

              {!canCreate && !canEdit && !canCancel ? (
                <div className="flex items-start gap-2 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#475569]">
                  <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden />
                  <span>
                    Read-only schedule view. Contact your staffing coordinator to request shift changes or replacements.
                  </span>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      <ClientApprovalsDrawer
        open={approvalsOpen}
        approvals={approvalsList}
        loading={approvalsLoading}
        canAct={canApproveAssign}
        autoApproveHours={clientPermissions.autoApproveHours}
        showCreds={clientPermissions.workerDetailsLevel === "creds"}
        onClose={() => setApprovalsOpen(false)}
        onApprove={handleApproveShifts}
        onDecline={(item) =>
          setModal({
            kind: "decline",
            shiftId: item.shiftId,
            workerName: item.workerName,
            subtitle: `${item.position} · ${item.workDate}`,
          })
        }
      />

      <ClientNotificationsDrawer
        open={notifsOpen}
        notifications={notifications}
        onClose={() => setNotifsOpen(false)}
        onSelectShift={(shiftId) => {
          const found = shifts.find((s) => s.id === shiftId);
          if (found) openShiftDrawer([found], found.id);
        }}
      />

      <ClientScheduleModals
        modal={modal}
        facilities={facilities}
        departments={departments}
        permissions={clientPermissions}
        onClose={() => setModal(null)}
        onSuccess={() => {
          onRefresh?.();
          if (approvalsOpen) void loadApprovals();
        }}
      />
    </div>
  );
}
