"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { ChevronDown, HelpCircle, Plus, Search } from "lucide-react";
import BrandedSvgIcon from "@/app/components/BrandedSvgIcon";
import LinkExistingFacility from "./LinkExistingFacility";
import CreateFacilityModal from "@/app/admin_recruiter/components/CreateFacilityModal";
import LocationDepartmentsEditor, {
  departmentsToDrafts,
  draftsToDepartments,
  type LocationDepartmentDraft,
} from "./LocationDepartmentsEditor";
import { LOCATION_RADIUS_METERS, LOCATION_STATUSES, LOCATION_TIMEZONES, locationStatusLabel, locationTimezoneShort, normalizeLocationStatus, splitFacilityAddress, type LocationStatus } from "@/lib/facilities/location-fields";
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
const CANDIDATE_CARD_GRID_CLASS = "grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3";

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

function LocationTableSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={`location-skeleton-${index}`} className="flex animate-pulse gap-4 border-b border-[#F1F5F9] px-5 py-4 last:border-b-0">
          <div className="h-4 w-1/4 rounded bg-[#E5E7EB]" />
          <div className="h-4 w-1/5 rounded bg-[#F3F4F6]" />
          <div className="h-4 w-1/3 rounded bg-[#F3F4F6]" />
        </div>
      ))}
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
  const { canEdit: canEditOrganization, canDelete: canDeleteOrganization, edition } = useModulePermission("organization");
  const isSmb = edition === "smb";
  const [facilities, setFacilities] = useState<FacilityManagementItem[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);
  const [clientFilter, setClientFilter] = useState(clientId || "all");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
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
  const [editTimezone, setEditTimezone] = useState("America/New_York");
  const [editRadius, setEditRadius] = useState(150);
  const [editStatus, setEditStatus] = useState<LocationStatus>("active");
  const [editDepartments, setEditDepartments] = useState<LocationDepartmentDraft[]>([{ name: "", positions: "" }]);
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
        clients?: Array<{ id: string; name: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Unable to load locations.");
      setFacilities(json.facilities ?? []);
      setClients(json.clients ?? []);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load locations.";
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

  const filteredFacilities = useMemo(() => {
    const searched = filterFacilitiesBySearch(facilities, searchQuery);
    if (isSmb || clientFilter === "all") return searched;
    return searched.filter((facility) => facility.clientId === clientFilter);
  }, [facilities, searchQuery, clientFilter, isSmb]);

  const locationGroups = useMemo(() => {
    if (isSmb) {
      return [{ id: "all", name: "Locations", locations: filteredFacilities }];
    }
    const groups = new Map<string, { id: string; name: string; locations: FacilityManagementItem[] }>();
    for (const facility of filteredFacilities) {
      const id = facility.clientId || "unassigned";
      const name = facility.clientName || clients.find((client) => client.id === facility.clientId)?.name || "Unassigned";
      const group = groups.get(id) ?? { id, name, locations: [] };
      group.locations.push(facility);
      groups.set(id, group);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [clients, filteredFacilities, isSmb]);

  const clientCount = useMemo(() => {
    if (clients.length > 0) return clients.length;
    return new Set(facilities.map((facility) => facility.clientId).filter(Boolean)).size;
  }, [clients, facilities]);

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
      const response = await fetch(`/api/admin/facilities/${encodeURIComponent(selectedFacility.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "edit"
          ? {
              action,
              name: editName,
              phone: editPhone,
              timezone: editTimezone,
              clockInRadiusMeters: editRadius,
              status: editStatus,
              departments: draftsToDepartments(editDepartments),
            }
          : { action, name: editName, phone: editPhone }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not update location.");
      setEditingFacility(false);
      await loadFacilities();
      toast.success(action === "edit" ? "Location updated." : action === "archive" ? "Location archived." : "Location restored.");
    } catch (error) { setMutationError(error instanceof Error ? error.message : "Could not update location."); }
    finally { setMutationBusy(false); }
  }

  useEffect(() => {
    if (selectedFacilityId && !facilities.some((facility) => facility.id === selectedFacilityId)) {
      setSelectedFacilityId(null);
    }
  }, [facilities, selectedFacilityId]);

  const facilitiesEmptyMessage = useMemo(() => {
    if (facilities.length === 0) {
      return isSmb
        ? "No work sites found. Create a work site to get started."
        : "No locations found. Add a location to get started.";
    }
    if (searchQuery.trim() || (!isSmb && clientFilter !== "all")) {
      return isSmb ? "No work sites match your search." : "No locations match your search.";
    }
    return isSmb ? "No work sites found." : "No locations found.";
  }, [clientFilter, facilities.length, isSmb, searchQuery]);

  return (
    <div className="min-w-0 overflow-x-hidden px-4 pb-8 pt-5 sm:px-6 sm:pb-10 sm:pt-6 lg:px-8">
      <div className="mb-6 flex flex-col gap-4 sm:mb-7 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#64748B]">{isSmb ? "Locations" : "Clients"}</p>
          <div className="mt-1 flex items-center gap-2">
            <h1 className={CANDIDATES_PAGE_TITLE_CLASS} style={CANDIDATES_PAGE_TITLE_STYLE}>
              {isSmb ? "Work Sites" : "Locations"}
            </h1>
            <span
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[#94A3B8]"
              title={isSmb ? "Location › Department › Position" : "Client › Location › Department › Position"}
            >
              <HelpCircle className="h-4 w-4" />
            </span>
          </div>
          <p className={CANDIDATES_PAGE_SUBTITLE_CLASS} style={CANDIDATES_PAGE_SUBTITLE_STYLE}>
            {loadingFacilities
              ? isSmb ? "Loading work sites" : "Loading locations"
              : isSmb
                ? `${facilities.length} ${facilities.length === 1 ? "Work Site" : "Work Sites"}`
                : `${facilities.length} ${facilities.length === 1 ? "Location" : "Locations"} across ${clientCount} ${clientCount === 1 ? "client" : "clients"}`}
          </p>
        </div>
        {canEditOrganization ? (
          <div className="flex flex-wrap items-center gap-2">
          {isSmb ? null : (
            <LinkExistingFacility initialClientId={clientId} onLinked={async facilityId => { await loadFacilities(); setSelectedFacilityId(facilityId); }} />
          )}
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="hidden h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-(--brand-primary) px-4 text-sm font-semibold text-white transition hover:opacity-90 sm:inline-flex"
          >
            <Plus className="h-4 w-4 shrink-0" />
            {isSmb ? "Add Work Site" : "Add Location"}
          </button>
          </div>
        ) : null}
      </div>

      <div className="mb-5 flex flex-col gap-3 sm:mb-6 lg:flex-row lg:items-center">
        {isSmb ? null : (
          <label className="block min-w-[180px] lg:w-56">
            <span className="sr-only">Client</span>
            <select
              aria-label="Client"
              value={clientFilter}
              onChange={(event) => setClientFilter(event.target.value)}
              className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-(--brand-primary)"
            >
              <option value="all">All clients</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>{client.name}</option>
              ))}
            </select>
          </label>
        )}
        <div className="relative min-w-0 w-full lg:max-w-md lg:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={isSmb ? "Search work sites or cities" : "Search Locations or cities"}
            className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white py-2 pl-9 pr-3 text-sm text-black outline-none placeholder:text-[#94A3B8] focus:border-(--brand-primary)"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <button
            type="button"
            aria-pressed={showArchived}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0F172A]"
            onClick={() => {
              setShowArchived((value) => !value);
              setEditingFacility(false);
              setMutationError(null);
            }}
          >
            {showArchived
              ? isSmb
                ? "Show active work sites"
                : "Show active locations"
              : isSmb
                ? "Show archived work sites"
                : "Show archived locations"}
          </button>
          {canEditOrganization ? (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-(--brand-primary) px-3 text-sm font-semibold text-white sm:hidden"
              aria-label={isSmb ? "Add Work Site" : "Add Location"}
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{isSmb ? "Add Work Site" : "Add Location"}</span>
            </button>
          ) : null}
          <div className="text-sm text-[#64748B]">
            {loadingFacilities ? "Loading..." : `${filteredFacilities.length} shown`}
          </div>
        </div>
      </div>

      {facilitiesError ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {facilitiesError}
        </div>
      ) : null}

      <div className="flex flex-col gap-5 sm:gap-6">
        <section>
          {loadingFacilities ? (
            <LocationTableSkeleton />
          ) : filteredFacilities.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white px-6 py-12 text-center text-sm text-[#6B7280]">
              {facilitiesEmptyMessage}
            </div>
          ) : (
            <div className="space-y-4">
              {locationGroups.map((group) => {
                const collapsed = Boolean(collapsedGroups[group.id]);
                const activeCount = group.locations.filter((location) => location.status !== "inactive").length;
                return (
                  <div key={group.id} className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
                    {isSmb ? null : (
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 border-b border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-left sm:px-5"
                        aria-expanded={!collapsed}
                        onClick={() => setCollapsedGroups((current) => ({ ...current, [group.id]: !current[group.id] }))}
                      >
                        <ChevronDown className={`h-4 w-4 shrink-0 text-[#64748B] transition ${collapsed ? "-rotate-90" : ""}`} />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#0F172A]">{group.name}</span>
                        <span className="text-xs text-[#64748B]">{activeCount} active</span>
                        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-2 text-xs font-medium text-[#334155]">{group.locations.length}</span>
                      </button>
                    )}
                    {collapsed ? null : (
                      <div className="overflow-x-auto">
                        <table className="min-w-[760px] w-full border-collapse">
                          <thead>
                            <tr className="border-b border-[#E5E7EB] text-left text-xs font-medium uppercase tracking-[0.04em] text-[#64748B]">
                              <th className="px-4 py-3 sm:px-5">Location</th>
                              {isSmb ? null : <th className="px-4 py-3">Client</th>}
                              <th className="px-4 py-3">Address · city</th>
                              <th className="px-4 py-3 text-right">Departments</th>
                              <th className="px-4 py-3 text-right">Active workers</th>
                              <th className="px-4 py-3 sm:pr-5">Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {group.locations.map((facility) => {
                              const selected = facility.id === selectedFacilityId;
                              const address = splitFacilityAddress(facility.address);
                              const inactive = facility.status === "inactive" || Boolean(facility.archivedAt);
                              return (
                                <tr
                                  key={facility.id}
                                  className={`cursor-pointer border-b border-[#F1F5F9] last:border-b-0 ${selected ? "bg-[#F0FDFA]" : "hover:bg-[#F8FAFC]"}`}
                                  onClick={() => { setSelectedFacilityId(facility.id); setEditingFacility(false); setMutationError(null); }}
                                >
                                  <td className="px-4 py-3.5 sm:px-5">
                                    <button
                                      type="button"
                                      disabled={mutationBusy}
                                      aria-pressed={selected}
                                      className="text-left text-sm font-semibold text-[#0F172A]"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setSelectedFacilityId(facility.id);
                                        setEditingFacility(false);
                                        setMutationError(null);
                                      }}
                                    >
                                      {facility.name}
                                    </button>
                                  </td>
                                  {isSmb ? null : <td className="px-4 py-3.5 text-sm text-[#334155]">{facility.clientName || group.name}</td>}
                                  <td className="px-4 py-3.5">
                                    <div className="text-sm text-[#0F172A]">{address.street}</div>
                                    <div className="mt-0.5 text-xs text-[#64748B]">
                                      {[address.locality, locationTimezoneShort(facility.timezone)].filter(Boolean).join(" · ")}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3.5 text-right text-sm tabular-nums text-[#334155]">{facility.departmentCount ?? facility.departments?.length ?? 0}</td>
                                  <td className="px-4 py-3.5 text-right text-sm tabular-nums text-[#334155]">{facility.assignedCount}</td>
                                  <td className="px-4 py-3.5 sm:pr-5">
                                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${inactive ? "bg-[#F1F5F9] text-[#475569]" : "bg-[#ECFDF5] text-[#047857]"}`}>
                                      {locationStatusLabel(inactive ? "inactive" : "active")}
                                    </span>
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

        <section className="rounded-xl border border-[#E5E7EB] bg-white p-3 sm:p-4 lg:p-5">
          {!selectedFacility ? (
            <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-8 text-center text-sm text-[#6B7280] sm:px-6 sm:py-10">
              {isSmb
                ? "Select a work site to view its applicants, workers, and managers."
                : "Select a location to view its departments, applicants, workers, and managers."}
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
                              setEditTimezone(selectedFacility.timezone || "America/New_York");
                              setEditRadius(selectedFacility.clockInRadiusMeters || 150);
                              setEditStatus(normalizeLocationStatus(selectedFacility.status, selectedFacility.archivedAt));
                              setEditDepartments(departmentsToDrafts(selectedFacility.departments));
                              setEditingFacility(true);
                              setMutationError(null);
                            }}
                          >
                            Edit location
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={mutationBusy}
                          className="inline-flex h-10 items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0F172A] disabled:opacity-50 sm:h-auto sm:py-2"
                          onClick={() => void updateFacility(showArchived ? "restore" : "archive")}
                        >
                          {showArchived ? "Restore location" : "Archive location"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {mutationError ? <p role="alert" className="mb-4 text-sm text-red-700">{mutationError}</p> : null}
              {editingFacility && canEditOrganization ? <form className="mb-4 space-y-3 rounded-lg border p-4" onSubmit={(event) => { event.preventDefault(); void updateFacility("edit"); }}>
                <label className="block text-sm">Location name<input required maxLength={120} className="mt-1 block w-full rounded border px-3 py-2" value={editName} onChange={(event) => { setEditName(event.target.value); setMutationError(null); }} /></label>
                <label className="block text-sm">Phone<input type="tel" className="mt-1 block w-full rounded border px-3 py-2" value={editPhone} onChange={(event) => { setEditPhone(event.target.value); setMutationError(null); }} /></label>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="block text-sm">Time zone
                    <select className="mt-1 block w-full rounded border px-3 py-2" value={editTimezone} onChange={(event) => setEditTimezone(event.target.value)}>
                      {LOCATION_TIMEZONES.map((zone) => <option key={zone.value} value={zone.value}>{zone.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-sm">Clock-in radius
                    <select className="mt-1 block w-full rounded border px-3 py-2" value={editRadius} onChange={(event) => setEditRadius(Number(event.target.value))}>
                      {LOCATION_RADIUS_METERS.map((radius) => <option key={radius} value={radius}>{radius} m</option>)}
                    </select>
                  </label>
                  <label className="block text-sm">Status
                    <select aria-label="Status" className="mt-1 block w-full rounded border px-3 py-2" value={editStatus} onChange={(event) => setEditStatus(normalizeLocationStatus(event.target.value))}>
                      {LOCATION_STATUSES.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
                    </select>
                  </label>
                </div>
                <LocationDepartmentsEditor value={editDepartments} onChange={setEditDepartments} />
                <button type="submit" disabled={mutationBusy} className="rounded border px-3 py-2 text-sm">{mutationBusy ? "Saving…" : "Save location"}</button>
                <button type="button" disabled={mutationBusy} className="ml-3 text-sm underline" onClick={() => setEditingFacility(false)}>Cancel</button>
              </form> : null}

              <div className="mb-5 rounded-lg border border-[#E5E7EB] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold text-[#0F172A]">Departments and positions</h3>
                  <span className="text-xs text-[#64748B]">{selectedFacility.departments?.length ?? 0}</span>
                </div>
                {selectedFacility.departments?.length ? (
                  <div className="space-y-2">
                    {selectedFacility.departments.map((department) => (
                      <div key={department.name} className="flex items-start justify-between gap-3 rounded-lg bg-[#F8FAFC] px-3 py-2">
                        <div>
                          <div className="text-sm font-medium text-[#0F172A]">{department.name}</div>
                          <div className="text-xs text-[#64748B]">{department.positions.join(", ") || "No positions"}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-[#64748B]">No departments configured for this location.</p>
                )}
                <p className="mt-3 text-xs text-[#64748B]">
                  {locationTimezoneShort(selectedFacility.timezone)} · clock-in radius {selectedFacility.clockInRadiusMeters ?? 150} m
                </p>
              </div>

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
                      No workers assigned to this location yet.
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
          hideClientOrganization={isSmb}
          initialClientId={isSmb ? "" : clientId}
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
