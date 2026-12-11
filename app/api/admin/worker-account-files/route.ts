import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { privateFileHeaders } from "@/lib/applicant-portal/private-file-headers";
import { requireApiSession } from "@/lib/auth/api-session";
import { isStaffRole } from "@/lib/auth/app-role";
import { writeActivityLog } from "@/lib/audit/activity-log";
import { canAccessWorkerRecord, canAccessWorkerSensitiveData } from "@/lib/auth/worker-record-access";
import { getSupabaseUrl } from "@/lib/supabase-env";
import { resolveStorageFile } from "@/lib/supabase/resolve-storage-accessible-url";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { isApplicationDocumentAccessLocked } from "@/lib/onboarding/application-document-access";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const workerIdRaw = req.nextUrl.searchParams.get("workerId")?.trim() || "";
    const source = req.nextUrl.searchParams.get("source")?.trim() ?? "";
    const id = req.nextUrl.searchParams.get("id")?.trim() ?? "";
    const action = req.nextUrl.searchParams.get("action") ?? "download";
    if (action !== "view" && action !== "download") {
      return NextResponse.json({ error: "Invalid document action." }, { status: 400 });
    }

    if (!workerIdRaw) {
      return NextResponse.json({ error: "Missing workerId" }, { status: 400 });
    }
    if (!id) {
      return NextResponse.json({ error: "Missing document id." }, { status: 400 });
    }

    const idCheck = parseRequiredUuid(workerIdRaw, "workerId");
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }
    const workerId = idCheck.value;

    const auth = await requireApiSession();
    if (auth instanceof NextResponse) return auth;
    const assessmentOnly = isStaffRole(auth.role) && !canAccessWorkerSensitiveData(auth)
      && req.nextUrl.pathname === "/api/admin/candidates/account-files" && source === "portal";
    if (isStaffRole(auth.role) && !canAccessWorkerSensitiveData(auth) && !assessmentOnly) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase service role not configured" }, { status: 503 });
    }

    const supabase = createClient(url, key);

    let workerQuery = supabase.from("worker").select("id, user_id, tenant_id").eq("id", workerId);
    if (isStaffRole(auth.role)) {
      if (!auth.authUser) return NextResponse.json({error:"Forbidden"},{status:403});
      const scope = await resolveEffectiveAdminTenantId(supabase, { userId:auth.userId, authUser:auth.authUser, godAdmin:auth.godAdmin });
      if (!scope) return NextResponse.json({error:"Forbidden"},{status:403});
      workerQuery = workerQuery.eq("tenant_id",scope);
    } else workerQuery = workerQuery.eq("user_id",auth.userId);
    const { data: worker, error: workerErr } = await workerQuery.maybeSingle();

    if (workerErr) throw workerErr;
    if (!worker?.id) {
      return NextResponse.json({ error: "Worker not found" }, { status: 404 });
    }

    if (
      !(await canAccessWorkerRecord(auth, {
        id: String(worker.id),
        user_id: (worker as { user_id?: unknown }).user_id,
      }))
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const tenantId = String(worker.tenant_id ?? "");
    if (!tenantId) return NextResponse.json({ error: "Document unavailable" }, { status: 404 });

    const applicationIdFromQuery = req.nextUrl.searchParams.get("applicationId")?.trim() || null;
    const latestApplication = applicationIdFromQuery
      ? { id: applicationIdFromQuery }
      : (
          await supabase
            .from("job_applications")
            .select("id")
            .eq("worker_id", workerId)
            .eq("tenant_id", tenantId)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        ).data;
    if (
      await isApplicationDocumentAccessLocked(supabase, {
        tenantId,
        workerId,
        applicationId: latestApplication?.id ? String(latestApplication.id) : null,
      })
    ) {
      return NextResponse.json(
        { error: "Documents are not available for archived or closed applications." },
        { status: 403 }
      );
    }

    let fileName: string | null = null;
    let documentTitle: string | null = null;
    const recordFileAccess = async () => {
      await writeActivityLog({
        actorUserId: auth.userId, tenantId,
        action: action === "view" ? "worker.document.view" : "worker.document.download_link",
        entityType: "worker", entityId: workerId,
        metadata: { source, document_id: id, document_title: documentTitle, file_name: fileName, expires_in: 120 }, request: req,
      });
    };
    let storagePath: string | null = null;

    if (source === "profession") {
      const { data, error } = await supabase.from("worker_profession_document_uploads")
        .select("file_url, original_file_name")
        .eq("id", id).eq("worker_id", workerId).eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      storagePath = data?.file_url?.trim() || null;
      fileName = data?.original_file_name?.trim() || null;
    } else if (source === "legacy") {
      const columns = ["nursing_license_url", "tb_test_url", "cpr_certification_url", "ssn_url", "ssn_back_url", "drivers_license_url", "drivers_license_back_url", "document_url", "agreement_w2_url", "agreement_i9_url"];
      if (!columns.includes(id)) return NextResponse.json({ error: "Invalid document field." }, { status: 400 });
      const { data, error } = await supabase.from("worker_documents").select(columns.join(","))
        .eq("worker_id", workerId).eq("tenant_id", tenantId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      const value = (data as Record<string, unknown> | null)?.[id];
      storagePath = typeof value === "string" ? value.trim() || null : null;
    } else if (source === "resume") {
      let query = supabase.from("worker_resumes").select("storage_path, file_url, original_file_name")
        .eq("worker_id", workerId).eq("tenant_id", tenantId).is("deleted_at", null)
        .order("uploaded_at", { ascending: false }).limit(1);
      if (applicationIdFromQuery) query = query.eq("job_application_id", applicationIdFromQuery);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      storagePath = data?.storage_path?.trim() || data?.file_url?.trim() || null;
      fileName = data?.original_file_name?.trim() || null;
      if (!storagePath) {
        const { data: requirements, error: requirementsError } = await supabase.from("worker_requirements")
          .select("resume_path").eq("worker_id", workerId).eq("tenant_id", tenantId)
          .order("updated_at", { ascending: false }).limit(1).maybeSingle();
        if (requirementsError) throw requirementsError;
        storagePath = requirements?.resume_path?.trim() || null;
      }
    } else if (source === "credential") {
      const { data, error } = await supabase
        .from("worker_credentials")
        .select("storage_path, document_url, license_name, original_file_name")
        .eq("id", id)
        .eq("worker_id", workerId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      storagePath =
        (data?.storage_path as string | null)?.trim() ||
        (data?.document_url as string | null)?.trim() ||
        null;
      documentTitle = data?.license_name?.trim() || null;
      fileName = data?.original_file_name?.trim() || null;
    } else if (source === "license") {
      const { data, error } = await supabase
        .from("worker_license_records")
        .select("storage_path, file_url, license_type")
        .eq("id", id)
        .eq("worker_id", workerId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      storagePath =
        (data?.storage_path as string | null)?.trim() ||
        (data?.file_url as string | null)?.trim() ||
        null;
      documentTitle = data?.license_type?.trim() || null;
    } else if (source === "portal") {
      let query = supabase.from("worker_portal_documents")
        .select("storage_path, file_url, title, original_file_name")
        .eq("id", id).eq("worker_id", workerId).eq("tenant_id", tenantId);
      if (assessmentOnly) query = query.eq("document_type", "skill_assessment");
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      storagePath =
        (data?.storage_path as string | null)?.trim() ||
        (data?.file_url as string | null)?.trim() ||
        null;
      documentTitle = data?.title?.trim() || null;
      fileName = data?.original_file_name?.trim() || null;
    } else if (source === "required") {
      const { data, error } = await supabase
        .from("worker_submitted_documents")
        .select("file_url, original_file_name")
        .eq("id", id)
        .eq("worker_id", workerId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      storagePath = (data?.file_url as string | null)?.trim() || null;
      fileName = data?.original_file_name?.trim() || null;
    } else {
      return NextResponse.json({ error: "Invalid document source." }, { status: 400 });
    }

    if (!storagePath) {
      return NextResponse.json({ error: "Document file not found." }, { status: 404 });
    }

    if (!fileName) {
      try { fileName = decodeURIComponent(new URL(storagePath, "https://stored.invalid").pathname.split("/").pop() || ""); } catch { fileName = null; }
    }
    if (req.nextUrl.searchParams.get("redirect") !== "true") {
      const fileUrl = new URL(req.url);
      fileUrl.searchParams.set("redirect", "true");
      return NextResponse.json({ url: fileUrl.pathname + fileUrl.search }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const resolved = await resolveStorageFile(supabase, storagePath, { downloadFileName: fileName });
    if (!resolved) {
      return NextResponse.json({ error: "Document file unavailable. Ask staff to re-upload the file if needed." }, { status: 404 });
    }
    if (resolved.kind === "external") {
      // External legacy links remain external; managed private files never expose bearer links.
      const target = new URL(resolved.url, req.url);
      if (!["http:", "https:"].includes(target.protocol)) return NextResponse.json({ error: "Unsupported document link." }, { status: 400 });
      await recordFileAccess();
      return NextResponse.redirect(target, { status: 307, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
    }
    await recordFileAccess();
    return new NextResponse(resolved.blob, { headers: privateFileHeaders(fileName || resolved.fileName, resolved.contentType, action === "download") });
  } catch (err) {
    console.error("[admin/worker-account-files:get]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load file" },
      { status: 500 }
    );
  }
}
