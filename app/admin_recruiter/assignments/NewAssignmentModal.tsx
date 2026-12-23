"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, ArrowRight, ShieldAlert, X } from "lucide-react";
import {
  addIsoDays,
  formatCompactDate,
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

  const [workerIds, setWorkerIds] = useState<string[]>([]);
  const [clientId, setClientId] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [departmentKey, setDepartmentKey] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");
  const [endPreviousOnCreate, setEndPreviousOnCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const defaultStart = today;
    const defaultEnd = isSmb ? "" : addIsoDays(defaultStart, 91);
    setWorkerIds(initialWorkerId ? [initialWorkerId] : []);
    const preLoc = initialFacilityId
      ? metadata.locations.find((l) => l.id === initialFacilityId)
      : null;
    setClientId(initialClientId || preLoc?.clientId || "");
    setFacilityId(initialFacilityId || "");
    setDepartmentKey("");
    setStartDate(defaultStart);
    setEndDate(defaultEnd);
    setNotes("");
    setEndPreviousOnCreate(false);
    setError(null);
  }, [open, initialWorkerId, initialClientId, initialFacilityId, isSmb, metadata.locations, today]);

  // Esc to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const selectedWorkers = useMemo(() => {
    const selectedSet = new Set(workerIds);
    return metadata.workers.filter((w) => selectedSet.has(w.workerId));
  }, [metadata.workers, workerIds]);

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

  const handleWorkersChange = (nextWorkerIds: string[]) => {
    setWorkerIds(nextWorkerIds);
    setEndPreviousOnCreate(false);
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

  const overlappingWorkers = useMemo(
    () =>
      selectedWorkers.filter(
        (w) => w.hasOngoingAssignment || (w.availableFrom && startDate < w.availableFrom)
      ),
    [selectedWorkers, startDate]
  );
  const credentialFlaggedWorkers = useMemo(
    () => selectedWorkers.filter((w) => w.missingCredentialsCount > 0),
    [selectedWorkers]
  );
  const hasOverlapConflict = Boolean(!endPreviousOnCreate && overlappingWorkers.length > 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (workerIds.length === 0) {
      setError("Please select at least one worker.");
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
    if (!startDate) {
      setError("Please select a start date.");
      return;
    }
    if (endDate && endDate < startDate) {
      setError("End date must be on or after the start date.");
      return;
    }

    const endPrevIds = endPreviousOnCreate
      ? overlappingWorkers
          .map((w) => w.activeAssignmentId)
          .filter((id): id is string => Boolean(id))
      : [];

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerIds,
          clientId: isSmb ? null : clientId || selectedLocation?.clientId || null,
          facilityId,
          departmentId: selectedDepartment?.departmentId ?? null,
          departmentName: selectedDepartment?.name ?? null,
          startDate,
          endDate: endDate || null,
          source: initialSource || null,
          notes: notes.trim() || null,
          endPreviousAssignmentIds: endPrevIds,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; createdCount?: number };
      if (!res.ok) {
        throw new Error(readServiceAreaApiMessage(json, "Could not create assignment."));
      }
      const createdCount = json.createdCount ?? selectedWorkers.length;
      toast.success(
        createdCount === 1
          ? `${selectedWorkers[0]?.name || "Worker"} assigned to ${selectedLocation?.name || "location"}.`
          : `${createdCount} workers assigned to ${selectedLocation?.name || "location"}.`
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
                ? "Select workers, location, department, and dates."
                : "Select workers, client, location, department, and dates."}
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
            {/* Worker Multi-Select Dropdown */}
            <div>
              <label htmlFor="asg-worker-select" className="mb-1.5 flex items-center justify-between text-sm font-medium text-[#1E293B]">
                <span>
                  {isSmb ? "Employees / Workers" : "Workers"} <span className="text-red-500">*</span>
                </span>
                {selectedWorkers.length > 0 ? (
                  <span className="text-xs font-normal text-[#64748B]">
                    {selectedWorkers.length} selected
                  </span>
                ) : null}
              </label>
              <SearchableDropdown
                id="asg-worker-select"
                label="Worker"
                multiple
                values={workerIds}
                options={workerDropdownOptions}
                placeholder={`Choose one or more from ${metadata.workers.length} converted workers`}
                searchPlaceholder="Search by name, email, or position..."
                emptyText="No converted workers available"
                onMultiChange={handleWorkersChange}
              />
              {selectedWorkers.length > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {selectedWorkers.map((sw) => (
                    <span
                      key={sw.workerId}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] py-0.5 pl-2.5 pr-1.5 text-xs font-medium text-[#0F172A]"
                    >
                      <span>{sw.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${sw.name}`}
                        onClick={() => handleWorkersChange(workerIds.filter((id) => id !== sw.workerId))}
                        className="cursor-pointer rounded-full p-0.5 text-[#64748B] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {selectedWorkers.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => handleWorkersChange([])}
                      className="cursor-pointer px-1.5 py-0.5 text-xs font-medium text-[#64748B] hover:text-[#0F172A] hover:underline"
                    >
                      Clear all
                    </button>
                  ) : null}
                </div>
              ) : null}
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

            {/* Department Dropdown */}
            <div>
              <label htmlFor="asg-dept-select" className="mb-1.5 block text-sm font-medium text-[#1E293B]">
                Department
              </label>
              <select
                id="asg-dept-select"
                value={departmentKey}
                onChange={(e) => setDepartmentKey(e.target.value)}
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

            {/* Optional Notes */}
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

            {/* Availability / Overlap Warning */}
            {overlappingWorkers.length > 0 ? (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p>
                      <span className="font-semibold">
                        {overlappingWorkers.length === 1
                          ? overlappingWorkers[0].availableFrom
                            ? `Not available until ${formatCompactDate(overlappingWorkers[0].availableFrom)}.`
                            : "Currently on an active assignment."
                          : `${overlappingWorkers.length} selected workers have existing active assignments.`}
                      </span>{" "}
                      {overlappingWorkers.length === 1
                        ? `${overlappingWorkers[0].name} is assigned at ${
                            overlappingWorkers[0].activeAssignmentFacilityName || "another location"
                          }${
                            overlappingWorkers[0].activeAssignmentEndDate
                              ? ` through ${formatCompactDate(overlappingWorkers[0].activeAssignmentEndDate)}`
                              : " (ongoing)"
                          }.`
                        : overlappingWorkers.map((w) => w.name).join(", ")}
                    </p>
                    {overlappingWorkers.some((w) => w.activeAssignmentId) ? (
                      <label className="flex cursor-pointer items-center gap-2 font-medium text-[#78350F]">
                        <input
                          type="checkbox"
                          checked={endPreviousOnCreate}
                          onChange={(e) => setEndPreviousOnCreate(e.target.checked)}
                          className="h-4 w-4 rounded border-[#D97706] accent-[#D97706]"
                        />
                        {overlappingWorkers.length === 1
                          ? "End current assignment today and transition to this placement"
                          : `End ${overlappingWorkers.filter((w) => w.activeAssignmentId).length} active assignments today and transition`}
                      </label>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Credential Flag Notice */}
            {credentialFlaggedWorkers.length > 0 ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#991B1B]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <div>
                  <span className="font-semibold">Credential flag:</span>{" "}
                  {credentialFlaggedWorkers
                    .map((w) => `${w.name} (${w.missingCredentialNames.join(", ")})`)
                    .join("; ")}{" "}
                  pending or expired. They may not be schedulable on shifts until approved.
                </div>
              </div>
            ) : null}

            {/* Live Summary Bar */}
            {selectedWorkers.length > 0 && selectedLocation ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs text-[#334155]">
                <span className="font-semibold text-[#0F172A]">
                  {selectedWorkers.length === 1
                    ? selectedWorkers[0].name
                    : `${selectedWorkers.length} workers (${selectedWorkers[0].name} +${selectedWorkers.length - 1})`}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                <span>
                  {[
                    !isSmb ? selectedLocation.clientName : null,
                    selectedLocation.name,
                    selectedDepartment?.name,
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
                {submitting
                  ? "Creating..."
                  : workerIds.length > 1
                    ? `Create ${workerIds.length} Assignments`
                    : "Create Assignment"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
