import type { SupabaseClient } from "@supabase/supabase-js";
import { FacilityValidationError } from "@/lib/facilities/errors";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { NextRequest, NextResponse } from "next/server";
import {
  loadFacilitiesForTenant,
  loadFacilityReferencesForTenant,
} from "@/lib/facilities/facility-management-service";
import { createFacility, ensureSmbCompanyClient, validateFacilityFormInput } from "@/lib/facilities/facility-service";
import { isSmbTenant } from "@/lib/tenant/smb-gating";
import { verifyFacilityPostalCityMatch } from "@/lib/facilities/postal-verification";
import type { CreateFacilityResult, FacilityFormInput } from "@/lib/facilities/types";
import { normalizeClockInRadius, normalizeLocationStatus, normalizeLocationTimezone, parseLocationDepartments } from "@/lib/facilities/location-fields";
import { resolveWorkerContext } from "@/lib/facilities/worker-access";
import { resolveStaffFacilityTenantContext } from "@/lib/facilities/staff-tenant-access";
import { ServiceAreaDeniedError } from "@/lib/service-area/errors";
import { serviceAreaDeniedResponse } from "@/lib/service-area/http";

export const runtime = "nodejs";

function parseFacilityInput(body: Record<string, unknown>): FacilityFormInput {
  return {
    clientId: String(body.clientId ?? ""),
    name: String(body.name ?? ""),
    streetAddress: String(body.streetAddress ?? ""),
    city: String(body.city ?? ""),
    state: String(body.state ?? ""),
    zipCode: String(body.zipCode ?? ""),
    mailingAddress: body.mailingAddress != null ? String(body.mailingAddress) : undefined,
    facilityType: body.facilityType != null ? String(body.facilityType) : undefined,
    phone: body.phone != null ? String(body.phone) : undefined,
    email: body.email != null ? String(body.email) : undefined,
    contactPerson: body.contactPerson != null ? String(body.contactPerson) : undefined,
    notes: body.notes != null ? String(body.notes) : undefined,
    timezone: normalizeLocationTimezone(body.timezone),
    clockInRadiusMeters: normalizeClockInRadius(body.clockInRadiusMeters ?? 150),
    departments: parseLocationDepartments(body.departments),
    status: normalizeLocationStatus(body.status),
  };
}

async function resolveTenantContext(tenantIdFromBody?: string) {
  return resolveStaffFacilityTenantContext(tenantIdFromBody);
}

export async function GET(req: NextRequest) {
  try {
    const resolved = await resolveStaffFacilityTenantContext();
    if ("error" in resolved && resolved.error) return resolved.error;

    const clientId = req.nextUrl.searchParams.get("client")?.trim();
    if (clientId && !parseRequiredUuid(clientId, "client").ok) return NextResponse.json({ error: "Invalid client" }, { status: 400 });
    const archived = req.nextUrl.searchParams.get("archived") === "1";
    const fields = req.nextUrl.searchParams.get("fields")?.trim();
    const data =
      fields === "reference"
        ? await loadFacilityReferencesForTenant(resolved.supabase, resolved.tenantId, clientId, archived)
        : await loadFacilitiesForTenant(resolved.supabase, resolved.tenantId, clientId, archived);
    return NextResponse.json(data);
  } catch (err) {
    console.error("[admin/facilities GET]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function prepareFacilityInput(
  supabase: SupabaseClient,
  tenantId: string,
  input: FacilityFormInput
): Promise<string | null> {
  const smb = await isSmbTenant(supabase, tenantId).catch(() => false);
  if (smb && !parseRequiredUuid(input.clientId ?? "", "client organization").ok) {
    input.clientId = await ensureSmbCompanyClient(supabase, tenantId);
  }
  return validateFacilityFormInput(input);
}

function duplicateFacilityResponse(facility: CreateFacilityResult["facility"] | FacilityFormInput | object) {
  return NextResponse.json(
    {
      duplicate: true,
      facility,
      message: "A facility with this name and address already exists.",
    },
    { status: 409 }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown> & {
      workerId?: string;
      assignToWorker?: boolean;
    };

    const input = parseFacilityInput(body);
    const workerIdRaw = body.workerId?.trim() || "";
    const shouldAssign = body.assignToWorker !== false;

    if (workerIdRaw) {
      const resolved = await resolveWorkerContext(workerIdRaw);
      if ("error" in resolved && resolved.error) return resolved.error;

      const validationError = await prepareFacilityInput(resolved.supabase, resolved.tenantId, input);
      if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
      const postalMismatch = await verifyFacilityPostalCityMatch(input);
      if (postalMismatch && !postalMismatch.unverified) {
        return NextResponse.json({ error: postalMismatch.error, field: postalMismatch.field }, { status: 400 });
      }

      const result = await createFacility(resolved.supabase, resolved.tenantId, input, {
        assignToWorkerAuthId: shouldAssign ? resolved.workerAuthId : undefined,
        staffUserId: resolved.staffUserId,
      });
      if ("duplicate" in result && result.duplicate) return duplicateFacilityResponse(result.facility);

      const created = result as CreateFacilityResult;
      return NextResponse.json({
        facility: created.facility,
        assigned: created.assigned,
        assignmentId: created.assignmentId ?? null,
        addressWarning: postalMismatch?.unverified ? postalMismatch.error : undefined,
      });
    }

    const resolved = await resolveTenantContext(
      typeof body.tenantId === "string" ? body.tenantId : undefined
    );
    if ("error" in resolved && resolved.error) return resolved.error;

    const validationError = await prepareFacilityInput(resolved.supabase, resolved.tenantId, input);
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
    const postalMismatch = await verifyFacilityPostalCityMatch(input);
    if (postalMismatch && !postalMismatch.unverified) {
      return NextResponse.json({ error: postalMismatch.error, field: postalMismatch.field }, { status: 400 });
    }

    const result = await createFacility(resolved.supabase, resolved.tenantId, input, {
      staffUserId: resolved.staffUserId,
    });
    if ("duplicate" in result && result.duplicate) return duplicateFacilityResponse(result.facility);

    const created = result as CreateFacilityResult;
    return NextResponse.json({
      facility: created.facility,
      assigned: false,
      assignmentId: null,
      addressWarning: postalMismatch?.unverified ? postalMismatch.error : undefined,
    });
  } catch (err) {
    console.error("[admin/facilities POST]", err);
    if (err instanceof FacilityValidationError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof ServiceAreaDeniedError) {
      return serviceAreaDeniedResponse(err);
    }
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
