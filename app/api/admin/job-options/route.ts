import { NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { EMPLOYMENT_TYPES, SOURCE_TYPES } from "@/lib/jobs/types";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { industryKeyFromLegacyLabel } from "@/lib/ai-catalog/industry-catalog";
import { resolveOnboardingLibraryForFlows } from "@/lib/onboarding/onboarding-libraries";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { isSmbTenant } from "@/lib/tenant/smb-gating";

export async function GET() {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  try {
    const tenantId = await resolveStaffTenantId(supabase, auth);
    if (!tenantId) return NextResponse.json({ error: "No tenant selected" }, { status: 400 });

    // Align override dropdown with the default Workflows library list (BUG-154).
    const defaultLibrary = await resolveOnboardingLibraryForFlows(supabase, tenantId, {
      librarySlug: "onboarding",
    });

    const workflowsQuery = defaultLibrary?.id ? supabase
      .from("onboarding_flows")
      .select("id, name, library_id")
      .eq("tenant_id", tenantId)
      .eq("status", "published")
      .eq("library_id", defaultLibrary.id)
      .order("name") : Promise.resolve({ data: [], error: null });

    const [professions, specialties, workflows, tenant] = await Promise.all([
      supabase
        .from("tenant_professions")
        .select("id, name")
        .eq("tenant_id", tenantId)
        .eq("is_active", true)
        .order("name"),
      supabase
        .from("specialties")
        .select("id, profession_id, name, code")
        .or(`tenant_id.is.null,tenant_id.eq.${tenantId}`)
        .eq("is_active", true)
        .order("name"),
      workflowsQuery,
      supabase.from("tenants").select("id, name, primary_industry_key, industry").eq("id", tenantId).maybeSingle(),
    ]);
    const error = professions.error ?? specialties.error ?? workflows.error ?? tenant.error;
    if (error) throw error;

    const smb = await isSmbTenant(supabase, tenantId).catch(() => false);
    let departments: Array<{ id: string; name: string }> = [];
    let locations: Array<{ id: string; name: string }> = [];
    if (smb) {
      const [departmentRows, locationRows, clientRows] = await Promise.all([
        supabase
          .from("departments")
          .select("id, name")
          .eq("tenant_id", tenantId)
          .eq("is_active", true)
          .order("name"),
        supabase
          .from("facility")
          .select("id, name, client_id")
          .eq("tenant_id", tenantId)
          .is("archived_at", null)
          .order("name"),
        supabase.from("clients").select("id").eq("tenant_id", tenantId).is("archived_at", null),
      ]);
      if (departmentRows.error) throw departmentRows.error;
      if (locationRows.error) throw locationRows.error;
      if (clientRows.error) throw clientRows.error;
      const activeClientIds = new Set((clientRows.data ?? []).map((row) => String(row.id)));
      departments = (departmentRows.data ?? [])
        .map((row) => ({ id: String(row.id), name: String(row.name ?? "").trim() }))
        .filter((row) => row.id && row.name);
      locations = (locationRows.data ?? [])
        .filter((row) => !row.client_id || activeClientIds.has(String(row.client_id)))
        .map((row) => ({
          id: String(row.id),
          name: String(row.name ?? "").trim(),
        }))
        .filter((row) => row.id && row.name);
    }

    const tenantName = tenant.data?.name ? String(tenant.data.name).trim() : "";
    const employerOfRecordOptions = tenantName
      ? [{ id: String(tenant.data?.id ?? tenantId), name: tenantName }]
      : [];
    const primaryIndustryKey =
      (tenant.data?.primary_industry_key ? String(tenant.data.primary_industry_key) : null) ||
      industryKeyFromLegacyLabel(tenant.data?.industry ? String(tenant.data.industry) : null);

    return NextResponse.json({
      professions: professions.data ?? [],
      specialties: specialties.data ?? [],
      workflows:
        auth.role === "admin" || auth.godAdmin
          ? (workflows.data ?? []).map((row) => ({ id: row.id, name: row.name }))
          : [],
      employmentTypes: EMPLOYMENT_TYPES,
      sourceTypes: SOURCE_TYPES,
      departments,
      locations,
      employerOfRecordOptions,
      canManageWorkflows: auth.role === "admin" || auth.godAdmin,
      primaryIndustryKey,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load job options" },
      { status: 500 }
    );
  }
}
