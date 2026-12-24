import { invalidateDashboardCaches } from "@/lib/caching/invalidate-server";
import { NextRequest, NextResponse } from "next/server";
import { CLIENT_COMPANY_NAME_CONFLICT_MESSAGE, validateClientCompanyName } from "@/lib/clients/validation";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { resolveStaffTenantId } from "@/lib/jobs/tenant";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";

const CLIENT_STALE_REVISION_MESSAGE =
  "This client changed in another tab. Reload before saving to keep the latest changes.";

function parseExpectedUpdatedAt(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const expectedUpdatedAt = value.trim();
  return expectedUpdatedAt && Number.isFinite(Date.parse(expectedUpdatedAt)) ? expectedUpdatedAt : null;
}

async function clientContext(context: { params: Promise<{ clientId: string }> }) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  const tenantId = await resolveStaffTenantId(db, auth);
  if (!tenantId) return NextResponse.json({ error: "Select a company first." }, { status: 400 });
  const editionDenied = await requireStaffingEdition(db, tenantId);
  if (editionDenied) return editionDenied;
  const { clientId } = await context.params;
  if (!parseRequiredUuid(clientId, "clientId").ok) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  return { db, tenantId, clientId };
}

export async function GET(_req: NextRequest, context: { params: Promise<{ clientId: string }> }) {
  const scope = await clientContext(context);
  if (scope instanceof NextResponse) return scope;
  const { db, tenantId, clientId } = scope;
  const [client, facilities] = await Promise.all([
    db
      .from("clients")
      .select("id, company_name, address, city, state, zip_code, archived_at, updated_at, created_at")
      .eq("tenant_id", tenantId)
      .eq("id", clientId)
      .maybeSingle(),
    db
      .from("facility")
      .select("id, name, address, phone, about, archived_at")
      .eq("tenant_id", tenantId)
      .eq("client_id", clientId)
      .order("name"),
  ]);
  if (client.error || facilities.error) return NextResponse.json({ error: "Could not load the client." }, { status: 500 });
  if (!client.data) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  return NextResponse.json({ client: client.data, facilities: facilities.data ?? [] });
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ clientId: string }> }) {
  const scope = await clientContext(context);
  if (scope instanceof NextResponse) return scope;
  const body = await req.json().catch(() => null);
  const expectedUpdatedAt = parseExpectedUpdatedAt(body?.expectedUpdatedAt);
  if (!expectedUpdatedAt) {
    return NextResponse.json({ error: "Reload this client before saving changes." }, { status: 409 });
  }

  const patch: { company_name?: string; archived_at?: string | null; updated_at: string } = {
    updated_at: new Date().toISOString(),
  };
  if (body?.action === "archive" || body?.action === "restore") {
    patch.archived_at = body.action === "archive" ? patch.updated_at : null;
  } else if (body?.action === "edit") {
    const name = typeof body.companyName === "string" ? body.companyName.trim() : "";
    const nameError = validateClientCompanyName(name);
    if (nameError) return NextResponse.json({ error: nameError }, { status: 400 });
    const { data: duplicate, error: duplicateError } = await scope.db
      .from("clients")
      .select("id")
      .eq("tenant_id", scope.tenantId)
      .neq("id", scope.clientId)
      .ilike("company_name", name.replace(/[\\%_]/g, "\\$&"))
      .limit(1)
      .maybeSingle();
    if (duplicateError) return NextResponse.json({ error: "Could not check the company name. Try again." }, { status: 500 });
    if (duplicate) return NextResponse.json({ error: CLIENT_COMPANY_NAME_CONFLICT_MESSAGE }, { status: 409 });
    patch.company_name = name;
  } else {
    return NextResponse.json({ error: "Choose edit, archive or restore." }, { status: 400 });
  }

  const { data, error } = await scope.db
    .from("clients")
    .update(patch)
    .eq("tenant_id", scope.tenantId)
    .eq("id", scope.clientId)
    .eq("updated_at", expectedUpdatedAt)
    .select("id, company_name, archived_at, updated_at")
    .maybeSingle();

  if (error?.code === "23505" && error.message === CLIENT_COMPANY_NAME_CONFLICT_MESSAGE) {
    return NextResponse.json({ error: CLIENT_COMPANY_NAME_CONFLICT_MESSAGE }, { status: 409 });
  }
  if (error) return NextResponse.json({ error: "Could not update client." }, { status: 500 });
  if (!data) return NextResponse.json({ error: CLIENT_STALE_REVISION_MESSAGE }, { status: 409 });
  await invalidateDashboardCaches(scope.tenantId);
  return NextResponse.json({ client: data });
}
