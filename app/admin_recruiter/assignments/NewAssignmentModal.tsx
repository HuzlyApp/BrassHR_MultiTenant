"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, ArrowRight, ShieldAlert, X } from "lucide-react";
import {
  addIsoDays,
  formatCompactDate,
  SHIFT_PATTERN_OPTIONS,
  SMB_ASSIGNMENT_SOURCES,
  STAFFING_ASSIGNMENT_SOURCES,
  todayEasternIso,
} from "@/lib/assignments/status";
import type { AssignmentsMetadataPayload } from "@/lib/assignments/types";
import { readServiceAreaApiMessage } from "@/lib/service-area/copy";
import SearchableDropdown, { type SearchableDropdownOption } from "./SearchableDropdown";

type Props = {
  open: boolean;
  edition: "staffing" | "smb";
  metadata: AssignmentsMetadataPayload;
  initialWorkerId?: string | null;
  initialClientId?: string | null;
  initialFacilityId?: string | null;
  initialSource?: string | null;
  onClose: () => void;
  onCreated: () => void | Promise<void>;
};

export default function NewAssignmentModal({
  open,
  edition,
  metadata,
  initialWorkerId = null,
  initialClientId = null,
  initialFacilityId = null,
  initialSource = null,
  onClose,
  onCreated,
}: Props) {
  const isSmb = edition === "smb";
  const today = useMemo(() => todayEasternIso(), []);
  const sourceOptions = isSmb ? SMB_ASSIGNMENT_SOURCES : STAFFING_ASSIGNMENT_SOURCES;

  const [workerId, setWorkerId] = useState("");
  const [clientId, setClientId] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [departmentKey, setDepartmentKey] = useState("");
  const [position, setPosition] = useState("");
  const [customPosition, setCustomPosition] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [shiftPattern, setShiftPattern] = useState<string>(SHIFT_PATTERN_OPTIONS[0]);
  const [source, setSource] = useState<string>(sourceOptions[0]);
  const [payRate, setPayRate] = useState("");
  const [billRate, setBillRate] = useState("");
  const [notes, setNotes] = useState("");
  const [endPreviousOnCreate, setEndPreviousOnCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultStart = today;
    const defaultEnd = isSmb ? "" : addIsoDays(defaultStart, 91);
    setWorkerId(initialWorkerId || "");
    const preLoc = initialFacilityId
      ? metadata.locations.find((l) => l.id === initialFacilityId)
      : null;
    setClientId(initialClientId || preLoc?.clientId || "");
    setFacilityId(initialFacilityId || "");
    setDepartmentKey("");
    setPosition("");
    setCustomPosition("");
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setShiftPattern(SHIFT_PATTERN_OPTIONS[0]);
    setSource(initialSource || sourceOptions[0]);
    setPayRate("");
    setBillRate("");
    setNotes("");
    setEndPreviousOnCreate(false);
    setError(null);
  }, [open, initialWorkerId, initialClientId, initialFacilityId, initialSource, isSmb, metadata.locations, sourceOptions, today]);

  // Esc to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const selectedWorker = useMemo(
    () => metadata.workers.find((w) => w.workerId === workerId) ?? null,
    [metadata.workers, workerId]
  );

  // Active locations filtered by selected client (Staffing)
  const availableLocations = useMemo(() => {
    return metadata.locations.filter((l) => {
      if (l.status === "inactive") return false;
      if (!isSmb && clientId) return l.clientId === clientId;
      return true;
    });
  }, [metadata.locations, isSmb, clientId]);

  const selectedLocation = useMemo(
    () => metadata.locations.find((l) => l.id === facilityId) ?? null,
    [metadata.locations, facilityId]
  );

  // Departments for selected location (or tenant catalog fallback)
  const departmentOptions = useMemo(() => {
    const locDepts = selectedLocation?.departments ?? [];
    if (locDepts.length > 0) {
      return locDepts.map((d) => ({
        key: d.departmentId ? `id:${d.departmentId}` : `name:${d.name}`,
        departmentId: d.departmentId,
        name: d.name,
        positions: d.positions,
      }));
    }
    return metadata.departments.map((d) => ({
      key: `id:${d.id}`,
      departmentId: d.id,
      name: d.name,
      positions: [] as string[],
    }));
  }, [selectedLocation, metadata.departments]);

  const selectedDepartment = useMemo(
    () => departmentOptions.find((d) => d.key === departmentKey) ?? null,
    [departmentOptions, departmentKey]
  );

  // Positions cascading from selected Department -> Location -> Tenant catalog + worker primary position
  const positionOptions = useMemo(() => {
    const set = new Set<string>();
    if (selectedDepartment?.positions.length) {
      for (const p of selectedDepartment.positions) set.add(p);
    } else if (selectedLocation?.departments.length) {
      for (const d of selectedLocation.departments) {
        for (const p of d.positions) set.add(p);
      }
    }
    if (set.size === 0) {
      for (const p of metadata.positions) set.add(p);
    }
    if (selectedWorker?.primaryPosition) {
      set.add(selectedWorker.primaryPosition);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [selectedDepartment, selectedLocation, metadata.positions, selectedWorker]);

  // Auto-select position when worker changes and position is empty
  const handleWorkerChange = (nextWorkerId: string) => {
    setWorkerId(nextWorkerId);
    setEndPreviousOnCreate(false);
    const w = metadata.workers.find((item) => item.workerId === nextWorkerId);
    if (w?.primaryPosition && !position) {
      setPosition(w.primaryPosition);
    }
    if (w?.availableFrom && startDate <= today && w.availableFrom > startDate) {
      // Keep user's date, show warning instead of silently shifting unexpectedly
    }
  };

  const handleClientChange = (nextClientId: string) => {
    setClientId(nextClientId);
    if (facilityId) {
      const currentLoc = metadata.locations.find((l) => l.id === facilityId);
      if (currentLoc && currentLoc.clientId !== nextClientId) {
        setFacilityId("");
        setDepartmentKey("");
      }
    }
  };

  const handleLocationChange = (nextFacilityId: string) => {
    setFacilityId(nextFacilityId);
    setDepartmentKey("");
    const loc = metadata.locations.find((l) => l.id === nextFacilityId);
    if (!isSmb && loc?.clientId) {
      setClientId(loc.clientId);
    }
  };

  const workerDropdownOptions: SearchableDropdownOption[] = useMemo(
    () =>
      metadata.workers.map((w) => {
        const badge = w.hasOngoingAssignment
          ? "Assigned"
          : w.availableFrom
            ? `Not available until ${formatCompactDate(w.availableFrom)}`
            : "Available now";
        const badgeTone: SearchableDropdownOption["badgeTone"] = w.hasOngoingAssignment
          ? "amber"
          : w.availableFrom
            ? "amber"
            : "green";
        return {
          value: w.workerId,
          label: w.name,
          subtitle: w.primaryPosition || w.email || "Worker",
          badge,
          badgeTone,
          searchText: `${w.name} ${w.primaryPosition ?? ""} ${w.email ?? ""}`,
        };
      }),
    [metadata.workers]
  );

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
      availableLocations.map((l) => ({
        value: l.id,
        label: l.name,
        subtitle: [l.clientName && !isSmb ? l.clientName : null, l.address].filter(Boolean).join(" · ") || null,
        badge: l.departments.length ? `${l.departments.length} dept` : null,
        badgeTone: "slate",
      })),
    [availableLocations, isSmb]
  );

  const hasOverlapConflict = Boolean(
    selectedWorker &&
      !endPreviousOnCreate &&
      (selectedWorker.hasOngoingAssignment ||
        (selectedWorker.availableFrom && startDate < selectedWorker.availableFrom))
  );

  const resolvedPosition = position === "__custom__" ? customPosition.trim() : position.trim();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!workerId) {
      setError("Please select a worker.");
      return;
    }
    if (!isSmb && !clientId && !selectedLocation?.clientId) {
      setError("Please select a client.");
      return;
    }
    if (!facilityId) {
      setError("Please select a location.");
      return;
    }
    if (!resolvedPosition) {
      setError("Please select or enter a position.");
      return;
    }
    if (!startDate) {
      setError("Please select a start date.");
      return;
    }
    if (endDate && endDate < startDate) {
      setError("End date must be on or after the start date.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId,
          clientId: isSmb ? null : clientId || selectedLocation?.clientId || null,
          facilityId,
          departmentId: selectedDepartment?.departmentId ?? null,
          departmentName: selectedDepartment?.name ?? null,
          position: resolvedPosition,
          startDate,
          endDate: endDate || null,
          shiftPattern: shiftPattern || null,
          source: source || null,
          payRate: payRate !== "" ? Number(payRate) : null,
          billRate: !isSmb && billRate !== "" ? Number(billRate) : null,
          notes: notes.trim() || null,
          endPreviousAssignmentId:
            endPreviousOnCreate && selectedWorker?.activeAssignmentId
              ? selectedWorker.activeAssignmentId
              : null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(readServiceAreaApiMessage(json, "Could not create assignment."));
      }
      toast.success(
        `${selectedWorker?.name || "Worker"} assigned to ${selectedLocation?.name || "location"}.`
      );
      await onCreated();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not create assignment.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-70 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-assignment-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-[0_24px_48px_rgba(15,23,42,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#E2E8F0] px-6 py-4 sm:px-7 sm:py-5">
          <div>
            <h2 id="new-assignment-modal-title" className="text-lg font-semibold text-[#0F172A] sm:text-xl">
              {initialSource === "Redeployment" ? "Redeploy Worker" : "New Assignment"}
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B]">
              {isSmb
                ? "Select worker, location, department, position, and dates."
                : "Select worker, client, location, department, position, and dates."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new assignment modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 sm:px-7">
            {/* Worker Dropdown */}
            <div>
              <label htmlFor="asg-worker-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                {isSmb ? "Employee / Worker" : "Worker"} <span className="text-red-500">*</span>
              </label>
              <SearchableDropdown
                id="asg-worker-select"
                label="Worker"
                value={workerId}
                options={workerDropdownOptions}
                placeholder={`Choose from ${metadata.workers.length} converted workers`}
                searchPlaceholder="Search by name, email, or position..."
                emptyText="No converted workers available"
                onChange={handleWorkerChange}
              />
            </div>

            {/* Client (Staffing) & Location Dropdowns */}
            <div className={`grid grid-cols-1 gap-4 ${isSmb ? "" : "sm:grid-cols-2"}`}>
              {isSmb ? null : (
                <div>
                  <label htmlFor="asg-client-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                    Client <span className="text-red-500">*</span>
                  </label>
                  <SearchableDropdown
                    id="asg-client-select"
                    label="Client"
                    value={clientId}
                    options={clientDropdownOptions}
                    placeholder="Select client organization"
                    searchPlaceholder="Search clients..."
                    emptyText="No active clients found"
                    onChange={handleClientChange}
                  />
                </div>
              )}

              <div>
                <label htmlFor="asg-location-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                  Location <span className="text-red-500">*</span>
                </label>
                <SearchableDropdown
                  id="asg-location-select"
                  label="Location"
                  value={facilityId}
                  options={locationDropdownOptions}
                  placeholder={
                    !isSmb && !clientId ? "Select location (or choose client first)" : "Select location"
                  }
                  searchPlaceholder="Search locations or addresses..."
                  emptyText={
                    !isSmb && clientId
                      ? "No active locations under this client"
                      : "No active locations found"
                  }
                  onChange={handleLocationChange}
                />
              </div>
            </div>

            {/* Department & Position Dropdowns */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="asg-dept-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                  Department
                </label>
                <select
                  id="asg-dept-select"
                  value={departmentKey}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    setDepartmentKey(nextKey);
                    const dept = departmentOptions.find((d) => d.key === nextKey);
                    if (dept?.positions.length && !dept.positions.includes(position)) {
                      setPosition(dept.positions[0]);
                    }
                  }}
                  className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_16%,transparent)]"
                >
                  <option value="">
                    {departmentOptions.length ? "Select department (optional)" : "No departments configured"}
                  </option>
                  {departmentOptions.map((dept) => (
                    <option key={dept.key} value={dept.key}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="asg-position-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                  Position <span className="text-red-500">*</span>
                </label>
                <select
                  id="asg-position-select"
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_16%,transparent)]"
                >
                  <option value="">Select position</option>
                  {positionOptions.map((pos) => (
                    <option key={pos} value={pos}>
                      {pos}
                    </option>
                  ))}
                  <option value="__custom__">Other / Enter custom position…</option>
                </select>
                {position === "__custom__" ? (
                  <input
                    type="text"
                    value={customPosition}
                    onChange={(e) => setCustomPosition(e.target.value)}
                    placeholder="Enter position title (e.g. RN, CNA)"
                    className="mt-2 h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                  />
                ) : null}
              </div>
            </div>

            {/* Dates + Quick Duration Chips */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Assignment Dates
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => startDate && setEndDate(addIsoDays(startDate, 91))}
                    className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
                  >
                    13 wks
                  </button>
                  <button
                    type="button"
                    onClick={() => startDate && setEndDate(addIsoDays(startDate, 182))}
                    className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
                  >
                    26 wks
                  </button>
                  <button
                    type="button"
                    onClick={() => setEndDate("")}
                    className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9]"
                  >
                    Ongoing
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="asg-start-date" className="mb-1 block text-xs font-medium text-[#334155]">
                    Start date <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="asg-start-date"
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                  />
                </div>
                <div>
                  <label htmlFor="asg-end-date" className="mb-1 block text-xs font-medium text-[#334155]">
                    End date <span className="text-[#64748B]">(optional)</span>
                  </label>
                  <input
                    id="asg-end-date"
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                  />
                </div>
              </div>
            </div>

            {/* Shift Pattern & Source Dropdowns */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="asg-pattern-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                  Shift pattern
                </label>
                <select
                  id="asg-pattern-select"
                  value={shiftPattern}
                  onChange={(e) => setShiftPattern(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                >
                  {SHIFT_PATTERN_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="asg-source-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                  Source
                </label>
                <select
                  id="asg-source-select"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                >
                  {sourceOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Optional Rates & Notes */}
            <div className={`grid grid-cols-1 gap-4 ${isSmb ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
              <div>
                <label htmlFor="asg-pay-rate" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Pay rate ($/hr)
                </label>
                <input
                  id="asg-pay-rate"
                  type="number"
                  min="0"
                  step="0.01"
                  value={payRate}
                  onChange={(e) => setPayRate(e.target.value)}
                  placeholder="Optional"
                  className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                />
              </div>
              {isSmb ? null : (
                <div>
                  <label htmlFor="asg-bill-rate" className="mb-1.5 block text-xs font-medium text-[#334155]">
                    Bill rate ($/hr)
                  </label>
                  <input
                    id="asg-bill-rate"
                    type="number"
                    min="0"
                    step="0.01"
                    value={billRate}
                    onChange={(e) => setBillRate(e.target.value)}
                    placeholder="Optional"
                    className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                  />
                </div>
              )}
              <div>
                <label htmlFor="asg-notes" className="mb-1.5 block text-xs font-medium text-[#334155]">
                  Notes
                </label>
                <input
                  id="asg-notes"
                  type="text"
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional placement note"
                  className="h-10 w-full rounded-lg border border-[#D8E0EA] bg-white px-3 text-sm text-[#0F172A] outline-none focus:border-[color:var(--brand-primary)]"
                />
              </div>
            </div>

            {/* Availability / Overlap Warning */}
            {selectedWorker &&
            (selectedWorker.hasOngoingAssignment ||
              (selectedWorker.availableFrom && startDate < selectedWorker.availableFrom)) ? (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p>
                      <span className="font-semibold">
                        {selectedWorker.availableFrom
                          ? `Not available until ${formatCompactDate(selectedWorker.availableFrom)}.`
                          : "Currently on an active assignment."}
                      </span>{" "}
                      {selectedWorker.name} is assigned at{" "}
                      <span className="font-medium">
                        {selectedWorker.activeAssignmentFacilityName || "another location"}
                      </span>
                      {selectedWorker.activeAssignmentEndDate
                        ? ` through ${formatCompactDate(selectedWorker.activeAssignmentEndDate)}`
                        : " (ongoing)"}
                      . Move the start date or end the current assignment first.
                    </p>
                    {selectedWorker.activeAssignmentId ? (
                      <label className="flex cursor-pointer items-center gap-2 font-medium text-[#78350F]">
                        <input
                          type="checkbox"
                          checked={endPreviousOnCreate}
                          onChange={(e) => setEndPreviousOnCreate(e.target.checked)}
                          className="h-4 w-4 rounded border-[#D97706] accent-[#D97706]"
                        />
                        End current assignment today and transition to this placement
                      </label>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Credential Flag Notice */}
            {selectedWorker && selectedWorker.missingCredentialsCount > 0 ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <div>
                  <span className="font-semibold">Credential flag:</span>{" "}
                  {selectedWorker.missingCredentialNames.join(", ")} pending or expired. They may not
                  be schedulable on shifts until approved.
                </div>
              </div>
            ) : null}

            {/* Live Summary Bar */}
            {selectedWorker && selectedLocation ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs text-[#334155]">
                <span className="font-semibold text-[#0F172A]">{selectedWorker.name}</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                <span>
                  {[
                    !isSmb ? selectedLocation.clientName : null,
                    selectedLocation.name,
                    selectedDepartment?.name,
                    resolvedPosition || null,
                  ]
                    .filter(Boolean)
                    .join(" › ")}
                </span>
              </div>
            ) : null}

            {error ? (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                {error}
              </div>
            ) : null}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-4 sm:px-7">
            <span className="text-xs text-[#64748B]">
              {hasOverlapConflict ? "Resolve overlap or confirm transition above" : "Ready to assign"}
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="h-10 rounded-lg border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#334155] transition hover:bg-[#F1F5F9] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 rounded-lg bg-[color:var(--brand-primary)] px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {submitting ? "Creating..." : "Create Assignment"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
