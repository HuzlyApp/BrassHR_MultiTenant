"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { Building2, Plus, Search } from "lucide-react";
import BrandedSvgIcon from "@/app/components/BrandedSvgIcon";
import CreateFacilityModal from "@/app/admin_recruiter/components/CreateFacilityModal";
import AssignCandidateToFacilityModal from "@/app/admin_recruiter/components/AssignCandidateToFacilityModal";
import { CandidatesViewToggle } from "@/app/admin_recruiter/components/CandidatesListShell";
import { CandidateListAvatar } from "@/app/admin_recruiter/components/CandidateListAvatar";
import {
  CANDIDATES_PAGE_SUBTITLE_CLASS,
  CANDIDATES_PAGE_SUBTITLE_STYLE,
  CANDIDATES_PAGE_TITLE_CLASS,
  CANDIDATES_PAGE_TITLE_STYLE,
} from "@/app/admin_recruiter/candidates/candidates-typography";
import { candidateStatusBadgeClassName } from "@/app/admin_recruiter/candidates/candidate-status-badge";
import { filterFacilitiesBySearch } from "@/lib/facilities/facility-management-service";
import type { FacilityAssignedWorker, FacilityManagementItem } from "@/lib/facilities/types";
import { useModulePermission } from "@/lib/admin/hooks/use-staff-module-access";
import FacilityRoster from "./FacilityRoster";

const BRAND_ICON = "var(--brand-primary)";
const FACILITY_CARD_GRID_CLASS = "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";
const CANDIDATE_CARD_GRID_CLASS = "grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3";

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { timeZone: "America/New_York", 
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function titleCaseStatus(value: string | null | undefined) {
  const v = (value || "").trim();
  if (!v) return "—";
  const low = v.toLowerCase();
  return low.slice(0, 1).toUpperCase() + low.slice(1);
}

function workerName(worker: FacilityAssignedWorker) {
  const name = `${worker.firstName ?? ""} ${worker.lastName ?? ""}`.trim();
  return name || "Unnamed candidate";
}

function FacilityCardSkeleton() {
  return (
    <div className="animate-pulse rounded-xl border border-[#E5E7EB] bg-white p-4">
      <div className="mb-3 h-5 w-2/3 rounded bg-[#E5E7EB]" />
      <div className="mb-2 h-4 w-full rounded bg-[#F3F4F6]" />
      <div className="h-4 w-1/2 rounded bg-[#F3F4F6]" />
    </div>
  );
}

function AssignedCandidateCardSkeleton() {
  return (
    <div className="animate-pulse rounded-lg border border-[#e3ecea] bg-white p-3.5">
      <div className="flex items-start gap-3">
        <div className="h-8 w-8 rounded-full bg-[#E5E7EB]" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="h-4 w-2/3 rounded bg-[#E5E7EB]" />
          <div className="h-3 w-1/3 rounded bg-[#F3F4F6]" />
        </div>
      </div>
      <div className="mt-3 h-px bg-[#E5E7EB]" />
      <div className="mt-3 space-y-2">
        <div className="h-3 w-full rounded bg-[#F3F4F6]" />
        <div className="h-3 w-4/5 rounded bg-[#F3F4F6]" />
      </div>
    </div>
  );
}

function formatAssignedDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const date = d.toLocaleDateString("en-US", { timeZone: "America/New_York", 
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const time = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", 
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${date} • ${time}`;
}

function formatDateShort(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { timeZone: "America/New_York", 
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function AssignedCandidateListSkeleton() {
  return (
    <div className="overflow-hidden rounded-md border border-[#E5E7EB]">
      <div className="animate-pulse space-y-0">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={`list-skeleton-${index}`} className="flex gap-4 border-b border-[#E5E7EB] px-4 py-4 last:border-b-0">
            <div className="h-8 w-8 rounded-full bg-[#E5E7EB]" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-1/3 rounded bg-[#E5E7EB]" />
              <div className="h-3 w-1/4 rounded bg-[#F3F4F6]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AssignedCandidateListRow({ worker }: { worker: FacilityAssignedWorker }) {
  const name = workerName(worker);
  const statusLabel = titleCaseStatus(worker.status);

  return (
    <div className="border-b border-[#E5E7EB] p-4 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <CandidateListAvatar name={name} />
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-black">{name}</div>
            <div className="mt-0.5 text-xs text-[#6B7280]">{worker.jobRole || "No role"}</div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-xl px-2 py-0.5 text-[10px] font-semibold ${candidateStatusBadgeClassName(worker.status ?? "")}`}
          >
            {statusLabel}
          </span>
          <Link
            href={`/admin_recruiter/new/profile/${worker.workerId}`}
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#4e6462] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_8%,white)]"
            aria-label="View profile"
          >
            <BrandedSvgIcon src="/icons/admin-recruiter/eye.svg" className="h-4 w-4" color={BRAND_ICON} />
          </Link>
        </div>
      </div>

      <div className="mt-3 space-y-1.5 text-xs text-[#4B5563]">
        <div className="flex items-start gap-2">
          <BrandedSvgIcon
            src="/icons/admin-recruiter/location-marker.svg"
            className="mt-0.5 h-4 w-4 shrink-0"
            color={BRAND_ICON}
          />
          <span className="leading-snug">{worker.location}</span>
        </div>
        <div className="flex items-center gap-2">
          <BrandedSvgIcon src="/icons/admin-recruiter/calendar.svg" className="h-4 w-4 shrink-0" color={BRAND_ICON} />
          <span>Assigned {formatDateShort(worker.assignedAt)}</span>
        </div>
      </div>
    </div>
  );
}

