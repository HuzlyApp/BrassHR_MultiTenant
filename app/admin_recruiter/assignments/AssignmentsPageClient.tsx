"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, Clock, Plus, Search, X } from "lucide-react";
import { CandidateListAvatar } from "@/app/admin_recruiter/components/CandidateListAvatar";
import {
  CANDIDATES_PAGE_SUBTITLE_CLASS,
  CANDIDATES_PAGE_SUBTITLE_STYLE,
  CANDIDATES_PAGE_TITLE_CLASS,
  CANDIDATES_PAGE_TITLE_STYLE,
} from "@/app/admin_recruiter/candidates/candidates-typography";
import { useModulePermission } from "@/lib/admin/hooks/use-staff-module-access";
import { formatAssignmentDateRange } from "@/lib/assignments/status";
import type {
  AssignmentDisplayStatus,
  AssignmentRecord,
  AssignmentsListResponse,
  BecomingAvailableWorker,
} from "@/lib/assignments/types";
import AssignmentDetailDrawer, { statusBadgeStyle } from "./AssignmentDetailDrawer";
import BecomingAvailableModal from "./BecomingAvailableModal";
import NewAssignmentModal from "./NewAssignmentModal";
import SearchableDropdown, { type SearchableDropdownOption } from "./SearchableDropdown";

type StatusFilter = "all" | AssignmentDisplayStatus;

