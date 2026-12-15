import { parseRequiredUuid } from "@/lib/validation/uuid";
import { NextRequest, NextResponse } from "next/server";
import { requireStaffApiSession } from "@/lib/auth/api-session";
import { requireWorkflowAdmin } from "@/lib/auth/workflow-admin";
import { industryLabelForKey } from "@/lib/ai-catalog/industry-catalog";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { resolveWorkerTenantProfessionId } from "@/lib/onboarding/profession-attachment-requirements";
import {
  deleteWorkerDocumentFile,
  linkWorkerProfession,
  listProfessionDocuments,
  savedWorkerProfessionId,
  normalizeProfessionDocumentDrafts,
  renameWorkerDocumentFile,
  saveProfessionDocuments,
} from "@/lib/professions/profession-documents";
import {
  listAvailableCatalogProfessions,
  listTenantProfessions,
  normalizeResponsiblePartyRow,
} from "@/lib/professions/service";
import { isExternalAccessExpired } from "@/lib/auth/external-users";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import type { SupabaseClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

/** Candidate document adds follow Hiring or People edit, not Company settings. */
export async function staffCanEditCandidateDocuments(
  supabase: SupabaseClient,
  tenantId: string,
  role: string,
  godAdmin: boolean
): Promise<boolean> {
  if (godAdmin || role.trim().toLowerCase() === "admin") return true;
  const roleKey = role.trim().toLowerCase();
  if (!roleKey) return false;
  const { data, error } = await supabase
    .from("tenant_role_permissions")
    .select("resource_key, can_edit")
    .eq("tenant_id", tenantId)
    .eq("role_key", roleKey)
    .in("resource_key", ["hiring", "people"]);
  if (error) return false;
  return (data ?? []).some(
    (row) =>
      (row as { can_edit?: boolean }).can_edit === true
  );
}

function duplicateMessage(error: unknown): string | null {
  const message = error instanceof Error ? error.message : "";
  if (/tenant_profession_documents_name_uidx|duplicate key/i.test(message)) {
    return "This profession already has a document with that name.";
  }
  return null;
}

export async function GET(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const tenantId = await resolveEffectiveAdminTenantId(supabase, {
    userId: auth.userId,
    authUser: auth.authUser,
    godAdmin: auth.godAdmin,
  });
  if (!tenantId) {
    return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
  }

  try {
    const workerId = req.nextUrl.searchParams.get("workerId")?.trim() || "";
    if (workerId && !parseRequiredUuid(workerId, "workerId").ok) return NextResponse.json({ error: "Invalid workerId" }, { status: 400 });
    const [catalog, documents, workerProfessionId, savedProfessionId, availableProfessions] =
      await Promise.all([
      listTenantProfessions(supabase, tenantId),
      listProfessionDocuments(supabase, tenantId, workerId || undefined),
      workerId ? resolveWorkerTenantProfessionId(supabase, tenantId, workerId) : Promise.resolve(null),
      workerId ? savedWorkerProfessionId(supabase, tenantId, workerId) : Promise.resolve(null),
      listAvailableCatalogProfessions(supabase, tenantId, industryLabelForKey),
    ]);
    const isAdmin = auth.role === "admin" || auth.godAdmin;
    const canEditCandidateDocuments = await staffCanEditCandidateDocuments(
      supabase,
      tenantId,
      auth.role,
      auth.godAdmin
    );

    const responsiblePartyOptions: {
      internalUsers: Array<{ id: string; name: string; email: string }>;
      externalUsers: Array<{ id: string; name: string; email: string; firmName: string | null }>;
      workers: Array<{ id: string; name: string; email: string | null }>;
    } = { internalUsers: [], externalUsers: [], workers: [] };

    try {
      let roleQuery = await supabase
        .from("user_roles")
        .select("user_id, role, is_active, user_category, external_firm_name, access_expires_at")
        .eq("tenant_id", tenantId);
      if (roleQuery.error && (roleQuery.error.code === "42703" || /user_category/i.test(roleQuery.error.message ?? ""))) {
        roleQuery = (await supabase
          .from("user_roles")
          .select("user_id, role, is_active")
          .eq("tenant_id", tenantId)) as typeof roleQuery;
      }
      const roleRows = (roleQuery.data ?? []) as Array<{
        user_id: string;
        role?: string;
        is_active?: boolean | null;
        user_category?: string | null;
        external_firm_name?: string | null;
        access_expires_at?: string | null;
      }>;
      const activeRoleRows = roleRows.filter(
        (r) =>
          r.is_active !== false &&
          !(r.user_category === "external" && isExternalAccessExpired(r.access_expires_at))
      );
      const staffIds = [...new Set(activeRoleRows.map((r) => r.user_id).filter(Boolean))];
      const [usersRes, workersRes] = await Promise.all([
        staffIds.length > 0
          ? supabase.from("users").select("id, first_name, last_name, email, is_active").in("id", staffIds)
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from("workers")
          .select("id, first_name, last_name, email")
          .eq("tenant_id", tenantId)
          .is("archived_at", null)
          .order("first_name", { ascending: true })
          .limit(200),
      ]);
      const usersById = new Map(
        ((usersRes?.data ?? []) as Array<{
          id: string;
          first_name?: string | null;
          last_name?: string | null;
          email?: string | null;
          is_active?: boolean | null;
        }>)
          .filter((u) => u.is_active !== false)
          .map((u) => [u.id, u])
      );
      for (const roleRow of activeRoleRows) {
        const u = usersById.get(roleRow.user_id);
        if (!u) continue;
        const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "User";
        if (roleRow.user_category === "external") {
          responsiblePartyOptions.externalUsers.push({
            id: u.id,
            name,
            email: u.email ?? "",
            firmName: roleRow.external_firm_name ?? null,
          });
        } else {
          responsiblePartyOptions.internalUsers.push({
            id: u.id,
            name,
            email: u.email ?? "",
          });
        }
      }
      responsiblePartyOptions.workers = ((workersRes?.data ?? []) as Array<{
        id: string;
        first_name?: string | null;
        last_name?: string | null;
        email?: string | null;
      }>).map((w) => ({
        id: w.id,
        name: [w.first_name, w.last_name].filter(Boolean).join(" ").trim() || w.email || "Worker",
        email: w.email ?? null,
      }));
    } catch {
      /* Optional picker options in minimal test mocks */
    }

    return NextResponse.json({
      canManage: isAdmin,
      /** Hiring or People edit can add candidate documents. Catalog management stays canManage. */
      canEditCandidateDocuments,
      /** Staff can add/upload on candidate Licenses tab; field delete is ownership-scoped. */
      canEditCandidateCredentials: true,
      currentUserId: auth.userId,
      industryKey: catalog.industryKey,
      industryLabel: industryLabelForKey(catalog.industryKey),
      industries: catalog.industries,
      workerProfessionId,
      savedProfessionId,
      availableProfessions,
      responsiblePartyOptions,
      professions: catalog.professions.map((profession) => ({
        id: profession.id,
        name: profession.name,
        catalogKey: profession.catalog_key ? String(profession.catalog_key) : null,
        industryKey: profession.industry_key ? String(profession.industry_key) : catalog.industryKey,
        isActive: profession.is_active !== false,
        createdAt: (profession as { created_at?: string | null }).created_at ?? null,
        updatedAt: (profession as { updated_at?: string | null }).updated_at ?? null,
        responsibleParty: normalizeResponsiblePartyRow(profession as Record<string, unknown>),
        documents: documents.get(profession.id) ?? [],
      })),
    }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load profession documents";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;

  const isAdmin = auth.role === "admin" || auth.godAdmin;
  // Settings catalog edits stay admin-only. Candidate-tab adds (with workerId) are allowed for staff.
  const body = (await req.json().catch(() => null)) as {
    professionId?: string;
    documents?: unknown;
    workerId?: string;
  } | null;
  const workerId = body?.workerId?.trim() || "";
  if (workerId && !parseRequiredUuid(workerId, "workerId").ok) return NextResponse.json({ error: "Invalid workerId" }, { status: 400 });
  if (!isAdmin && !workerId) {
    const forbidden = requireWorkflowAdmin(auth);
    if (forbidden) return forbidden;
  }

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const tenantId = await resolveEffectiveAdminTenantId(supabase, {
    userId: auth.userId,
    authUser: auth.authUser,
    godAdmin: auth.godAdmin,
  });
  if (!tenantId) {
    return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
  }

  const professionId = body?.professionId?.trim() ?? "";
  if (!professionId) {
    return NextResponse.json({ error: "Choose a profession." }, { status: 400 });
  }

  const normalized = normalizeProfessionDocumentDrafts(body?.documents);
  if ("error" in normalized) {
    return NextResponse.json({ error: normalized.error }, { status: 400 });
  }

  try {
    const documents = await saveProfessionDocuments(
      supabase,
      tenantId,
      professionId,
      normalized.documents,
      { actorUserId: auth.userId, actorIsAdmin: isAdmin, workerId: workerId || undefined }
    );
    if (workerId) await linkWorkerProfession(supabase, tenantId, workerId, professionId);
    return NextResponse.json({ professionId, documents });
  } catch (err) {
    const duplicate = duplicateMessage(err);
    const message = duplicate ?? (err instanceof Error ? err.message : "Could not save documents");
    return NextResponse.json({ error: message }, { status: duplicate ? 409 : 400 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  const forbidden = requireWorkflowAdmin(auth);
  if (forbidden) return forbidden;

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const tenantId = await resolveEffectiveAdminTenantId(supabase, {
    userId: auth.userId,
    authUser: auth.authUser,
    godAdmin: auth.godAdmin,
  });
  if (!tenantId) {
    return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as {
    workerId?: string;
    fileName?: string;
    professionDocumentId?: string;
    professionUploadId?: string;
    submittedDocumentId?: string;
  } | null;

  try {
    await renameWorkerDocumentFile(supabase, tenantId, body?.workerId?.trim() || "", {
      professionDocumentId: body?.professionDocumentId,
      professionUploadId: body?.professionUploadId,
      submittedDocumentId: body?.submittedDocumentId,
      fileName: body?.fileName ?? "",
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not rename file";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireStaffApiSession();
  if (auth instanceof NextResponse) return auth;
  // Any staff can remove an uploaded file; field/catalog deletes go through PUT ownership checks.

  const supabase = createServiceRoleClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }

  const tenantId = await resolveEffectiveAdminTenantId(supabase, {
    userId: auth.userId,
    authUser: auth.authUser,
    godAdmin: auth.godAdmin,
  });
  if (!tenantId) {
    return NextResponse.json({ error: "No tenant selected" }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as {
    workerId?: string;
    professionUploadId?: string;
    submittedDocumentId?: string;
  } | null;

  try {
    await deleteWorkerDocumentFile(supabase, tenantId, body?.workerId?.trim() || "", {
      professionUploadId: body?.professionUploadId,
      submittedDocumentId: body?.submittedDocumentId,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not delete file";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
