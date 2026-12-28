"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Check, Lock, ShieldCheck } from "lucide-react";
import { useScreenFetch } from "@/lib/caching/screen-cache";
import { useStaffModuleAccess } from "@/lib/admin/hooks/use-staff-module-access";
import {
  CLIENT_SUB_ROLE_LABELS,
  DEFAULT_VIEW_ONLY_PERMISSIONS,
  FULL_ACCESS_PERMISSIONS,
  detectClientPermissionPreset,
  type ClientPermissionPreset,
  type ClientPortalPermissionAuditRow,
  type ClientPortalPermissions,
  type ClientPortalSubRole,
  type ClientPortalUserRow,
} from "@/lib/facilities/client-portal-permissions";

type PortalPermissionsPayload = {
  client: { id: string; name: string };
  locations: { id: string; name: string }[];
  permissions: ClientPortalPermissions;
  preset: ClientPermissionPreset;
  canEdit: boolean;
  audit: ClientPortalPermissionAuditRow[];
  users: ClientPortalUserRow[];
  departments: { id: string; name: string }[];
};

const EXPOSURE_WARNINGS: Partial<Record<keyof ClientPortalPermissions, string>> = {
  canDownload: "Client users will be able to download schedules as CSV and PDF.",
  canCreateShifts: "Client users will be able to add shifts and request coverage.",
  canEditShifts: "Client users will be able to edit shift times and notes on staffed shifts.",
  canCancelShifts: "Client users will be able to cancel shifts (subject to the cutoff window).",
  canApproveTimesheets: "Client users will approve worked timesheets before payroll.",
  canRateWorkers: "Client users will be able to rate workers and mark Do Not Return.",
  showBillRates: "Client users will see agreed bill rates on shifts and downloads.",
};

const SECTION_CARD = "rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm sm:p-6";