function AssignmentsSkeleton() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 2 }).map((_, idx) => (
        <div key={`asg-skel-${idx}`} className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
          <div className="flex animate-pulse items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
            <div className="h-4 w-48 rounded bg-[#CBD5E1]" />
            <div className="h-5 w-8 rounded-full bg-[#E2E8F0]" />
          </div>
          {Array.from({ length: 3 }).map((__, rowIdx) => (
            <div key={`asg-skel-row-${rowIdx}`} className="flex animate-pulse items-center gap-4 border-b border-[#F1F5F9] px-5 py-4 last:border-b-0">
              <div className="h-8 w-8 rounded-full bg-[#E2E8F0]" />
              <div className="h-4 w-1/5 rounded bg-[#E2E8F0]" />
              <div className="h-4 w-1/4 rounded bg-[#F1F5F9]" />
              <div className="h-4 w-1/6 rounded bg-[#F1F5F9]" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

  function AssignmentsPageClient() {
  const screenFetch = useScreenFetch();
  const searchParams = useSearchParams();
  const initialFacilityParam = searchParams.get("facility")?.trim() || "all";
  const initialClientParam = searchParams.get("client")?.trim() || "all";

  const { canEdit: canEditOrg, edition: hookEdition } = useModulePermission("organization");

  const [data, setData] = useScreenState<AssignmentsListResponse | null>("AssignmentsPageClient.data", null, true);
  const [loading, setLoading] = useScreenLoading(true, "AssignmentsPageClient.data");
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useScreenState<StatusFilter>("AssignmentsPageClient.statusFilter", "all");
  const [clientFilter, setClientFilter] = useScreenState<string>("AssignmentsPageClient.clientFilter", initialClientParam);
  const [locationFilter, setLocationFilter] = useScreenState<string>("AssignmentsPageClient.locationFilter", initialFacilityParam);
  const [positionFilter, setPositionFilter] = useScreenState<string>("AssignmentsPageClient.positionFilter", "all");
  const [fromDate, setFromDate] = useScreenState<string>("AssignmentsPageClient.fromDate", "");
  const [toDate, setToDate] = useScreenState<string>("AssignmentsPageClient.toDate", "");
  const [searchQuery, setSearchQuery] = useScreenState<string>("AssignmentsPageClient.searchQuery", "");

  // Collapsible group state
  const [collapsed, setCollapsed] = useScreenState<Record<string, boolean>>("AssignmentsPageClient.collapsed", {});

  // Modals / Drawers
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newModalPreset, setNewModalPreset] = useState<{
    workerId?: string | null;
    clientId?: string | null;
    facilityId?: string | null;
    source?: string | null;
  }>({});
  const [selectedAssignment, setSelectedAssignment] = useState<AssignmentRecord | null>(null);
  const [becomingOpen, setBecomingOpen] = useState(false);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await screenFetch("/api/admin/assignments", { cache: "no-store" });
      const json = (await res.json()) as AssignmentsListResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Unable to load assignments.");
      }
      setData(json);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to load assignments.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [screenFetch, setData, setLoading]);
  useScreenRefresh(loadAssignments);

  useEffect(() => {
    void loadAssignments();
  }, [loadAssignments]);

  const edition = data?.edition ?? (hookEdition === "smb" ? "smb" : "staffing");
  const isSmb = edition === "smb";
  const allAssignments = useMemo(() => data?.assignments ?? [], [data]);
  const metadata = useMemo(
    () =>
      data?.metadata ?? {
        clients: [],
        locations: [],
        departments: [],
        positions: [],
        workers: [],
      },
    [data]
  );

  // Filter without status chip first so status counts reflect current client/location/position/date/search filters
  const baseFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allAssignments.filter((a) => {
      if (!isSmb && clientFilter !== "all" && a.clientId !== clientFilter) return false;
      if (locationFilter !== "all" && a.facilityId !== locationFilter) return false;
      if (positionFilter !== "all" && (a.position ?? "") !== positionFilter) return false;
      if (fromDate && a.endDate && a.endDate < fromDate) return false;
      if (toDate && a.startDate && a.startDate > toDate) return false;
      if (q) {
        const haystack = [
          a.workerName,
          a.workerEmail,
          a.clientName,
          a.facilityName,
          a.departmentName,
          a.position,
          a.source,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allAssignments, isSmb, clientFilter, locationFilter, positionFilter, fromDate, toDate, searchQuery]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let startingSoon = 0;
    let endingSoon = 0;
    let ended = 0;
    for (const a of baseFiltered) {
      if (a.displayStatus === "Active") active += 1;
      else if (a.displayStatus === "Starting soon") startingSoon += 1;
      else if (a.displayStatus === "Ending soon") endingSoon += 1;
      else if (a.displayStatus === "Ended") ended += 1;
    }
    return {
      all: baseFiltered.length,
      Active: active,
      "Starting soon": startingSoon,
      "Ending soon": endingSoon,
      Ended: ended,
    };
  }, [baseFiltered]);

  const visibleAssignments = useMemo(() => {
    if (statusFilter === "all") return baseFiltered;
    return baseFiltered.filter((a) => a.displayStatus === statusFilter);
  }, [baseFiltered, statusFilter]);

  // Grouped structure: Staffing -> Client -> Location; SMB -> Location
  const clientGroups = useMemo(() => {
    if (isSmb) {
      const byLoc = new Map<
        string,
        { id: string; name: string; city: string | null; items: AssignmentRecord[] }
      >();
      for (const a of visibleAssignments) {
        const existing = byLoc.get(a.facilityId) ?? {
          id: a.facilityId,
          name: a.facilityName,
          city: a.facilityCity,
          items: [],
        };
        existing.items.push(a);
        byLoc.set(a.facilityId, existing);
      }
      return [
        {
          id: "smb-company",
          name: "Locations",
          locations: [...byLoc.values()].sort((a, b) => a.name.localeCompare(b.name)),
          totalCount: visibleAssignments.length,
        },
      ];
    }

    const byClient = new Map<
      string,
      {
        id: string;
        name: string;
        locations: Map<
          string,
          { id: string; name: string; city: string | null; items: AssignmentRecord[] }
        >;
        totalCount: number;
      }
    >();

    for (const a of visibleAssignments) {
      const cId = a.clientId || "unassigned-client";
      const cName = a.clientName || "Unassigned Client";
      const clientGroup = byClient.get(cId) ?? {
        id: cId,
        name: cName,
        locations: new Map(),
        totalCount: 0,
      };
      const locGroup = clientGroup.locations.get(a.facilityId) ?? {
        id: a.facilityId,
        name: a.facilityName,
        city: a.facilityCity,
        items: [],
      };
      locGroup.items.push(a);
      clientGroup.locations.set(a.facilityId, locGroup);
      clientGroup.totalCount += 1;
      byClient.set(cId, clientGroup);
    }

    return [...byClient.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((cg) => ({
        id: cg.id,
        name: cg.name,
        totalCount: cg.totalCount,
        locations: [...cg.locations.values()].sort((a, b) => a.name.localeCompare(b.name)),
      }));
  }, [isSmb, visibleAssignments]);

  const clientDropdownOptions: SearchableDropdownOption[] = useMemo(
    () =>
      metadata.clients.map((c) => ({
        value: c.id,
        label: c.name,
        subtitle: `${c.locationCount} ${c.locationCount === 1 ? "location" : "locations"}`,
      })),
    [metadata.clients]
  );

  const locationDropdownOptions: SearchableDropdownOption[] = useMemo(
    () =>
      metadata.locations
        .filter((l) => isSmb || clientFilter === "all" || l.clientId === clientFilter)
        .map((l) => ({
          value: l.id,
          label: l.name,
          subtitle: !isSmb && l.clientName ? l.clientName : l.address,
        })),
    [metadata.locations, isSmb, clientFilter]
  );

  const hasActiveFilters = Boolean(
    statusFilter !== "all" ||
      (!isSmb && clientFilter !== "all") ||
      locationFilter !== "all" ||
      positionFilter !== "all" ||
      fromDate ||
      toDate ||
      searchQuery.trim()
  );

  const clearAllFilters = () => {
    setStatusFilter("all");
    setClientFilter("all");
    setLocationFilter("all");
    setPositionFilter("all");
    setFromDate("");
    setToDate("");
    setSearchQuery("");
  };

  const openNewAssignment = (preset?: {
    workerId?: string | null;
    clientId?: string | null;
    facilityId?: string | null;
    source?: string | null;
  }) => {
    setNewModalPreset({
      workerId: preset?.workerId ?? null,
      clientId: preset?.clientId ?? (clientFilter !== "all" ? clientFilter : null),
      facilityId: preset?.facilityId ?? (locationFilter !== "all" ? locationFilter : null),
      source: preset?.source ?? null,
    });
    setNewModalOpen(true);
  };

  const handleRedeployFromDrawer = (assignment: AssignmentRecord) => {
    setSelectedAssignment(null);
    openNewAssignment({
      workerId: assignment.workerId,
      clientId: null,
      facilityId: null,
      source: "Redeployment",
    });
  };

  const handleRedeployFromBecoming = (worker: BecomingAvailableWorker) => {
    setBecomingOpen(false);
    openNewAssignment({
      workerId: worker.workerId,
      clientId: null,
      facilityId: null,
      source: "Redeployment",
    });
  };

  const statusChips: Array<{ key: StatusFilter; label: string; dotClass?: string }> = [
    { key: "all", label: "All" },
    { key: "Active", label: "Active", dotClass: "bg-emerald-500" },
    { key: "Starting soon", label: "Starting soon", dotClass: "bg-blue-500" },
    { key: "Ending soon", label: "Ending soon", dotClass: "bg-amber-500" },
    { key: "Ended", label: "Ended", dotClass: "bg-slate-400" },
  ];

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="min-w-0 overflow-x-hidden px-4 pb-10 pt-5 sm:px-6 sm:pt-6 lg:px-8">
      {/* Page Header */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#64748B]">
            {isSmb ? "Locations ›" : "Clients ›"}
          </p>
          <h1 className={`mt-1 ${CANDIDATES_PAGE_TITLE_CLASS}`} style={CANDIDATES_PAGE_TITLE_STYLE}>
            Assignments
          </h1>
          <p className={`mt-1 ${CANDIDATES_PAGE_SUBTITLE_CLASS}`} style={CANDIDATES_PAGE_SUBTITLE_STYLE}>
            {isSmb
              ? "Who works where: Location › Department › Position."
              : "Who is placed where: Client › Location › Department › Position. No pay processing here; approved timesheets export to payroll."}
          </p>
        </div>

        {canEditOrg ? (
          <button
            type="button"
            onClick={() => openNewAssignment()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-semibold text-white shadow-xs transition hover:opacity-90"
          >
            <Plus className="h-4 w-4 shrink-0" />
            New assignment
          </button>
        ) : null}
      </div>

      {/* Status Filter Pills + Becoming Available */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
          {statusChips.map((chip) => {
            const active = statusFilter === chip.key;
            const count = statusCounts[chip.key];
            return (
              <button
                key={chip.key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(chip.key)}
                className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition ${
                  active
                    ? "border-[color:var(--brand-primary)] bg-[color:var(--brand-primary)] text-white shadow-xs"
                    : "border-[#CBD5E1] bg-white text-[#334155] hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
                }`}
              >
                {chip.dotClass && !active ? (
                  <span className={`h-2 w-2 rounded-full ${chip.dotClass}`} aria-hidden />
                ) : null}
                <span>{chip.label}</span>
                <span
                  className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    active ? "bg-white/20 text-white" : "bg-[#F1F5F9] text-[#475569]"
                  }`}
                >
                  {loading ? "–" : count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setBecomingOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8E0EA] bg-white px-3 text-xs font-semibold text-[color:var(--brand-primary)] transition hover:bg-[#F8FAFC]"
        >
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>Becoming available</span>
          {data && data.counts.becomingAvailable > 0 ? (
            <span className="rounded-full bg-[#FFFBEB] px-1.5 py-0.5 text-[11px] font-semibold text-[#B45309]">
              {data.counts.becomingAvailable}
            </span>
          ) : null}
        </button>
      </div>

      {/* Filter Toolbar Card */}
      <div className="mb-6 rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs sm:p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-12 lg:items-center">
          {isSmb ? null : (
            <div className="lg:col-span-3">
              <SearchableDropdown
                label="Filter by client"
                value={clientFilter}
                options={clientDropdownOptions}
                placeholder="All clients"
                searchPlaceholder="Search clients..."
                allowClear
                clearLabel="All clients"
                onChange={(val) => {
                  setClientFilter(val);
                  if (val !== "all" && locationFilter !== "all") {
                    const loc = metadata.locations.find((l) => l.id === locationFilter);
                    if (loc && loc.clientId !== val) {
                      setLocationFilter("all");
                    }
                  }
                }}
              />
            </div>
          )}

          <div className={isSmb ? "lg:col-span-3" : "lg:col-span-2"}>
            <SearchableDropdown
              label="Filter by location"
              value={locationFilter}
              options={locationDropdownOptions}
              placeholder="All Locations"
              searchPlaceholder="Search locations..."
              allowClear
              clearLabel="All Locations"
              onChange={setLocationFilter}
            />
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Position"
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none transition hover:border-[#94A3B8] focus:border-[color:var(--brand-primary)]"
            >
              <option value="all">All positions</option>
              {metadata.positions.map((pos) => (
                <option key={pos} value={pos}>
                  {pos}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 lg:col-span-3">
            <label className="relative block">
              <span className="sr-only">From date</span>
              <input
                type="date"
                aria-label="From"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                title="From date"
                className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
              />
            </label>
            <label className="relative block">
              <span className="sr-only">To date</span>
              <input
                type="date"
                aria-label="To"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                title="To date"
                className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-2.5 text-xs text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
              />
            </label>
          </div>

          <div className={isSmb ? "lg:col-span-4" : "lg:col-span-2"}>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search people, Locations..."
                aria-label="Search people, Locations, positions"
                className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white py-2 pl-9 pr-3 text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)]"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5 text-xs text-[#64748B]">
          <div className="flex items-center gap-3">
            <span>
              {loading
                ? "Loading assignments..."
                : `${visibleAssignments.length} ${visibleAssignments.length === 1 ? "assignment" : "assignments"} shown`}
            </span>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 font-semibold text-[color:var(--brand-primary)] hover:underline"
              >
                <X className="h-3.5 w-3.5" />
                Clear filters
              </button>
            ) : null}
          </div>
          {clientGroups.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                const anyCollapsed = Object.values(collapsed).some(Boolean);
                setCollapsed(anyCollapsed ? {} : Object.fromEntries(
                  clientGroups.flatMap((cg) => [
                    [`c:${cg.id}`, true],
                    ...cg.locations.map((lg) => [`l:${cg.id}:${lg.id}`, true]),
                  ])
                ));
              }}
              className="font-medium text-[#475569] hover:text-[#0F172A]"
            >
              {Object.values(collapsed).some(Boolean) ? "Expand all" : "Collapse all"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Error State */}
      {error ? (
        <div className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAssignments()}
            className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            Retry
          </button>
        </div>
      ) : null}

      {/* Content */}
      {loading ? (
        <AssignmentsSkeleton />
      ) : visibleAssignments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white px-6 py-14 text-center">
          <p className="text-base font-semibold text-[#0F172A]">
            {allAssignments.length === 0
              ? "No assignments yet"
              : "No assignments match these filters"}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#64748B]">
            {allAssignments.length === 0
              ? "Create your first assignment to place a worker at a location with a department, position, and dates."
              : "Try adjusting your status, client, location, or date filters."}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] hover:bg-[#F8FAFC]"
              >
                Clear filters
              </button>
            ) : null}
            {canEditOrg ? (
              <button
                type="button"
                onClick={() => openNewAssignment()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-semibold text-white hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                New assignment
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {clientGroups.map((clientGroup) => {
            const clientCollapsed = Boolean(collapsed[`c:${clientGroup.id}`]);
            return (
              <section
                key={clientGroup.id}
                className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs"
              >
                {isSmb ? null : (
                  <button
                    type="button"
                    aria-expanded={!clientCollapsed}
                    onClick={() => toggleGroup(`c:${clientGroup.id}`)}
                    className="flex w-full items-center gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5 text-left transition hover:bg-[#F1F5F9]"
                  >
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[#64748B] transition ${clientCollapsed ? "-rotate-90" : ""}`}
                    />
                    <span className="text-sm font-semibold text-[#0F172A]">
                      {clientGroup.name}
                    </span>
                    <span className="text-xs text-[#64748B]">
                      {clientGroup.locations.length}{" "}
                      {clientGroup.locations.length === 1 ? "Location" : "Locations"}
                    </span>
                    <span className="ml-auto inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-[#E2E8F0] bg-white px-2 text-xs font-semibold tabular-nums text-[#334155]">
                      {clientGroup.totalCount}
                    </span>
                  </button>
                )}

                {clientCollapsed ? null : (
                  <div className="divide-y divide-[#E2E8F0]">
                    {clientGroup.locations.map((locGroup) => {
                      const locKey = `l:${clientGroup.id}:${locGroup.id}`;
                      const locCollapsed = Boolean(collapsed[locKey]);
                      return (
                        <div key={locGroup.id}>
                          <button
                            type="button"
                            aria-expanded={!locCollapsed}
                            onClick={() => toggleGroup(locKey)}
                            className={`flex w-full items-center gap-2.5 px-5 py-3 text-left transition hover:bg-[#F8FAFC] ${
                              isSmb ? "bg-[#F8FAFC]" : "bg-white pl-8"
                            }`}
                          >
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 text-[#64748B] transition ${locCollapsed ? "-rotate-90" : ""}`}
                            />
                            <span className="text-sm font-semibold text-[#1E293B]">
                              {locGroup.name}
                            </span>
                            {locGroup.city ? (
                              <span className="hidden text-xs text-[#64748B] sm:inline">
                                · {locGroup.city}
                              </span>
                            ) : null}
                            <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F1F5F9] px-2 text-xs font-medium tabular-nums text-[#475569]">
                              {locGroup.items.length}
                            </span>
                          </button>

                          {locCollapsed ? null : (
                            <div className="overflow-x-auto border-t border-[#F1F5F9]">
                              <table className="min-w-[780px] w-full border-collapse">
                                <thead>
                                  <tr className="border-b border-[#E2E8F0] bg-[#FAFCFE] text-left text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748B]">
                                    <th className="py-2.5 pl-8 pr-4">
                                      {isSmb ? "Worker" : "Worker"}
                                    </th>
                                    <th className="px-4 py-2.5">Department › Position</th>
                                    <th className="px-4 py-2.5">Dates</th>
                                    <th className="px-4 py-2.5">Status</th>
                                    <th className="px-4 py-2.5 pr-6">Source</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#F1F5F9]">
                                  {locGroup.items.map((item) => {
                                    const pathTop = [
                                      !isSmb ? item.clientName : null,
                                      item.facilityName,
                                    ]
                                      .filter(Boolean)
                                      .join(" › ");
                                    const pathBottom = [
                                      item.departmentName,
                                      item.position,
                                    ]
                                      .filter(Boolean)
                                      .join(" › ");

                                    return (
                                      <tr
                                        key={item.id}
                                        onClick={() => setSelectedAssignment(item)}
                                        className="cursor-pointer transition hover:bg-[#F8FAFC]"
                                      >
                                        <td className="py-3.5 pl-8 pr-4 align-middle">
                                          <div className="flex items-center gap-3">
                                            <CandidateListAvatar name={item.workerName} size="sm" />
                                            <div className="min-w-0">
                                              <div className="truncate text-sm font-semibold text-[#0F172A]">
                                                {item.workerName}
                                              </div>
                                              {item.shiftPattern ? (
                                                <div className="truncate text-xs text-[#64748B]">
                                                  {item.shiftPattern}
                                                </div>
                                              ) : null}
                                            </div>
                                          </div>
                                        </td>
                                        <td className="px-4 py-3.5 align-middle">
                                          {pathTop ? (
                                            <div className="text-xs text-[#64748B]">{pathTop}</div>
                                          ) : null}
                                          <div className="text-sm font-medium text-[#1E293B]">
                                            {pathBottom || "—"}
                                          </div>
                                        </td>
                                        <td className="px-4 py-3.5 align-middle text-sm text-[#334155]">
                                          <div>{formatAssignmentDateRange(item.startDate, item.endDate)}</div>
                                          {item.displayStatus === "Ending soon" &&
                                          item.daysUntilEnd !== null ? (
                                            <div className="mt-0.5 text-xs font-medium text-[#B45309]">
                                              {item.daysUntilEnd === 0
                                                ? "Ends today"
                                                : `Ends in ${item.daysUntilEnd}d`}
                                            </div>
                                          ) : item.displayStatus === "Starting soon" &&
                                            item.daysUntilStart !== null ? (
                                            <div className="mt-0.5 text-xs font-medium text-[#1D4ED8]">
                                              Starts in {item.daysUntilStart}d
                                            </div>
                                          ) : null}
                                        </td>
                                        <td className="px-4 py-3.5 align-middle">
                                          <span
                                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeStyle(item.displayStatus)}`}
                                          >
                                            {item.displayStatus}
                                          </span>
                                        </td>
                                        <td className="px-4 py-3.5 pr-6 align-middle text-xs font-medium text-[#475569]">
                                          {item.source}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* New Assignment Modal (Dropdown-wise) */}
      <NewAssignmentModal
        open={newModalOpen}
        edition={edition}
        metadata={metadata}
        initialWorkerId={newModalPreset.workerId}
        initialClientId={newModalPreset.clientId}
        initialFacilityId={newModalPreset.facilityId}
        initialSource={newModalPreset.source}
        onClose={() => setNewModalOpen(false)}
        onCreated={loadAssignments}
      />

      {/* Assignment Detail Drawer */}
      <AssignmentDetailDrawer
        assignment={selectedAssignment}
        edition={edition}
        metadata={metadata}
        canEdit={canEditOrg}
        onClose={() => setSelectedAssignment(null)}
        onUpdated={loadAssignments}
        onRedeploy={handleRedeployFromDrawer}
        onOpenBecomingAvailable={() => {
          setSelectedAssignment(null);
          setBecomingOpen(true);
        }}
      />

      {/* Becoming Available Modal */}
      <BecomingAvailableModal
        open={becomingOpen}
        edition={edition}
        workers={data?.becomingAvailable ?? []}
        canEdit={canEditOrg}
        onClose={() => setBecomingOpen(false)}
        onRedeploy={handleRedeployFromBecoming}
      />
    </div>
  );
}

export default withScreenCache("assignments", AssignmentsPageClient, "AssignmentsPageClient.data");