function AssignedCandidateList({ workers }: { workers: FacilityAssignedWorker[] }) {
  return (
    <>
      <div className="overflow-hidden rounded-md border border-[#E5E7EB] md:hidden">
        {workers.map((worker) => (
          <AssignedCandidateListRow key={worker.assignmentId} worker={worker} />
        ))}
      </div>

      <div className="hidden overflow-hidden rounded-md border border-[#E5E7EB] md:block">
        <div className="overflow-auto">
        <table className="min-w-[760px] w-full border-collapse">
          <thead className="bg-[#F3F4F6]">
            <tr className="border-b border-[#E5E7EB]">
              <th className="border-r border-[#E5E7EB] bg-[#F3F4F6] px-4 py-3 text-left text-sm font-medium uppercase tracking-[0.08em] text-black first:pl-6">
                Name
              </th>
              <th className="border-r border-[#E5E7EB] bg-[#F3F4F6] px-4 py-3 text-left text-sm font-medium uppercase tracking-[0.08em] text-black">
                Job Role
              </th>
              <th className="border-r border-[#E5E7EB] bg-[#F3F4F6] px-4 py-3 text-left text-sm font-medium uppercase tracking-[0.08em] text-black">
                Status
              </th>
              <th className="border-r border-[#E5E7EB] bg-[#F3F4F6] px-4 py-3 text-left text-sm font-medium uppercase tracking-[0.08em] text-black">
                Location
              </th>
              <th className="min-w-[140px] whitespace-nowrap border-r border-[#E5E7EB] bg-[#F3F4F6] px-4 py-3 text-left text-sm font-medium uppercase tracking-[0.08em] text-black">
                Assigned
              </th>
              <th className="bg-[#F3F4F6] px-4 py-3 text-left text-sm font-medium uppercase tracking-[0.08em] text-black last:pr-6">
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {workers.map((worker) => {
              const name = workerName(worker);
              const statusLabel = titleCaseStatus(worker.status);

              return (
                <tr key={worker.assignmentId} className="border-b border-[#E9EDF3] hover:bg-[#F9FBFB]">
                  <td className="border-r border-[#EEF2F7] px-4 py-4 align-middle first:pl-6">
                    <div className="flex min-w-0 items-center gap-3">
                      <CandidateListAvatar name={name} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-black">{name}</div>
                      </div>
                      <div className="ml-auto flex shrink-0 items-center gap-1.5">
                        <Link
                          href={`/admin_recruiter/new/profile/${worker.workerId}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md transition hover:bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)]"
                          aria-label="View profile"
                        >
                          <BrandedSvgIcon src="/icons/admin-recruiter/eye.svg" className="h-4 w-4" color={BRAND_ICON} />
                        </Link>
                      </div>
                    </div>
                  </td>
                  <td className="border-r border-[#EEF2F7] px-4 py-4 align-middle text-sm text-[#374151]">
                    {worker.jobRole || "—"}
                  </td>
                  <td className="border-r border-[#EEF2F7] px-4 py-4 align-middle">
                    <div className="flex w-full justify-center">
                      <span
                        className={`inline-flex items-center rounded-xl px-2.5 py-0.5 text-sm font-medium ${candidateStatusBadgeClassName(worker.status ?? "")}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                  </td>
                  <td className="border-r border-[#EEF2F7] px-4 py-4 align-middle text-sm text-[#4B5563]">
                    {worker.location}
                  </td>
                  <td className="min-w-[140px] whitespace-nowrap border-r border-[#EEF2F7] px-4 py-4 align-middle text-sm text-[#374151]">
                    {formatDateShort(worker.assignedAt)}
                  </td>
                  <td className="px-4 py-4 align-middle last:pr-6">
                    <Link
                      href={`/admin_recruiter/new/profile/${worker.workerId}`}
                      className="inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-(--brand-primary) px-4 text-sm font-semibold text-white transition hover:opacity-90"
                    >
                      View profile
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
    </>
  );
}

function AssignedCandidateCard({ worker }: { worker: FacilityAssignedWorker }) {
  const name = workerName(worker);
  const statusLabel = titleCaseStatus(worker.status);

  return (
    <div className="rounded-lg border border-[#e3ecea] bg-white p-3.5 transition-shadow hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <CandidateListAvatar name={name} />
          <div className="min-w-0">
            <div className="truncate text-sm font-normal text-black">{name}</div>
            <div className="mt-0.5 truncate text-[10px] text-[#6B7280]">{worker.jobRole || "No role"}</div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            href={`/admin_recruiter/new/profile/${worker.workerId}`}
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#4e6462] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_8%,white)]"
            aria-label="View profile"
          >
            <BrandedSvgIcon src="/icons/admin-recruiter/eye.svg" className="h-4 w-4" color={BRAND_ICON} />
          </Link>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
        <div className="flex items-center gap-1.5 text-[11px] text-[#6f8380]">
          <BrandedSvgIcon src="/icons/admin-recruiter/calendar.svg" className="h-4 w-4" color={BRAND_ICON} />
          <span>{formatAssignedDateTime(worker.assignedAt)}</span>
        </div>
        <span
          className={`inline-flex items-center rounded-xl px-2 py-0.5 text-[10px] font-semibold ${candidateStatusBadgeClassName(worker.status ?? "")}`}
        >
          {statusLabel}
        </span>
      </div>

      <div className="mt-3 space-y-1.5 text-[11px] text-[#4f6462]">
        <div className="flex items-start gap-2.5">
          <BrandedSvgIcon src="/icons/admin-recruiter/target.svg" className="h-4 w-4 shrink-0" color={BRAND_ICON} />
          <span className="truncate text-black">{worker.jobRole || "—"}</span>
        </div>
        <div className="flex items-start gap-2.5">
          <BrandedSvgIcon
            src="/icons/admin-recruiter/location-marker.svg"
            className="h-4 w-4 shrink-0"
            color={BRAND_ICON}
          />
          <span className="leading-snug text-black">{worker.location}</span>
        </div>
      </div>
    </div>
  );
}

export default function FacilitiesPage() {
  const clientId = useSearchParams().get("client")?.trim() || "";
  const { canEdit: canEditOrganization, canDelete: canDeleteOrganization } = useModulePermission("organization");
  const [facilities, setFacilities] = useState<FacilityManagementItem[]>([]);
  const [loadingFacilities, setLoadingFacilities] = useState(true);
  const [facilitiesError, setFacilitiesError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | null>(null);
  const [assignedWorkers, setAssignedWorkers] = useState<FacilityAssignedWorker[]>([]);
  const [assignmentToRemove, setAssignmentToRemove] = useState("");
  const [unassigning, setUnassigning] = useState(false);
  const [loadingAssignments, setLoadingAssignments] = useState(false);
  const [assignmentsError, setAssignmentsError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editingFacility, setEditingFacility] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [mutationBusy, setMutationBusy] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [showAssignCandidateModal, setShowAssignCandidateModal] = useState(false);
  const [assignedCandidatesView, setAssignedCandidatesView] = useState<"card" | "list">("card");

  const loadFacilities = useCallback(async () => {
    setLoadingFacilities(true);
    setFacilitiesError(null);
    try {
      const query = new URLSearchParams();
      if (clientId) query.set("client", clientId);
      if (showArchived) query.set("archived", "1");
      const res = await fetch(`/api/admin/facilities?${query}`, { cache: "no-store" });
      const json = (await res.json()) as {
        facilities?: FacilityManagementItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Unable to load facilities.");
      setFacilities(json.facilities ?? []);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load facilities.";
      console.error("[FacilitiesPage] load facilities failed", error);
      setFacilitiesError(message);
      setFacilities([]);
    } finally {
      setLoadingFacilities(false);
    }
  }, [clientId, showArchived]);

  const loadAssignments = useCallback(async (facilityId: string) => {
    setLoadingAssignments(true);
    setAssignmentsError(null);
    try {
      const res = await fetch(`/api/admin/facilities/${encodeURIComponent(facilityId)}/assignments`, {
        cache: "no-store",
      });
      const json = (await res.json()) as { workers?: FacilityAssignedWorker[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Unable to load assigned candidates.");
      setAssignedWorkers(json.workers ?? []);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load assigned candidates.";
      console.error("[FacilitiesPage] load assignments failed", error);
      setAssignmentsError(message);
      setAssignedWorkers([]);
    } finally {
      setLoadingAssignments(false);
    }
  }, []);

  useEffect(() => {
    void loadFacilities();
  }, [loadFacilities]);

  useEffect(() => {
    setAssignmentToRemove("");
    if (!selectedFacilityId) {
      setAssignedWorkers([]);
      setAssignmentsError(null);
      return;
    }
    void loadAssignments(selectedFacilityId);
  }, [selectedFacilityId, loadAssignments]);

  const filteredFacilities = useMemo(
    () => filterFacilitiesBySearch(facilities, searchQuery),
    [facilities, searchQuery]
  );

  async function unassignWorker() {
    if (!selectedFacilityId || !assignmentToRemove || unassigning) return;
    const worker = assignedWorkers.find((item) => item.assignmentId === assignmentToRemove);
    if (!worker || !window.confirm(`Unassign ${workerName(worker)} from this facility?`)) return;
    setUnassigning(true);
    try {
      const response = await fetch(`/api/admin/facilities/${encodeURIComponent(selectedFacilityId)}/assignments`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assignmentId: assignmentToRemove }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not unassign worker.");
      setAssignmentToRemove("");
      await Promise.all([loadFacilities(), loadAssignments(selectedFacilityId)]);
      toast.success("Worker unassigned from facility.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not unassign worker."); }
    finally { setUnassigning(false); }
  }

  const selectedFacility = useMemo(
    () => facilities.find((facility) => facility.id === selectedFacilityId) ?? null,
    [facilities, selectedFacilityId]
  );

  async function updateFacility(action: "edit" | "archive" | "restore") {
    if (!selectedFacility || mutationBusy) return;
    if (action !== "edit" && !window.confirm(`${action === "archive" ? "Archive" : "Restore"} ${selectedFacility.name}? Existing assignments and history will be preserved.`)) return;
    setMutationBusy(true);
    setMutationError(null);
    try {
      const response = await fetch(`/api/admin/facilities/${encodeURIComponent(selectedFacility.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, name: editName, phone: editPhone }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not update facility.");
      setEditingFacility(false);
      await loadFacilities();
      toast.success(action === "edit" ? "Facility updated." : action === "archive" ? "Facility archived." : "Facility restored.");
    } catch (error) { setMutationError(error instanceof Error ? error.message : "Could not update facility."); }
    finally { setMutationBusy(false); }
  }

  useEffect(() => {
    if (selectedFacilityId && !facilities.some((facility) => facility.id === selectedFacilityId)) {
      setSelectedFacilityId(null);
    }
  }, [facilities, selectedFacilityId]);

  const facilitiesEmptyMessage = useMemo(() => {
    if (facilities.length === 0) return "No facilities found. Create a facility to get started.";
    if (searchQuery.trim()) return "No facilities match your search.";
    return "No facilities found.";
  }, [facilities.length, searchQuery]);

  return (
    <div className="min-w-0 overflow-x-hidden px-4 pb-6 pt-4 sm:px-5 sm:pb-8 sm:pt-5 lg:px-8">
      <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className={CANDIDATES_PAGE_TITLE_CLASS} style={CANDIDATES_PAGE_TITLE_STYLE}>
            Locations
          </h1>
          <p className={CANDIDATES_PAGE_SUBTITLE_CLASS} style={CANDIDATES_PAGE_SUBTITLE_STYLE}>
            View locations and assigned workers
          </p>
        </div>
        {canEditOrganization ? (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="hidden h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-(--brand-primary) px-4 text-sm font-semibold text-white transition hover:opacity-90 sm:inline-flex"
          >
            <Plus className="h-4 w-4 shrink-0" />
            Create Facility
          </button>
        ) : null}
      </div>

      <div className="mb-4 flex flex-col gap-2 sm:mb-5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        {/* Search first on mobile; middle on desktop */}
        <div className="relative order-1 min-w-0 w-full sm:order-2 sm:max-w-md sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search locations"
            className="h-11 w-full rounded-lg border border-[#D8E0EA] bg-white py-2 pl-9 pr-3 text-base text-black outline-none placeholder:text-[#94A3B8] focus:border-(--brand-primary) focus:bg-white focus:text-black sm:h-10 sm:text-sm"
          />
        </div>

        {/* Mobile: Archive left + Create right on one row. Desktop: Archive only (Create stays in page header). */}
        <div className="order-2 grid grid-cols-2 gap-2 sm:order-1 sm:contents">
          <button
            type="button"
            aria-pressed={showArchived}
            className="inline-flex h-11 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-2 text-center text-xs font-medium text-[#0F172A] sm:h-auto sm:justify-start sm:px-3 sm:py-2 sm:text-left sm:text-sm"
            onClick={() => {
              setShowArchived((value) => !value);
              setEditingFacility(false);
              setMutationError(null);
            }}
          >
            {showArchived ? "Show active facilities" : "Show archived facilities"}
          </button>
          {canEditOrganization ? (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-(--brand-primary) px-2 text-xs font-semibold text-white transition hover:opacity-90 sm:hidden"
              aria-label="Create Facility"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Create Facility</span>
            </button>
          ) : null}
        </div>

        <div className="order-3 text-sm text-[#64748B] sm:shrink-0">
          {loadingFacilities ? "Loading..." : `${filteredFacilities.length} facilities`}
        </div>
      </div>

      {facilitiesError ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {facilitiesError}
        </div>
      ) : null}

      <div className="flex flex-col gap-4 sm:gap-6">
        <section className="rounded-xl border border-[#E5E7EB] bg-white p-3 sm:p-4 lg:p-5">
          <h2 className="mb-3 text-base font-semibold text-[#111827] sm:mb-4 sm:text-lg">All Facilities</h2>

          {loadingFacilities ? (
            <div className={FACILITY_CARD_GRID_CLASS}>
              {Array.from({ length: 4 }).map((_, index) => (
                <FacilityCardSkeleton key={`facility-skeleton-${index}`} />
              ))}
            </div>
          ) : filteredFacilities.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-6 py-10 text-center text-sm text-[#6B7280]">
              {facilitiesEmptyMessage}
            </div>
          ) : (
            <div className={FACILITY_CARD_GRID_CLASS}>
              {filteredFacilities.map((facility) => {
                const selected = facility.id === selectedFacilityId;
                return (
                  <button
                    key={facility.id}
                    type="button"
                    disabled={mutationBusy}
                    onClick={() => { setSelectedFacilityId(facility.id); setEditingFacility(false); setMutationError(null); }}
                    className={`h-auto w-full rounded-xl border p-3.5 text-left transition sm:p-4 ${
                      selected
                        ? "border-(--brand-primary) bg-[#F0FDFA] shadow-[0_0_0_1px_var(--brand-primary)]"
                        : "border-[#E5E7EB] bg-white hover:border-[#CBD5E1] hover:bg-[#FAFAFA]"
                    }`}
                  >
                    <div className="mb-3 flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F2F4F7] text-(--brand-primary)">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-base font-semibold break-words text-[#111827]">{facility.name}</div>
                        <div className="mt-1 text-sm leading-snug break-words text-[#6B7280]">
                          {facility.address || "No address on file"}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-start gap-2 text-xs text-[#64748B] sm:flex-row sm:flex-wrap sm:items-center">
                      {facility.facilityType ? (
                        <span className="rounded-full bg-[#F3F4F6] px-2 py-1">{facility.facilityType}</span>
                      ) : null}
                      <span className="rounded-full bg-[#ECFDF5] px-2 py-1 text-[#047857]">
                        <span className="sm:hidden">Workers: {facility.assignedCount}</span>
                        <span className="hidden sm:inline">Assigned workers: {facility.assignedCount}</span>
                      </span>
                      <span className="text-[#94A3B8] sm:text-[#64748B]">Created {formatDate(facility.createdAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#E5E7EB] bg-white p-3 sm:p-4 lg:p-5">
          {!selectedFacility ? (
            <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-8 text-center text-sm text-[#6B7280] sm:px-6 sm:py-10">
              Select a facility to view its applicants, workers, and managers.
            </div>
          ) : (
            <>
              <div className="mb-4 border-b border-[#E5E7EB] pb-4 sm:mb-5">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 w-full flex-1">
                    <h2 className="text-base font-semibold break-words text-[#111827] sm:text-lg">
                      {selectedFacility.name}
                    </h2>
                    <p className="mt-1 text-sm leading-snug break-words text-[#6B7280]">
                      {selectedFacility.address || "No address on file"}
                    </p>
                  </div>

                  <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:w-auto lg:justify-end">
                    {canEditOrganization ? (
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                        {!showArchived ? (
                          <button
                            type="button"
                            disabled={mutationBusy}
                            className="inline-flex h-10 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0F172A] disabled:opacity-50 sm:h-auto sm:py-2"
                            onClick={() => {
                              setEditName(selectedFacility.name);
                              setEditPhone(selectedFacility.phone || "");
                              setEditingFacility(true);
                              setMutationError(null);
                            }}
                          >
                            Edit facility
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={mutationBusy}
                          className="inline-flex h-10 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0F172A] disabled:opacity-50 sm:h-auto sm:py-2"
                          onClick={() => void updateFacility(showArchived ? "restore" : "archive")}
                        >
                          {showArchived ? "Restore facility" : "Archive facility"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {mutationError ? <p role="alert" className="mb-4 text-sm text-red-700">{mutationError}</p> : null}
              {editingFacility && canEditOrganization ? <form className="mb-4 space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); void updateFacility("edit"); }}>
                <label className="block text-sm">Facility name<input required maxLength={120} className="mt-1 block w-full rounded border px-3 py-2" value={editName} onChange={(event) => { setEditName(event.target.value); setMutationError(null); }} /></label>
                <label className="block text-sm">Phone<input type="tel" className="mt-1 block w-full rounded border px-3 py-2" value={editPhone} onChange={(event) => { setEditPhone(event.target.value); setMutationError(null); }} /></label>
                <button type="submit" disabled={mutationBusy} className="rounded border px-3 py-2 text-sm">{mutationBusy ? "Saving…" : "Save facility"}</button>
                <button type="button" disabled={mutationBusy} className="ml-3 text-sm underline" onClick={() => setEditingFacility(false)}>Cancel</button>
              </form> : null}

              {!showArchived ? <FacilityRoster key={selectedFacility.id} facilityId={selectedFacility.id} canEdit={canEditOrganization} canDelete={canDeleteOrganization} /> : null}

              <details className="mt-5 rounded-lg border border-[#E5E7EB] p-4">
                <summary className="cursor-pointer text-sm font-semibold">Shift worker assignments ({assignedWorkers.length})</summary>
                <div className="mt-4 space-y-4">
                  <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
                    {canEditOrganization && !showArchived ? (
                      <button
                        type="button"
                        onClick={() => setShowAssignCandidateModal(true)}
                        className="inline-flex h-10 min-w-0 flex-1 items-center justify-center rounded-lg bg-[color:var(--brand-primary)] px-4 text-sm font-semibold text-white transition hover:opacity-90 sm:h-9 sm:flex-none"
                      >
                        Assign shift worker
                      </button>
                    ) : null}
                    <div className="shrink-0">
                      <CandidatesViewToggle
                        view={assignedCandidatesView}
                        onViewChange={setAssignedCandidatesView}
                        size="sm"
                      />
                    </div>
                  </div>
                  {canEditOrganization && assignedWorkers.length > 0 ? (
                    <div className="mb-4 flex flex-wrap items-center gap-2">
                      <label className="min-w-0 flex-1 text-xs text-[#64748B]">
                        Manage assignment
                        <select className="mt-1 h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 text-sm" value={assignmentToRemove} onChange={(event) => setAssignmentToRemove(event.target.value)}>
                          <option value="">Select a worker to unassign</option>
                          {assignedWorkers.map((worker) => <option key={worker.assignmentId} value={worker.assignmentId}>{workerName(worker)}</option>)}
                        </select>
                      </label>
                      <button type="button" disabled={!assignmentToRemove || unassigning} onClick={() => void unassignWorker()}
                        className="mt-4 h-9 rounded-lg border border-red-200 px-3 text-sm text-red-700 disabled:opacity-50">
                        {unassigning ? "Unassigning…" : "Unassign"}
                      </button>
                    </div>
                  ) : null}

                  {assignmentsError ? (
                    <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                      {assignmentsError}
                    </div>
                  ) : null}

                  {loadingAssignments ? (
                    assignedCandidatesView === "list" ? (
                      <AssignedCandidateListSkeleton />
                    ) : (
                      <div className={CANDIDATE_CARD_GRID_CLASS}>
                        {Array.from({ length: 3 }).map((_, index) => (
                          <AssignedCandidateCardSkeleton key={`assignment-skeleton-${index}`} />
                        ))}
                      </div>
                    )
                  ) : assignedWorkers.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-6 py-10 text-center text-sm text-[#6B7280]">
                      No workers assigned to this facility yet.
                    </div>
                  ) : assignedCandidatesView === "list" ? (
                    <AssignedCandidateList workers={assignedWorkers} />
                  ) : (
                    <div className={CANDIDATE_CARD_GRID_CLASS}>
                      {assignedWorkers.map((worker) => (
                        <AssignedCandidateCard key={worker.assignmentId} worker={worker} />
                      ))}
                    </div>
                  )}
                </div>
              </details>
            </>
          )}
        </section>
      </div>

      {showCreateModal ? (
        <CreateFacilityModal
          open={showCreateModal}
          initialClientId={clientId}
          onClose={() => setShowCreateModal(false)}
          onSuccess={({ facilityId }) => {
            void loadFacilities().then(() => {
              if (facilityId) setSelectedFacilityId(facilityId);
            });
          }}
        />
      ) : null}

      {showAssignCandidateModal && selectedFacility ? (
        <AssignCandidateToFacilityModal
          open={showAssignCandidateModal}
          facilityId={selectedFacility.id}
          facilityName={selectedFacility.name}
          onClose={() => setShowAssignCandidateModal(false)}
          onAssigned={async () => {
            await Promise.all([loadFacilities(), loadAssignments(selectedFacility.id)]);
          }}
        />
      ) : null}

    </div>
  );
}
