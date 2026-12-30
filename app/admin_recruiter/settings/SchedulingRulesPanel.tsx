"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useScreenFetch, useScreenState, withScreenCache } from "@/lib/caching/screen-cache";
import {
  DEFAULT_TENANT_SCHEDULING_RULES,
  type TenantSchedulingRules,
} from "@/lib/scheduling/scheduling-rules";

const WEEKLY_HOURS_OPTIONS = [32, 36, 40, 48, 60] as const;

function RuleSwitch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? "bg-[color:var(--brand-secondary,#012352)]" : "bg-[#CBD5E1]"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

type RulesResponse = {
  canManage?: boolean;
  rules?: TenantSchedulingRules;
  error?: string;
};

function SchedulingRulesPanel() {
  const screenFetch = useScreenFetch();
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [canManage, setCanManage] = useScreenState("SchedulingRulesPanel.canManage", false, true);
  const [rules, setRules] = useState<Omit<TenantSchedulingRules, "tenantId" | "updatedAt">>({
    ...DEFAULT_TENANT_SCHEDULING_RULES,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await screenFetch("/api/admin/scheduling/rules", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as RulesResponse;
      if (!response.ok || !payload.rules) {
        throw new Error(payload.error || "Failed to load scheduling rules.");
      }
      setCanManage(Boolean(payload.canManage));
      setRules({
        availabilityFeedsAutoFill: payload.rules.availabilityFeedsAutoFill,
        requireApprovedCredentials: payload.rules.requireApprovedCredentials,
        availabilityChangesImmediate: payload.rules.availabilityChangesImmediate,
        maxHoursPerWeekDefault: payload.rules.maxHoursPerWeekDefault,
        migrationPending: payload.rules.migrationPending,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load scheduling rules.");
    } finally {
      setLoading(false);
    }
  }, [screenFetch, setCanManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateRule = async <K extends "availabilityFeedsAutoFill" | "requireApprovedCredentials" | "availabilityChangesImmediate" | "maxHoursPerWeekDefault">(
    key: K,
    value: TenantSchedulingRules[K],
  ) => {
    if (!canManage || savingKey) return;
    const previous = { ...rules };
    setRules((cur) => ({ ...cur, [key]: value }));
    setSavingKey(key);
    try {
      const response = await screenFetch("/api/admin/scheduling/rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: value }),
      });
      const payload = (await response.json().catch(() => ({}))) as RulesResponse;
      if (!response.ok || !payload.rules) {
        throw new Error(payload.error || "Failed to save scheduling rule.");
      }
      setRules({
        availabilityFeedsAutoFill: payload.rules.availabilityFeedsAutoFill,
        requireApprovedCredentials: payload.rules.requireApprovedCredentials,
        availabilityChangesImmediate: payload.rules.availabilityChangesImmediate,
        maxHoursPerWeekDefault: payload.rules.maxHoursPerWeekDefault,
        migrationPending: payload.rules.migrationPending,
      });
      toast.success("Scheduling rules updated.");
    } catch (error) {
      setRules(previous);
      toast.error(error instanceof Error ? error.message : "Failed to save scheduling rule.");
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading scheduling rules</span>
        <div className="h-44 rounded-xl bg-[#E5E7EB] motion-safe:animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {rules.migrationPending ? (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]">
          Showing default rules until the scheduling rules migration is applied to this environment.
        </div>
      ) : null}

      <section className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB] bg-white">
        <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-5 text-[#0F172A]">
              Worker availability feeds auto-fill
            </h3>
            <p className="mt-0.5 text-xs leading-[15px] text-[#6B7280]">
              Unavailable workers are skipped in auto-fill and offers; partial availability ranks lower.
            </p>
          </div>
          <RuleSwitch
            checked={rules.availabilityFeedsAutoFill}
            onChange={(next) => void updateRule("availabilityFeedsAutoFill", next)}
            disabled={!canManage || Boolean(savingKey) || Boolean(rules.migrationPending)}
            label="Worker availability feeds auto-fill"
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-5 text-[#0F172A]">
              Required credentials must be approved
            </h3>
            <p className="mt-0.5 text-xs leading-[15px] text-[#6B7280]">
              Workers with an expired or pending required credential cannot be scheduled without an Admin override.
            </p>
          </div>
          <RuleSwitch
            checked={rules.requireApprovedCredentials}
            onChange={(next) => void updateRule("requireApprovedCredentials", next)}
            disabled={!canManage || Boolean(savingKey) || Boolean(rules.migrationPending)}
            label="Required credentials must be approved"
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-5 text-[#0F172A]">
              Availability changes apply immediately
            </h3>
            <p className="mt-0.5 text-xs leading-[15px] text-[#6B7280]">
              Worker weekly availability and unavailable dates take effect right away with no approval queue.
            </p>
          </div>
          <RuleSwitch
            checked={rules.availabilityChangesImmediate}
            onChange={(next) => void updateRule("availabilityChangesImmediate", next)}
            disabled={!canManage || Boolean(savingKey) || Boolean(rules.migrationPending)}
            label="Availability changes apply immediately"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-5 text-[#0F172A]">
              Default weekly hours limit
            </h3>
            <p className="mt-0.5 text-xs leading-[15px] text-[#6B7280]">
              Default weekly hour cap before overtime warnings trigger when assigning shifts.
            </p>
          </div>
          <select
            aria-label="Default weekly hours limit"
            value={rules.maxHoursPerWeekDefault}
            disabled={!canManage || Boolean(savingKey) || Boolean(rules.migrationPending)}
            onChange={(e) => void updateRule("maxHoursPerWeekDefault", Number(e.target.value))}
            className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm font-medium text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {WEEKLY_HOURS_OPTIONS.map((hours) => (
              <option key={hours} value={hours}>
                {hours} hours / week
              </option>
            ))}
          </select>
        </div>
      </section>

      {!canManage ? (
        <p className="text-xs text-[#6B7280]">
          You can view these scheduling rules, but only an Admin can change them.
        </p>
      ) : null}
    </div>
  );
}

export default withScreenCache("settings", SchedulingRulesPanel, null);
