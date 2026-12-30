"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import SettingsSelect from "@/app/admin_recruiter/settings/SettingsSelect";
import { useScreenFetch, withScreenCache } from "@/lib/caching/screen-cache";
import type { PositionRequiredCredential } from "@/lib/scheduling/employee-schedule";

type FacilityOption = { id: string; name: string };

type CredentialsConfigPayload = {
  rules?: PositionRequiredCredential[];
  facilities?: FacilityOption[];
  positions?: string[];
  error?: string;
};

function CredentialTypesPanel({ canEdit = true }: { canEdit?: boolean }) {
  const screenFetch = useScreenFetch();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState<PositionRequiredCredential[]>([]);
  const [facilities, setFacilities] = useState<FacilityOption[]>([]);
  const [positions, setPositions] = useState<string[]>([]);
  const [credentialName, setCredentialName] = useState("");
  const [positionTitle, setPositionTitle] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [isMandatory, setIsMandatory] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await screenFetch("/api/admin/scheduling/credentials-config", {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as CredentialsConfigPayload;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load credential types.");
      }
      setRules(Array.isArray(payload.rules) ? payload.rules : []);
      setFacilities(Array.isArray(payload.facilities) ? payload.facilities : []);
      setPositions(Array.isArray(payload.positions) ? payload.positions : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load credential types.");
    } finally {
      setLoading(false);
    }
  }, [screenFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const facilityNameById = useMemo(
    () => new Map(facilities.map((facility) => [facility.id, facility.name])),
    [facilities],
  );

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || busy) return;
    const cleanCred = credentialName.trim();
    const cleanPos = positionTitle.trim();
    if (!cleanCred || !cleanPos) {
      toast.error("Enter both a credential name and a required position.");
      return;
    }

    setBusy(true);
    try {
      const response = await screenFetch("/api/admin/scheduling/credentials-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentialName: cleanCred,
          positionTitle: cleanPos,
          facilityId: facilityId || null,
          isMandatory,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to save credential type.");
      }
      setCredentialName("");
      toast.success(`Saved ${cleanCred} for ${cleanPos}.`);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save credential type.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      const response = await screenFetch(
        `/api/admin/scheduling/credentials-config?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to remove credential type.");
      }
      setRules((cur) => cur.filter((rule) => rule.id !== id));
      toast.success("Credential rule removed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove credential type.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading credential types</span>
        <div className="h-24 rounded-xl bg-[#E5E7EB] motion-safe:animate-pulse" />
        <div className="h-44 rounded-xl bg-[#E5E7EB] motion-safe:animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {canEdit ? (
        <form
          onSubmit={handleAdd}
          className="grid grid-cols-1 gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4 sm:grid-cols-12 sm:items-end"
        >
          <label className="block sm:col-span-4">
            <span className="mb-1 block text-xs font-semibold text-[#334155]">Credential</span>
            <input
              type="text"
              value={credentialName}
              onChange={(e) => setCredentialName(e.target.value)}
              placeholder="e.g. BLS, RN License"
              className="h-10 w-full rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8] transition hover:border-[#94A3B8] focus:border-[color:var(--brand-secondary,#012352)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_16%,transparent)]"
            />
          </label>
          <label className="block sm:col-span-3">
            <span className="mb-1 block text-xs font-semibold text-[#334155]">Required for</span>
            <input
              type="text"
              list="settings-cred-positions"
              value={positionTitle}
              onChange={(e) => setPositionTitle(e.target.value)}
              placeholder="e.g. RN, LPN, CNA"
              className="h-10 w-full rounded-[8px] border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8] transition hover:border-[#94A3B8] focus:border-[color:var(--brand-secondary,#012352)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_16%,transparent)]"
            />
            <datalist id="settings-cred-positions">
              {positions.map((pos) => (
                <option key={pos} value={pos} />
              ))}
            </datalist>
          </label>
          <div className="block sm:col-span-3">
            <span className="mb-1 block text-xs font-semibold text-[#334155]">Location</span>
            <SettingsSelect
              aria-label="Location scope"
              value={facilityId}
              onChange={setFacilityId}
              placeholder="All locations"
              searchable={facilities.length > 6}
              searchPlaceholder="Search locations..."
              triggerClassName="rounded-[8px]"
              options={[
                { value: "", label: "All locations" },
                ...facilities.map((facility) => ({
                  value: facility.id,
                  label: facility.name,
                })),
              ]}
            />
          </div>
          <div className="flex h-10 items-center justify-between gap-2 sm:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#334155]">
              <input
                type="checkbox"
                checked={isMandatory}
                onChange={(e) => setIsMandatory(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[color:var(--brand-secondary,#012352)]"
              />
              Mandatory
            </label>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[color:var(--brand-primary,#BC8B41)] px-3.5 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add
            </button>
          </div>
        </form>
      ) : null}

      <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
        {rules.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#6B7280]">
            No credential types configured yet. Add a required credential for a position above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#475569]">
                <tr>
                  <th className="px-4 py-3">Credential</th>
                  <th className="px-4 py-3">Required for</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Rule</th>
                  {canEdit ? <th className="px-4 py-3 text-right">Actions</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {rules.map((rule) => (
                  <tr key={rule.id} className="hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 font-semibold text-[#0F172A]">
                      {rule.credentialName}
                    </td>
                    <td className="px-4 py-3 text-[#334155]">{rule.positionTitle}</td>
                    <td className="px-4 py-3 text-[#64748B]">
                      {rule.facilityId ? facilityNameById.get(rule.facilityId) ?? "Location" : "All locations"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          rule.isMandatory
                            ? "bg-[#FEF2F2] text-[#B91C1C]"
                            : "bg-[#F1F5F9] text-[#475569]"
                        }`}
                      >
                        {rule.isMandatory ? "Mandatory" : "Recommended"}
                      </span>
                    </td>
                    {canEdit ? (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(rule.id)}
                          aria-label={`Remove ${rule.credentialName} for ${rule.positionTitle}`}
                          className="inline-flex cursor-pointer items-center justify-center rounded-lg p-1.5 text-[#64748B] transition hover:bg-[#FEF2F2] hover:text-[#B91C1C] disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default withScreenCache("settings", CredentialTypesPanel, null);
