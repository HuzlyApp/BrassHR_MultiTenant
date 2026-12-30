import type { SupabaseClient } from "@supabase/supabase-js";

export type TenantSchedulingRules = {
  tenantId: string;
  availabilityFeedsAutoFill: boolean;
  requireApprovedCredentials: boolean;
  availabilityChangesImmediate: boolean;
  maxHoursPerWeekDefault: number;
  updatedAt: string | null;
  migrationPending?: boolean;
};

export const DEFAULT_TENANT_SCHEDULING_RULES = {
  availabilityFeedsAutoFill: true,
  requireApprovedCredentials: true,
  availabilityChangesImmediate: true,
  maxHoursPerWeekDefault: 40,
} as const;

type SchedulingRulesRow = {
  tenant_id: string;
  availability_feeds_auto_fill: boolean | null;
  require_approved_credentials: boolean | null;
  availability_changes_immediate: boolean | null;
  max_hours_per_week_default: number | null;
  updated_at: string | null;
};

function isMissingSchedulingRulesTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: string }).code ?? "");
  const msg = String((error as { message?: string }).message ?? "");
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    (/tenant_scheduling_rules/i.test(msg) && /does not exist|schema cache/i.test(msg))
  );
}

function mapRow(row: SchedulingRulesRow): TenantSchedulingRules {
  return {
    tenantId: String(row.tenant_id),
    availabilityFeedsAutoFill: row.availability_feeds_auto_fill !== false,
    requireApprovedCredentials: row.require_approved_credentials !== false,
    availabilityChangesImmediate: row.availability_changes_immediate !== false,
    maxHoursPerWeekDefault:
      typeof row.max_hours_per_week_default === "number" &&
      Number.isFinite(row.max_hours_per_week_default)
        ? Math.min(80, Math.max(8, Math.round(row.max_hours_per_week_default)))
        : DEFAULT_TENANT_SCHEDULING_RULES.maxHoursPerWeekDefault,
    updatedAt: row.updated_at ?? null,
  };
}

export async function loadTenantSchedulingRules(
  supabase: SupabaseClient,
  tenantId: string,
): Promise<TenantSchedulingRules> {
  const { data, error } = await supabase
    .from("tenant_scheduling_rules")
    .select(
      "tenant_id, availability_feeds_auto_fill, require_approved_credentials, availability_changes_immediate, max_hours_per_week_default, updated_at",
    )
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) {
    if (isMissingSchedulingRulesTable(error)) {
      return {
        tenantId,
        ...DEFAULT_TENANT_SCHEDULING_RULES,
        updatedAt: null,
        migrationPending: true,
      };
    }
    throw error;
  }

  if (!data) {
    return {
      tenantId,
      ...DEFAULT_TENANT_SCHEDULING_RULES,
      updatedAt: null,
    };
  }

  return mapRow(data as SchedulingRulesRow);
}

export async function saveTenantSchedulingRules(
  supabase: SupabaseClient,
  tenantId: string,
  patch: Partial<{
    availabilityFeedsAutoFill: boolean;
    requireApprovedCredentials: boolean;
    availabilityChangesImmediate: boolean;
    maxHoursPerWeekDefault: number;
  }>,
): Promise<TenantSchedulingRules> {
  const current = await loadTenantSchedulingRules(supabase, tenantId);
  if (current.migrationPending) {
    throw new Error("Scheduling rules table is not migrated on this database yet.");
  }

  const next = {
    tenant_id: tenantId,
    availability_feeds_auto_fill:
      typeof patch.availabilityFeedsAutoFill === "boolean"
        ? patch.availabilityFeedsAutoFill
        : current.availabilityFeedsAutoFill,
    require_approved_credentials:
      typeof patch.requireApprovedCredentials === "boolean"
        ? patch.requireApprovedCredentials
        : current.requireApprovedCredentials,
    availability_changes_immediate:
      typeof patch.availabilityChangesImmediate === "boolean"
        ? patch.availabilityChangesImmediate
        : current.availabilityChangesImmediate,
    max_hours_per_week_default:
      typeof patch.maxHoursPerWeekDefault === "number" && Number.isFinite(patch.maxHoursPerWeekDefault)
        ? Math.min(80, Math.max(8, Math.round(patch.maxHoursPerWeekDefault)))
        : current.maxHoursPerWeekDefault,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("tenant_scheduling_rules")
    .upsert(next, { onConflict: "tenant_id" })
    .select(
      "tenant_id, availability_feeds_auto_fill, require_approved_credentials, availability_changes_immediate, max_hours_per_week_default, updated_at",
    )
    .single();

  if (error) throw error;
  return mapRow(data as SchedulingRulesRow);
}