function Switch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-[#155DFC]" : "bg-[#CBD5E1]"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

export default function ClientPortalPermissionsCard({
  clientId,
  clientName,
}: {
  clientId: string;
  clientName: string;
}) {
  const screenFetch = useScreenFetch();
  const { edition } = useStaffModuleAccess();
  const [data, setData] = useState<PortalPermissionsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    nextPermissions: ClientPortalPermissions;
  } | null>(null);

  const load = useCallback(async () => {
    if (edition === "smb") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await screenFetch(
        `/api/admin/clients/${encodeURIComponent(clientId)}/portal-permissions`,
        { cache: "no-store" }
      );
      const payload = await response.json();
      if (!response.ok) {
        if (response.status === 403) {
          setData(null);
          return;
        }
        throw new Error(payload.error || "Could not load client portal permissions.");
      }
      setData(payload as PortalPermissionsPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load client portal permissions.");
    } finally {
      setLoading(false);
    }
  }, [clientId, edition, screenFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  if (edition === "smb") return null;

  const savePermissions = async (nextPermissions: ClientPortalPermissions, toastMsg?: string) => {
    if (!data || saving || !data.canEdit) return;
    setSaving(true);
    setError(null);
    try {
      const response = await screenFetch(
        `/api/admin/clients/${encodeURIComponent(clientId)}/portal-permissions`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(nextPermissions),
        }
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not save permissions.");
      setData((prev) =>
        prev
          ? {
              ...prev,
              permissions: payload.permissions,
              preset: payload.preset,
              audit: payload.audit,
            }
          : prev
      );
      toast.success(toastMsg || "Client portal permissions updated.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save permissions.";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const saveUserScope = async (
    userId: string,
    portalRole: ClientPortalSubRole,
    departmentIds: string[]
  ) => {
    if (!data || !data.canEdit || savingUserId) return;
    setSavingUserId(userId);
    setError(null);
    try {
      const response = await screenFetch(
        `/api/admin/clients/${encodeURIComponent(clientId)}/portal-permissions`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, portalRole, departmentIds }),
        }
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not save user access.");
      setData((prev) => (prev ? { ...prev, users: payload.users, audit: payload.audit } : prev));
      toast.success("Client user access updated.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save user access.";
      setError(message);
      toast.error(message);
    } finally {
      setSavingUserId(null);
    }
  };

  const applyPreset = (preset: "full" | "view_only") => {
    if (!data || !data.canEdit || saving) return;
    const next =
      preset === "full" ? { ...FULL_ACCESS_PERMISSIONS } : { ...DEFAULT_VIEW_ONLY_PERMISSIONS };
    if (preset === "full" && data.preset !== "full") {
      setPendingConfirm({
        title: `Apply Full access to ${clientName}?`,
        body: `This turns on downloads, shift requests/edits/cancellations, assignment approvals, attendance flags, ratings, timesheet approvals, and bill rates for ${clientName} portal users.`,
        confirmLabel: "Apply Full access",
        nextPermissions: next,
      });
      return;
    }
    void savePermissions(
      next,
      `${clientName} set to ${preset === "full" ? "Full access" : "View only"}.`
    );
  };

  const toggleBool = (key: keyof ClientPortalPermissions, label: string, nextValue: boolean) => {
    if (!data || !data.canEdit || saving) return;
    const nextPermissions = { ...data.permissions, [key]: nextValue };
    const warning = nextValue ? EXPOSURE_WARNINGS[key] : undefined;
    if (nextValue && !data.permissions[key] && warning) {
      setPendingConfirm({
        title: `Turn on "${label}" for ${clientName}?`,
        body: `${warning} This applies to ${clientName} portal users right away.`,
        confirmLabel: "Turn on",
        nextPermissions,
      });
      return;
    }
    void savePermissions(nextPermissions);
  };

  const updateField = <K extends keyof ClientPortalPermissions>(
    key: K,
    value: ClientPortalPermissions[K]
  ) => {
    if (!data || !data.canEdit || saving) return;
    const next: ClientPortalPermissions = { ...data.permissions, [key]: value };
    if (key === "approveAssignmentsMode" && value === "off") {
      next.autoApproveHours = 0;
    }
    void savePermissions(next);
  };

  if (loading) {
    return (
      <section className={SECTION_CARD} aria-label="Client portal permissions">
        <div className="h-6 w-56 animate-pulse rounded bg-[#E2E8F0]" />
        <div className="mt-4 h-36 animate-pulse rounded-xl bg-[#F1F5F9]" />
      </section>
    );
  }

  if (!data) {
    if (!error) return null;
    return (
      <section className={SECTION_CARD} aria-label="Client portal permissions">
        <p className="text-sm text-[#B91C1C]">{error}</p>
      </section>
    );
  }

  const perms = data.permissions;
  const preset = detectClientPermissionPreset(perms);
  const disabled = !data.canEdit || saving;

  return (
    <section className={SECTION_CARD} aria-label="Client portal permissions">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F1F5F9] pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#155DFC]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">Client portal permissions</h2>
            <p className="mt-0.5 text-sm text-[#64748B]">
              Controls what {clientName} users can see and do across{" "}
              {data.locations.length} location{data.locations.length === 1 ? "" : "s"}
              {data.locations.length
                ? `: ${data.locations.map((l) => l.name).join(", ")}`
                : ""}.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
            Template
          </span>
          <div
            role="group"
            aria-label="Permission template"
            className="inline-flex rounded-lg bg-[#F1F5F9] p-1"
          >
            {(
              [
                ["full", "Full access"],
                ["view_only", "View only"],
                ["custom", "Custom"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={disabled || key === "custom"}
                onClick={() => {
                  if (key !== "custom") applyPreset(key);
                }}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                  preset === key
                    ? "bg-white text-[#0F172A] shadow-xs"
                    : "text-[#64748B] hover:text-[#0F172A]"
                } disabled:cursor-default`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <div role="alert" className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]">
          {error}
        </div>
      ) : null}

      <div className="divide-y divide-[#F1F5F9]">
        {/* Schedule */}
        <div className="py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Schedule
          </p>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">View schedule</p>
                <p className="text-xs text-[#64748B]">
                  See published shifts, who&apos;s coming, and fill status at assigned locations.
                </p>
              </div>
              <Switch checked={true} disabled={true} label="View schedule" onChange={() => {}} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">Download</p>
                <p className="text-xs text-[#64748B]">PDF and CSV exports of visible schedules.</p>
              </div>
              <Switch
                checked={perms.canDownload}
                disabled={disabled}
                label="Download"
                onChange={(val) => toggleBool("canDownload", "Download", val)}
              />
            </div>
          </div>
        </div>

        {/* Shifts */}
        <div className="py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Shifts
          </p>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">
                  Add shifts / request coverage
                </p>
                <p className="text-xs text-[#64748B]">
                  New shifts arrive on the agency schedule as &ldquo;Requested · agency filling&rdquo;.
                </p>
              </div>
              <Switch
                checked={perms.canCreateShifts}
                disabled={disabled}
                label="Add shifts / request coverage"
                onChange={(val) => toggleBool("canCreateShifts", "Add shifts / request coverage", val)}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">Edit shifts</p>
                <p className="text-xs text-[#64748B]">
                  Change shift times and notes; assigned workers and coordinators are notified.
                </p>
              </div>
              <Switch
                checked={perms.canEditShifts}
                disabled={disabled}
                label="Edit shifts"
                onChange={(val) => toggleBool("canEditShifts", "Edit shifts", val)}
              />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">Cancel shifts</p>
                <p className="text-xs text-[#64748B]">
                  Shows a late-cancel warning when cancelled inside the cutoff window.
                </p>
                {perms.canCancelShifts ? (
                  <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-[#334155]">
                    Late-cancel window
                    <select
                      aria-label="Late-cancel window"
                      disabled={disabled}
                      value={perms.cancellationCutoffHours}
                      onChange={(e) =>
                        updateField(
                          "cancellationCutoffHours",
                          Number(e.target.value) as 12 | 24 | 48 | 72
                        )
                      }
                      className="h-7 rounded-md border border-[#CBD5E1] bg-white px-2 text-xs"
                    >
                      {[12, 24, 48, 72].map((h) => (
                        <option key={h} value={h}>
                          {h} h
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              <Switch
                checked={perms.canCancelShifts}
                disabled={disabled}
                label="Cancel shifts"
                onChange={(val) => toggleBool("canCancelShifts", "Cancel shifts", val)}
              />
            </div>
          </div>
        </div>

        {/* Assignments */}
        <div className="py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Assignments
          </p>
          <div>
            <p className="text-sm font-semibold text-[#0F172A]">Approve proposed workers</p>
            <p className="text-xs text-[#64748B]">
              Client approves or declines each worker proposed by your agency.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-lg bg-[#F1F5F9] p-0.5">
                {(
                  [
                    ["off", "Off"],
                    ["optional", "Optional"],
                    ["required", "Required"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={disabled}
                    onClick={() => updateField("approveAssignmentsMode", mode)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      perms.approveAssignmentsMode === mode
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#64748B]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {perms.approveAssignmentsMode !== "off" ? (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155]">
                  Auto-approve after
                  <select
                    aria-label="Auto-approve hours"
                    disabled={disabled}
                    value={perms.autoApproveHours}
                    onChange={(e) =>
                      updateField(
                        "autoApproveHours",
                        Number(e.target.value) as 0 | 4 | 12 | 24
                      )
                    }
                    className="h-7 rounded-md border border-[#CBD5E1] bg-white px-2 text-xs"
                  >
                    {[
                      [0, "never"],
                      [4, "4 h"],
                      [12, "12 h"],
                      [24, "24 h"],
                    ].map(([val, text]) => (
                      <option key={val} value={val}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs text-[#64748B]">
              {perms.approveAssignmentsMode === "off"
                ? "Proposed workers are confirmed directly by your agency team."
                : perms.approveAssignmentsMode === "optional"
                  ? "Clients may approve or decline; silence counts as approval at shift start."
                  : `Worker isn't confirmed until the client approves${
                      perms.autoApproveHours ? ` or ${perms.autoApproveHours} h pass` : ""
                    }.`}
            </p>
          </div>
        </div>

        {/* Time & attendance */}
        <div className="py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Time &amp; attendance
          </p>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">Flag late / no-show</p>
                <p className="text-xs text-[#64748B]">
                  Flags go to your coordinators and attach to the shift and timesheet.
                </p>
              </div>
              <Switch
                checked={perms.canFlagAttendance}
                disabled={disabled}
                label="Flag late / no-show"
                onChange={(val) => toggleBool("canFlagAttendance", "Flag late / no-show", val)}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">Approve timesheets</p>
                <p className="text-xs text-[#64748B]">
                  Client timesheet approval runs before agency payroll approval.
                </p>
              </div>
              <Switch
                checked={perms.canApproveTimesheets}
                disabled={disabled}
                label="Approve timesheets"
                onChange={(val) => toggleBool("canApproveTimesheets", "Approve timesheets", val)}
              />
            </div>
          </div>
        </div>

        {/* Workers */}
        <div className="py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Workers
          </p>
          <div className="space-y-3">
            <div>
              <p className="text-sm font-semibold text-[#0F172A]">Worker details</p>
              <p className="text-xs text-[#64748B]">
                What the client sees about each worker on the schedule.
              </p>
              <div className="mt-2 inline-flex rounded-lg bg-[#F1F5F9] p-0.5">
                {(
                  [
                    ["name", "Name only"],
                    ["creds", "Name + credentials"],
                  ] as const
                ).map(([lvl, label]) => (
                  <button
                    key={lvl}
                    type="button"
                    disabled={disabled}
                    onClick={() => updateField("workerDetailsLevel", lvl)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      perms.workerDetailsLevel === lvl
                        ? "bg-white text-[#0F172A] shadow-xs"
                        : "text-[#64748B]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">
                  Rate workers and mark do-not-return
                </p>
                <p className="text-xs text-[#64748B]">
                  Ratings go to your agency team only; DNR blocks future proposals at this client.
                </p>
              </div>
              <Switch
                checked={perms.canRateWorkers}
                disabled={disabled}
                label="Rate workers and mark do-not-return"
                onChange={(val) =>
                  toggleBool("canRateWorkers", "Rate workers and mark do-not-return", val)
                }
              />
            </div>
          </div>
        </div>

        {/* Money */}
        <div className="py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
            Money
          </p>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">Show bill rates</p>
                <p className="text-xs text-[#64748B]">
                  Shown on shifts, downloads, and timesheets.
                </p>
              </div>
              <Switch
                checked={perms.showBillRates}
                disabled={disabled}
                label="Show bill rates"
                onChange={(val) => toggleBool("showBillRates", "Show bill rates", val)}
              />
            </div>
            <div className="flex items-center justify-between gap-4 text-[#64748B]">
              <div>
                <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
                  <Lock className="h-3.5 w-3.5" aria-hidden />
                  Pay rates and margin
                </p>
                <p className="text-xs">Never shown in the client portal.</p>
              </div>
              <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-semibold">
                Always hidden
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="mt-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-[#64748B]">
        Client users can have less, never more: a Client Manager sees only their departments, and
        a user marked view-only gets view and download only.
      </p>

      {/* Portal users */}
      <div className="mt-5 border-t border-[#F1F5F9] pt-4">
        <h3 className="text-sm font-semibold text-[#0F172A]">Portal users</h3>
        <p className="mt-0.5 text-xs text-[#64748B]">
          Client Admin gets everything enabled above. Client Manager is limited to the departments
          you pick (none picked means all departments). View only can view and download only.
        </p>
        {(data.users ?? []).length === 0 ? (
          <p className="mt-2 text-xs text-[#64748B]">
            No client portal logins are assigned to {clientName} yet.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[#F1F5F9]">
            {data.users.map((u) => {
              const rowDisabled = !data.canEdit || savingUserId !== null;
              return (
                <li key={u.userId} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0F172A]">{u.name}</p>
                      {u.email ? <p className="truncate text-xs text-[#64748B]">{u.email}</p> : null}
                    </div>
                    <select
                      aria-label={`Portal role for ${u.name}`}
                      value={u.portalRole}
                      disabled={rowDisabled}
                      onChange={(e) =>
                        void saveUserScope(u.userId, e.target.value as ClientPortalSubRole, u.departmentIds)
                      }
                      className="h-8 rounded-md border border-[#CBD5E1] bg-white px-2 text-xs"
                    >
                      {(["admin", "manager", "view_only"] as const).map((role) => (
                        <option key={role} value={role}>
                          {CLIENT_SUB_ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {u.portalRole === "manager" ? (
                    <div
                      className="mt-2 flex flex-wrap gap-2"
                      role="group"
                      aria-label={`Departments for ${u.name}`}
                    >
                      {(data.departments ?? []).length === 0 ? (
                        <p className="text-xs text-[#64748B]">
                          No departments are set up for this client&apos;s locations, so this manager
                          sees all departments.
                        </p>
                      ) : (
                        data.departments.map((d) => {
                          const on = u.departmentIds.includes(d.id);
                          return (
                            <label
                              key={d.id}
                              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                                on
                                  ? "border-[#155DFC] bg-[#EFF6FF] text-[#155DFC]"
                                  : "border-[#CBD5E1] text-[#334155]"
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="h-3 w-3"
                                checked={on}
                                disabled={rowDisabled}
                                onChange={() =>
                                  void saveUserScope(
                                    u.userId,
                                    "manager",
                                    on
                                      ? u.departmentIds.filter((id) => id !== d.id)
                                      : [...u.departmentIds, d.id]
                                  )
                                }
                              />
                              {d.name}
                            </label>
                          );
                        })
                      )}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Change history */}
      <div className="mt-5 border-t border-[#F1F5F9] pt-4">
        <h3 className="text-sm font-semibold text-[#0F172A]">Permission change history</h3>
        {data.audit.length === 0 ? (
          <p className="mt-2 text-xs text-[#64748B]">No permission changes recorded yet.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[#64748B]">
                <tr>
                  <th className="px-3 py-2 font-semibold">When</th>
                  <th className="px-3 py-2 font-semibold">Who</th>
                  <th className="px-3 py-2 font-semibold">Setting</th>
                  <th className="px-3 py-2 font-semibold">Before</th>
                  <th className="px-3 py-2 font-semibold">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {data.audit.slice(0, 15).map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-[#64748B]">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 font-medium text-[#0F172A]">{row.actorName}</td>
                    <td className="px-3 py-2 text-[#334155]">{row.what}</td>
                    <td className="px-3 py-2 text-[#64748B]">{row.beforeValue}</td>
                    <td className="px-3 py-2 font-medium text-[#047857]">{row.afterValue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pendingConfirm ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label={pendingConfirm.title}
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]" aria-hidden />
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">{pendingConfirm.title}</h3>
                <p className="mt-1.5 text-sm text-[#475569]">{pendingConfirm.body}</p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setPendingConfirm(null)}
                className="inline-flex h-9 items-center rounded-lg border border-[#CBD5E1] bg-white px-3.5 text-sm font-medium text-[#334155] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const next = pendingConfirm.nextPermissions;
                  setPendingConfirm(null);
                  void savePermissions(next);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#155DFC] px-3.5 text-sm font-semibold text-white hover:bg-[#0F4FD8]"
              >
                <Check className="h-4 w-4" aria-hidden />
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
