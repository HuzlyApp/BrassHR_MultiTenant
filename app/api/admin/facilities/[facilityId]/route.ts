import { invalidateDashboardCaches } from "@/lib/caching/invalidate-server";
import { validateClientCompanyName } from "@/lib/clients/validation";
import { NextRequest, NextResponse } from "next/server";
import { resolveStaffFacilityTenantContext } from "@/lib/facilities/staff-tenant-access";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { phoneValidationMessage } from "@/lib/tenant/business-info-validation";
import { normalizeClockInRadius, normalizeLocationStatus, normalizeLocationTimezone, parseLocationDepartments } from "@/lib/facilities/location-fields";
import { saveFacilityLocationSettings } from "@/lib/facilities/location-service";

export async function PATCH(req: NextRequest, context: { params: Promise<{ facilityId: string }> }) {
  const resolved = await resolveStaffFacilityTenantContext();
  if ("error" in resolved && resolved.error) return resolved.error;
  const { facilityId } = await context.params;
  if (!parseRequiredUuid(facilityId, "facilityId").ok) return NextResponse.json({ error: "Invalid facility" }, { status: 400 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const patch: { name?: string; phone?: string | null; archived_at?: string | null; location_status?: string } = {};
  if (body.action === "archive" || body.action === "restore") {
    patch.archived_at = body.action === "archive" ? new Date().toISOString() : null;
    patch.location_status = body.action === "archive" ? "inactive" : "active";
  } else if (body.action === "edit") {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const nameError = validateClientCompanyName(name, "Location name");
    if (nameError) return NextResponse.json({ error: nameError }, { status: 400 });
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const phoneError = phone ? phoneValidationMessage(phone) : null;
    if (phoneError) return NextResponse.json({ error: phoneError }, { status: 400 });
    patch.name = name;
    patch.phone = phone || null;
    if (body.status != null) patch.location_status = normalizeLocationStatus(body.status);
  } else return NextResponse.json({ error: "Choose edit, archive or restore." }, { status: 400 });
  let { data, error } = await resolved.supabase.from("facility").update(patch)
    .eq("tenant_id", resolved.tenantId).eq("id", facilityId).select("id, name, phone, archived_at").maybeSingle();
  if (error && /location_status/i.test(error.message ?? "")) {
    const fallback = { ...patch };
    delete fallback.location_status;
    if (body.action === "edit" && body.status === "inactive") fallback.archived_at = new Date().toISOString();
    if (body.action === "edit" && body.status === "active") fallback.archived_at = null;
    const retry = await resolved.supabase.from("facility").update(fallback)
      .eq("tenant_id", resolved.tenantId).eq("id", facilityId).select("id, name, phone, archived_at").maybeSingle();
    data = retry.data;
    error = retry.error;
  }
  if (error) return NextResponse.json({ error: "Could not update the location." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Location not found" }, { status: 404 });
  if (body.action === "edit") {
    try {
      await saveFacilityLocationSettings(resolved.supabase, resolved.tenantId, facilityId, {
        timezone: body.timezone != null ? normalizeLocationTimezone(body.timezone) : undefined,
        clockInRadiusMeters: body.clockInRadiusMeters != null ? normalizeClockInRadius(body.clockInRadiusMeters) : undefined,
        departments: body.departments != null ? parseLocationDepartments(body.departments) : undefined,
        status: body.status != null ? normalizeLocationStatus(body.status) : undefined,
      });
    } catch (settingsError) {
      console.error("[admin/facilities PATCH location settings]", settingsError);
      return NextResponse.json({ error: "Could not save the location details." }, { status: 500 });
    }
  }
  await invalidateDashboardCaches(resolved.tenantId);
  return NextResponse.json({ facility: data });
}
