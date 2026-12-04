import { sanitizeDocumentImage } from "@/lib/security/sanitize-document-image";
import { authorizeOnboardingRequest } from "@/lib/onboarding/request-access";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseUrl } from "@/lib/supabase-env";
import {
  readOnboardingTenantSlugFromRequest,
  resolveOnboardingWorker,
} from "@/lib/onboarding/resolve-onboarding-worker";
import {
  coerceAcceptedFileTypes,
  isAcceptedDocumentFileType,
  maxRequiredFileUploadLabel,
  resolveMaxRequiredFileUploadBytes,
} from "@/lib/document-upload-helpers";
import { isDraftPreviewApplicantId } from "@/lib/onboarding/is-draft-preview";
import { WORKER_REQUIRED_FILES_BUCKET } from "@/lib/supabase-storage-buckets";
import { enforceRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { hireGateFromApplications } from "@/lib/onboarding/lock-post-hire";
import {
  applicantMayActOnStep,
  isPreHireWorkflowStep,
  readStepLifecyclePhase,
} from "@/lib/onboarding/workflow-phase";
import type { TenantOnboardingStep } from "@/lib/onboarding/types";

export const runtime = "nodejs";

const DEFAULT_DOCUMENT_FILE_TYPES = [
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "doc",
  "docx",
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

function sanitizeFileName(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, "_").slice(0, 200);
}

function resolveAcceptedTypes(configured: unknown): string[] {
  const listed = coerceAcceptedFileTypes(configured);
  // Keep tenant config, but always allow the standard document set (incl. Word).
  return [...new Set([...listed, ...DEFAULT_DOCUMENT_FILE_TYPES])];
}

async function saveWorkflowCredentialUpload(input: {
  supabase: SupabaseClient;
  tenantId: string;
  workerId: string;
  requiredDocumentId: string;
  file: File;
  issuedDate: string;
  expiryDate: string;
  issuingOrganization: string;
  scope: string;
  validity: string;
}): Promise<NextResponse | null> {
  const { data: workflowDoc, error } = await input.supabase
    .from("workflow_required_documents")
    .select("id")
    .eq("id", input.requiredDocumentId)
    .eq("tenant_id", input.tenantId)
    .eq("is_active", true)
    .maybeSingle();
  if (error || !workflowDoc) return null;

  const buffer = await sanitizeDocumentImage(input.file.name, Buffer.from(await input.file.arrayBuffer()));
  const objectPath = `${input.tenantId}/${input.workerId}/${input.requiredDocumentId}/${randomUUID()}-${sanitizeFileName(input.file.name)}`;
  const { error: uploadError } = await input.supabase.storage
    .from(WORKER_REQUIRED_FILES_BUCKET)
    .upload(objectPath, buffer, {
      contentType: input.file.type || "application/octet-stream",
      upsert: true,
    });
  if (uploadError) {
    return NextResponse.json({ error: uploadError.message }, { status: 500 });
  }

  try {
    const { saveWorkerCredential } = await import("@/lib/professions/service");
    await saveWorkerCredential(input.supabase, {
      tenantId: input.tenantId,
      workerId: input.workerId,
      requiredDocumentId: input.requiredDocumentId,
      issuedDate: input.issuedDate,
      expiryDate: input.expiryDate,
      issuingOrganization: input.issuingOrganization,
      scope: input.scope,
      validity: input.validity,
      documentUrl: objectPath,
      storagePath: objectPath,
      originalFileName: input.file.name,
      fileType: input.file.type || null,
      fileSize: input.file.size,
      status: "uploaded",
      allowReviewStatus: false,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not save credential";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, path: objectPath, bucket: WORKER_REQUIRED_FILES_BUCKET });
}

async function saveProfessionDocumentUpload(input: {
  supabase: SupabaseClient;
  tenantId: string;
  workerId: string;
  professionDocumentId: string;
  file: File;
  issuedDate: string;
  expiryDate: string;
  uploadedByUserId?: string | null;
}): Promise<NextResponse | null> {
  const { data, error } = await input.supabase
    .from("tenant_profession_documents")
    .select("id, has_expiration")
    .eq("id", input.professionDocumentId)
    .eq("tenant_id", input.tenantId)
    .or(`worker_id.is.null,worker_id.eq.${input.workerId}`)
    .eq("is_active", true)
    .maybeSingle();
  const professionDoc = data as { id: string; has_expiration?: boolean | null } | null;
  if (error || !professionDoc) return null;

  if (!isAcceptedDocumentFileType(input.file, DEFAULT_DOCUMENT_FILE_TYPES)) {
    return NextResponse.json(
      { error: "File type not allowed. Upload a PNG, JPG, WebP, PDF, DOC, or DOCX." },
      { status: 400 }
    );
  }
  const maxBytes = resolveMaxRequiredFileUploadBytes();
  if (input.file.size > maxBytes) {
    return NextResponse.json(
      { error: `File is too large (max ${maxRequiredFileUploadLabel(maxBytes)}).` },
      { status: 400 }
    );
  }

  const { validateCredentialDates } = await import("@/lib/professions/catalog");
  const {
    countWorkerProfessionDocumentFiles,
    MAX_PROFESSION_DOCUMENT_FILES,
  } = await import("@/lib/professions/profession-documents");

  const hasExpiration = professionDoc.has_expiration === true;
  const dateError = validateCredentialDates({
    hasExpiration,
    issuedDate: input.issuedDate || null,
    expiryDate: input.expiryDate || null,
  });
  if (dateError) {
    return NextResponse.json({ error: dateError }, { status: 400 });
  }

  const existingCount = await countWorkerProfessionDocumentFiles(
    input.supabase,
    input.tenantId,
    input.workerId,
    input.professionDocumentId
  );
  if (existingCount >= MAX_PROFESSION_DOCUMENT_FILES) {
    return NextResponse.json(
      { error: `You can upload at most ${MAX_PROFESSION_DOCUMENT_FILES} files for this document.` },
      { status: 400 }
    );
  }

  const buffer = await sanitizeDocumentImage(input.file.name, Buffer.from(await input.file.arrayBuffer()));
  const objectPath = `${input.tenantId}/${input.workerId}/${input.professionDocumentId}/${randomUUID()}-${sanitizeFileName(input.file.name)}`;
  const { error: uploadError } = await input.supabase.storage
    .from(WORKER_REQUIRED_FILES_BUCKET)
    .upload(objectPath, buffer, {
      contentType: input.file.type || "application/octet-stream",
      upsert: true,
    });
  if (uploadError) {
    return NextResponse.json({ error: uploadError.message }, { status: 500 });
  }

  const rowBase = {
    tenant_id: input.tenantId,
    worker_id: input.workerId,
    profession_document_id: input.professionDocumentId,
    file_url: objectPath,
    original_file_name: input.file.name,
    file_type: input.file.type || null,
    file_size: input.file.size,
    status: "uploaded",
    issued_date: hasExpiration ? input.issuedDate || null : null,
    expiry_date: hasExpiration ? input.expiryDate || null : null,
    uploaded_at: new Date().toISOString(),
  };
  const rowWithUploader = {
    ...rowBase,
    uploaded_by_user_id: input.uploadedByUserId ?? null,
  };

  let writeError = (
    await input.supabase
      .from("worker_profession_document_uploads")
      .insert(rowWithUploader as Record<string, unknown>)
  ).error;
  if (writeError && /uploaded_by_user_id/i.test(writeError.message)) {
    writeError = (
      await input.supabase
        .from("worker_profession_document_uploads")
        .insert(rowBase as Record<string, unknown>)
    ).error;
  }
  if (writeError) {
    return NextResponse.json({ error: writeError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, path: objectPath, bucket: WORKER_REQUIRED_FILES_BUCKET });
}

export async function POST(req: NextRequest) {
  const accessDenied = await authorizeOnboardingRequest(req as NextRequest);
  if (accessDenied) return accessDenied;

  try {
    const limited = await enforceRateLimit(req, {
      namespace: "onboarding-documents-upload",
      key: getClientIp(req),
      limit: Number(process.env.RATE_LIMIT_UPLOADS_PER_HOUR ?? 20),
      windowMs: 60 * 60 * 1000,
      failClosed: false,
    });
    if (limited) return limited;

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const applicantId = String(formData.get("applicantId") ?? "").trim();
    const requiredDocumentId = String(formData.get("requiredDocumentId") ?? "").trim();
    const tenantSlug = readOnboardingTenantSlugFromRequest(req, formData);

    if (!file || !applicantId || !requiredDocumentId) {
      return NextResponse.json({ error: "Missing file, applicantId, or requiredDocumentId" }, { status: 400 });
    }

    if (isDraftPreviewApplicantId(applicantId)) {
      return NextResponse.json({
        ok: true,
        draftPreview: true,
        uploadId: `draft-preview-${randomUUID()}`,
        fileName: file.name,
      });
    }

    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const supabase = createClient(url, key);
    const ctx = await resolveOnboardingWorker(supabase, applicantId, tenantSlug);
    if (!ctx) {
      return NextResponse.json(
        { error: "Worker not found for this organization. Complete resume upload first." },
        { status: 404 }
      );
    }

    const { data: reqDoc, error: docErr } = await supabase
      .from("tenant_required_documents")
      .select("id, tenant_id, onboarding_step_id, max_file_size_mb, accepted_file_types")
      .eq("id", requiredDocumentId)
      .eq("tenant_id", ctx.tenantId)
      .maybeSingle();

    if (docErr) throw docErr;
    if (!reqDoc) {
      const workflowSaved = await saveWorkflowCredentialUpload({
        supabase,
        tenantId: ctx.tenantId,
        workerId: ctx.workerId,
        requiredDocumentId,
        file,
        issuedDate: String(formData.get("issuedDate") ?? ""),
        expiryDate: String(formData.get("expiryDate") ?? ""),
        issuingOrganization: String(formData.get("issuingOrganization") ?? ""),
        scope: String(formData.get("scope") ?? ""),
        validity: String(formData.get("validity") ?? ""),
      });
      if (workflowSaved) return workflowSaved;

      const professionSaved = await saveProfessionDocumentUpload({
        supabase,
        tenantId: ctx.tenantId,
        workerId: ctx.workerId,
        professionDocumentId: requiredDocumentId,
        file,
        issuedDate: String(formData.get("issuedDate") ?? ""),
        expiryDate: String(formData.get("expiryDate") ?? ""),
        uploadedByUserId: applicantId,
      });
      if (professionSaved) return professionSaved;

      console.warn("[onboarding/documents/upload] requirement missing", {
        requiredDocumentId,
        tenantId: ctx.tenantId,
        tenantSlug,
        workerId: ctx.workerId,
        applicantId,
      });
      return NextResponse.json(
        {
          error:
            "Document requirement not found for this organization. Refresh the page and try again.",
        },
        { status: 404 }
      );
    }

    const { data: stepRow } = await supabase
      .from("tenant_onboarding_steps")
      .select("id, title, step_key, step_type, is_required, is_enabled, sort_order, description, metadata")
      .eq("id", reqDoc.onboarding_step_id)
      .maybeSingle();
    if (stepRow) {
      const { data: applications } = await supabase
        .from("job_applications")
        .select("status, workflow_phase, post_hire_suspended_at")
        .eq("tenant_id", ctx.tenantId)
        .eq("worker_id", ctx.workerId)
        .order("created_at", { ascending: false });
      const gate = hireGateFromApplications(applications ?? []);
      const effectiveStepPhase =
        stepRow &&
        isPreHireWorkflowStep({
          key: stepRow.step_key,
          title: stepRow.title,
          snapshotId: String(stepRow.metadata?.workflow_step_id ?? stepRow.metadata?.stepId ?? ""),
          stepId: String(stepRow.metadata?.stepId ?? ""),
        })
          ? "pre_hire"
          : readStepLifecyclePhase(stepRow as TenantOnboardingStep);

      if (
        !applicantMayActOnStep({
          activePhase: gate.activePhase,
          stepPhase: effectiveStepPhase,
          isHired: gate.isHired,
          postHireSuspended: gate.postHireSuspended,
        })
      ) {
        return NextResponse.json(
          {
            error: "Post-Hire documents are available after this applicant is marked as Hired.",
            code: "PHASE_FORBIDDEN",
          },
          { status: 403 }
        );
      }
    }

    const configuredMaxMb = Number(reqDoc.max_file_size_mb);
    const platformMaxBytes = resolveMaxRequiredFileUploadBytes();
    const platformMaxMb = Math.max(1, Math.round(platformMaxBytes / (1024 * 1024)));
    const maxMb =
      Number.isFinite(configuredMaxMb) && configuredMaxMb > 0
        ? Math.min(configuredMaxMb, platformMaxMb)
        : platformMaxMb;
    const maxBytes = maxMb * 1024 * 1024;
    if (file.size > maxBytes) {
      return NextResponse.json({ error: `File exceeds ${maxMb}MB limit` }, { status: 400 });
    }

    const accepted = resolveAcceptedTypes(
      Array.isArray(reqDoc.accepted_file_types) ? (reqDoc.accepted_file_types as string[]) : []
    );
    if (!isAcceptedDocumentFileType(file, accepted)) {
      return NextResponse.json(
        { error: "File type not allowed. Upload a PNG, JPG, WebP, PDF, DOC, or DOCX." },
        { status: 400 }
      );
    }

    const buffer = await sanitizeDocumentImage(file.name, Buffer.from(await file.arrayBuffer()));
    const objectPath = `${ctx.tenantId}/${ctx.workerId}/${requiredDocumentId}/${randomUUID()}-${sanitizeFileName(file.name)}`;

    const { error: uploadError } = await supabase.storage
      .from(WORKER_REQUIRED_FILES_BUCKET)
      .upload(objectPath, buffer, {
        contentType: file.type || "application/octet-stream",
        upsert: true,
      });

    if (uploadError) {
      return NextResponse.json({ error: uploadError.message }, { status: 500 });
    }

    const row = {
      worker_id: ctx.workerId,
      tenant_id: ctx.tenantId,
      required_document_id: requiredDocumentId,
      file_url: objectPath,
      original_file_name: file.name,
      file_type: file.type || null,
      file_size: file.size,
      status: "uploaded",
      uploaded_at: new Date().toISOString(),
      uploaded_by_user_id: null,
    };

    const { data: existing } = await supabase
      .from("worker_submitted_documents")
      .select("id")
      .eq("worker_id", ctx.workerId)
      .eq("required_document_id", requiredDocumentId)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await supabase.from("worker_submitted_documents").update(row).eq("id", existing.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("worker_submitted_documents").insert(row);
      if (error) throw error;
    }

    return NextResponse.json({ ok: true, path: objectPath, bucket: WORKER_REQUIRED_FILES_BUCKET });
  } catch (err: unknown) {
    console.error("[onboarding/documents/upload]", err);
    const msg = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const accessDenied = await authorizeOnboardingRequest(req as NextRequest);
  if (accessDenied) return accessDenied;

  try {
    const body = (await req.json()) as {
      applicantId?: string;
      uploadId?: string;
      tenantSlug?: string;
    };
    const applicantId = body.applicantId?.trim() ?? "";
    const uploadId = body.uploadId?.trim() ?? "";
    if (!applicantId || !uploadId) {
      return NextResponse.json({ error: "applicantId and uploadId are required" }, { status: 400 });
    }

    if (isDraftPreviewApplicantId(applicantId)) {
      return NextResponse.json({ ok: true, draftPreview: true });
    }

    const url = getSupabaseUrl();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    }

    const supabase = createClient(url, key);
    const ctx = await resolveOnboardingWorker(supabase, applicantId, body.tenantSlug?.trim() || null);
    if (!ctx) {
      return NextResponse.json({ error: "Worker not found" }, { status: 404 });
    }

    const { data: row, error: readError } = await supabase
      .from("worker_profession_document_uploads")
      .select("id, file_url")
      .eq("id", uploadId)
      .eq("tenant_id", ctx.tenantId)
      .eq("worker_id", ctx.workerId)
      .maybeSingle();
    if (readError) throw readError;
    if (!row?.id) {
      return NextResponse.json({ error: "Uploaded file not found" }, { status: 404 });
    }

    const fileUrl = typeof row.file_url === "string" ? row.file_url.trim() : "";
    if (fileUrl) {
      await supabase.storage.from(WORKER_REQUIRED_FILES_BUCKET).remove([fileUrl]);
    }

    const { error: deleteError } = await supabase
      .from("worker_profession_document_uploads")
      .delete()
      .eq("id", uploadId)
      .eq("tenant_id", ctx.tenantId)
      .eq("worker_id", ctx.workerId);
    if (deleteError) throw deleteError;

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    console.error("[onboarding/documents/upload DELETE]", err);
    const msg = err instanceof Error ? err.message : "Failed to delete uploaded file";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
