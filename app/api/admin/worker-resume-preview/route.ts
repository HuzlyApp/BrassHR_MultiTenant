import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireApiSession } from "@/lib/auth/api-session";
import { canAccessWorkerRecord } from "@/lib/auth/worker-record-access";
import { parseRequiredUuid } from "@/lib/validation/uuid";
import { getSupabaseUrl } from "@/lib/supabase-env";
import { WORKER_RESUMES_BUCKET } from "@/lib/supabase-storage-buckets"
import { buildWorkerResumeFileName, contentDispositionInline } from "@/lib/resume/worker-resume-file-name";
import { normalizeResumeStorageObjectPath } from "@/lib/onboarding/normalize-resume-storage-path";
import {
  getLatestWorkerResumeStoragePath,
  syncWorkerPrimaryResumePath,
} from "@/lib/onboarding/sync-worker-primary-resume-path";
import { buildDocxResumePreviewHtml, DOCX_PREVIEW_HTML_HEADERS, wordResumePreviewFallbackHtml } from "@/lib/resume/docx-to-preview-html";
import { resolveResumeFileType } from "@/lib/resume/validate-resume-upload";
import { writeActivityLog } from "@/lib/audit/activity-log";

export const runtime = "nodejs";

function fileNameFromPath(path: string) {
  const seg = path.split("/").pop();
  return (seg && seg.trim()) || "resume.pdf";
}

export async function GET(req: NextRequest) {
  try {
    const workerIdRaw = req.nextUrl.searchParams.get("workerId")?.trim() || "";
    const idCheck = parseRequiredUuid(workerIdRaw, "workerId");
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 });
    }
    const workerId = idCheck.value;
    const applicationIdRaw = req.nextUrl.searchParams.get("applicationId")?.trim() || "";
    const applicationIdCheck = applicationIdRaw
      ? parseRequiredUuid(applicationIdRaw, "applicationId")
      : null;
    const applicationId =
      applicationIdCheck && applicationIdCheck.ok ? applicationIdCheck.value : null;
    const resumeIdRaw = req.nextUrl.searchParams.get("resumeId")?.trim() || "";
    const resumeIdCheck = resumeIdRaw
      ? parseRequiredUuid(resumeIdRaw, "resumeId")
      : null;
    if (resumeIdRaw && resumeIdCheck && !resumeIdCheck.ok) {
      return NextResponse.json({ error: resumeIdCheck.error }, { status: 400 });
    }

    const auth = await requireApiSession();
    if (auth instanceof NextResponse) return auth;

    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase service role not configured" }, { status: 503 });
    }
    const supabase = createClient(url, key);

    const { data: worker, error: workerErr } = await supabase
      .from("worker")
      .select("id, user_id, tenant_id, first_name, last_name")
      .eq("id", workerId)
      .maybeSingle();
    if (workerErr) throw workerErr;
    if (!worker?.id) {
      return NextResponse.json({ error: "Worker not found" }, { status: 404 });
    }
    if (!(await canAccessWorkerRecord(auth, { id: String(worker.id), user_id: worker.user_id }))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const userIdForLegacy =
      worker.user_id != null && String(worker.user_id).trim() !== "" ? String(worker.user_id) : null;
    const { data: reqRows, error: reqErr } = await supabase
      .from("worker_requirements")
      .select("resume_path")
      .or(userIdForLegacy ? `worker_id.eq.${workerId},worker_id.eq.${userIdForLegacy}` : `worker_id.eq.${workerId}`)
      .limit(1);
    if (reqErr) throw reqErr;

    const reqRow = Array.isArray(reqRows) ? reqRows[0] : null;
    const resumePathRaw = (reqRow as { resume_path?: string } | null | undefined)?.resume_path;
    let resumePath = "";
    let storedName = "";

    if (resumeIdCheck?.ok) {
      let resumeQuery = supabase
        .from("worker_resumes")
        .select("storage_path, file_url, original_file_name, file_name, job_application_id")
        .eq("id", resumeIdCheck.value)
        .is("deleted_at", null);
      resumeQuery = userIdForLegacy
        ? resumeQuery.or(`worker_id.eq.${workerId},worker_id.eq.${userIdForLegacy}`)
        : resumeQuery.eq("worker_id", workerId);
      const { data: resumeRow, error: resumeErr } = await resumeQuery.maybeSingle();
      if (resumeErr) throw resumeErr;
      if (!resumeRow) {
        return NextResponse.json({ error: "Resume not found" }, { status: 404 });
      }
      // Same ownership rule as admin job-application resume actions: a resume bound to
      // another application must not open from this application's preview/history flow.
      if (applicationId) {
        const boundApplicationId =
          typeof resumeRow.job_application_id === "string"
            ? resumeRow.job_application_id.trim()
            : "";
        if (boundApplicationId && boundApplicationId !== applicationId) {
          return NextResponse.json({ error: "Resume not found" }, { status: 404 });
        }
      }
      const scopedPath =
        (typeof resumeRow.storage_path === "string" && resumeRow.storage_path.trim()) ||
        (typeof resumeRow.file_url === "string" && resumeRow.file_url.trim()) ||
        "";
      const scopedNormalized = scopedPath
        ? normalizeResumeStorageObjectPath(scopedPath)
        : null;
      resumePath = scopedNormalized?.trim() || "";
      storedName =
        (typeof resumeRow.original_file_name === "string" && resumeRow.original_file_name.trim()) ||
        (typeof resumeRow.file_name === "string" && resumeRow.file_name.trim()) ||
        fileNameFromPath(resumePath);
      if (!resumePath) {
        return NextResponse.json({ error: "Resume not found" }, { status: 404 });
      }
    }

    if (!resumePath && applicationId) {
      const scopedPath = await getLatestWorkerResumeStoragePath(supabase, workerId, {
        jobApplicationId: applicationId,
      });
      const scopedNormalized = scopedPath
        ? normalizeResumeStorageObjectPath(scopedPath)
        : null;
      resumePath = scopedNormalized?.trim() || "";
    }

    if (!resumePath) {
      const normalized = resumePathRaw ? normalizeResumeStorageObjectPath(resumePathRaw) : null;
      resumePath = normalized?.trim() || "";
    }

    if (!resumePath) {
      const fallbackPath = await getLatestWorkerResumeStoragePath(supabase, workerId);
      const fallbackNormalized = fallbackPath
        ? normalizeResumeStorageObjectPath(fallbackPath)
        : null;
      resumePath = fallbackNormalized?.trim() || "";
      if (resumePath) {
        // Heal primary path for existing worker uploads that synced before insert.
        void syncWorkerPrimaryResumePath(supabase, workerId, userIdForLegacy).catch((err) => {
          console.warn("[admin/worker-resume-preview] sync primary resume path", err);
        });
      }
    }

    if (!resumePath) {
      return NextResponse.json({ error: "Resume not found" }, { status: 404 });
    }

    const { data: blob, error: fileErr } = await supabase.storage
      .from(WORKER_RESUMES_BUCKET)
      .download(resumePath);
    if (fileErr || !blob) {
      return NextResponse.json({ error: "Unable to load resume file" }, { status: 404 });
    }

    const originalName = storedName || fileNameFromPath(resumePath);
    const fileName = buildWorkerResumeFileName({
      firstName: worker.first_name as string | null | undefined,
      lastName: worker.last_name as string | null | undefined,
      originalFileName: originalName,
    });
    const arrayBuffer = await blob.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const fileType = resolveResumeFileType({ name: originalName, type: blob.type });
    const workerTenantId =
      (worker as { tenant_id?: unknown }).tenant_id != null &&
      String((worker as { tenant_id?: unknown }).tenant_id).trim() !== ""
        ? String((worker as { tenant_id?: unknown }).tenant_id).trim()
        : null;
    const recordResumeView = () =>
      writeActivityLog({
        tenantId: workerTenantId,
        actorUserId: auth.devBypass ? null : auth.userId,
        action: "worker.document.view",
        entityType: "worker",
        entityId: workerId,
        metadata: {
          worker_id: workerId,
          application_id: applicationId || null,
          resume_id: resumeIdCheck?.ok ? resumeIdCheck.value : null,
          file_name: fileName,
          document_type: "resume",
        },
        request: req,
      });

    if (fileType === "docx") {
      try {
        const html = await buildDocxResumePreviewHtml(buffer);
        await recordResumeView();
        return new NextResponse(html, { status: 200, headers: DOCX_PREVIEW_HTML_HEADERS });
      } catch (err) {
        console.error("[admin/worker-resume-preview] docx preview", err);
        return new NextResponse(
          wordResumePreviewFallbackHtml(
            "This Word resume could not be previewed. Use Download Resume to open the original file."
          ),
          { status: 200, headers: DOCX_PREVIEW_HTML_HEADERS }
        );
      }
    }

    if (fileType === "doc") {
      return new NextResponse(
        wordResumePreviewFallbackHtml(
          "Legacy .doc files cannot be previewed in the browser. Use Download Resume to open the file."
        ),
        { status: 200, headers: DOCX_PREVIEW_HTML_HEADERS }
      );
    }

    const looksLikePdf =
      fileType === "pdf" ||
      (buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "%PDF");
    const contentType = looksLikePdf ? "application/pdf" : blob.type || "application/octet-stream";

    await recordResumeView();

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": contentDispositionInline(fileName),
        "Cache-Control": "private, max-age=120",
        "X-Frame-Options": "SAMEORIGIN",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("[admin/worker-resume-preview]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
