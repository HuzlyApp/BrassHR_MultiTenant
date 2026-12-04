import { MAX_RESUME_UPLOAD_BYTES } from "@/lib/resume/validate-resume-upload";
import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { requireApiSession } from "@/lib/auth/api-session"
import { isStaffRole } from "@/lib/auth/app-role"
import { canAccessWorkerRecord, canAccessWorkerSensitiveData } from "@/lib/auth/worker-record-access"
import {
  isSensitiveLegacyDocColumn,
  resolveDocumentField,
  sanitizeFileName,
  saveStaffLegacyDocumentUpload,
  saveStaffProfessionDocumentMeta,
  saveStaffProfessionDocumentUpload,
  saveStaffNewProfessionDocumentUpload,
  saveStaffRequiredDocumentUpload,
  type StaffUploadResult,
} from "@/lib/admin/staff-document-upload"
import { persistWorkerResumePath } from "@/lib/onboarding/persist-worker-resume-path"
import { getSupabaseUrl } from "@/lib/supabase-env"
import { WORKER_RESUMES_BUCKET } from "@/lib/supabase-storage-buckets"
import { enforceRateLimit, getClientIp } from "@/lib/security/rate-limit"
import { parseRequiredUuid } from "@/lib/validation/uuid"
import { writeActivityLog } from "@/lib/audit/activity-log"
import { normalizeProfessionDocumentDrafts, linkWorkerProfession } from "@/lib/professions/profession-documents"

export const runtime = "nodejs"

const MAX_RESUME_BYTES = MAX_RESUME_UPLOAD_BYTES
const ALLOWED_RESUME_MIME = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
])

function uploadResponse(result: StaffUploadResult) {
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ ok: true, path: result.path, bucket: result.bucket,
    ...(result.professionDocumentId ? { professionDocumentId: result.professionDocumentId } : {}) })
}

export async function POST(req: NextRequest) {
  try {
    const limited = await enforceRateLimit(req, {
      namespace: "admin-worker-attachment-upload",
      key: getClientIp(req),
      limit: Number(process.env.RATE_LIMIT_UPLOADS_PER_HOUR ?? 40),
      windowMs: 60 * 60 * 1000,
      failClosed: false,
    })
    if (limited) return limited

    const auth = await requireApiSession()
    if (auth instanceof NextResponse) return auth
    if (!isStaffRole(auth.role)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const formData = await req.formData()
    const fileValue = formData.get("file")
    const file = fileValue instanceof File && fileValue.size > 0 ? fileValue : null
    const workerIdRaw = String(formData.get("workerId") ?? "").trim()
    const requiredDocumentId = String(formData.get("requiredDocumentId") ?? "").trim() || null
    const documentTitle = String(formData.get("documentTitle") ?? "").trim()
    const documentFieldRaw = String(formData.get("documentField") ?? "").trim()
    const attachmentKind = String(formData.get("attachmentKind") ?? "").trim()
    const issuedDate = String(formData.get("issuedDate") ?? "").trim() || undefined
    const expiryDate = String(formData.get("expiryDate") ?? "").trim() || undefined
    const issuingOrganization =
      String(formData.get("issuingOrganization") ?? "").trim() || undefined
    const scope = String(formData.get("scope") ?? "").trim() || undefined
    const validity = String(formData.get("validity") ?? "").trim() || undefined
    const metaOnly =
      attachmentKind === "profession_meta" ||
      (!file &&
        Boolean(requiredDocumentId) &&
        (issuedDate ||
          expiryDate ||
          issuingOrganization ||
          scope ||
          validity ||
          formData.has("issuedDate") ||
          formData.has("expiryDate") ||
          formData.has("issuingOrganization") ||
          formData.has("scope") ||
          formData.has("validity")))

    if (!file && !metaOnly) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 })
    }

    const idCheck = parseRequiredUuid(workerIdRaw, "workerId")
    if (!idCheck.ok) {
      return NextResponse.json({ error: idCheck.error }, { status: 400 })
    }
    const workerId = idCheck.value

    const url = getSupabaseUrl()
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) {
      return NextResponse.json({ error: "Supabase not configured" }, { status: 503 })
    }

    const supabase = createClient(url, key)

    const { data: worker, error: wErr } = await supabase
      .from("worker")
      .select("id, tenant_id, user_id")
      .eq("id", workerId)
      .maybeSingle()

    if (wErr) throw wErr
    if (!worker?.id || worker.tenant_id == null) {
      return NextResponse.json({ error: "Worker not found" }, { status: 404 })
    }

    if (!(await canAccessWorkerRecord(auth, { id: String(worker.id), user_id: worker.user_id }))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const tenantId = String(worker.tenant_id)
    const auditedUploadResponse = async (result: StaffUploadResult) => {
      if (result.ok) {
        await writeActivityLog({
          tenantId, actorUserId: auth.userId, entityType: "worker", entityId: workerId,
          action: metaOnly ? "worker.document.details_updated" : "worker.document.uploaded",
          metadata: {
            document_id: requiredDocumentId || result.professionDocumentId || null,
            document_field: documentFieldRaw || null,
            document_title: documentTitle || null,
            attachment_kind: attachmentKind || "document",
            file_name: file?.name ? sanitizeFileName(file.name) : null,
            size_bytes: file?.size ?? null,
          },
          request: req,
        })
      }
      return uploadResponse(result)
    }
    const userId =
      worker.user_id != null && String(worker.user_id).trim()
        ? String(worker.user_id).trim()
        : workerId

    if (metaOnly && requiredDocumentId) {
      return auditedUploadResponse(
        await saveStaffProfessionDocumentMeta(supabase, {
          tenantId,
          workerId,
          professionDocumentId: requiredDocumentId,
          issuedDate,
          expiryDate,
          issuingOrganization,
          scope,
          validity,
        })
      )
    }

    if (!file) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 })
    }

    if (attachmentKind === "new_profession_document") {
      const profession = parseRequiredUuid(String(formData.get("professionId") ?? ""), "professionId")
      if (!profession.ok) return NextResponse.json({ error: profession.error }, { status: 400 })
      const normalized = normalizeProfessionDocumentDrafts([{
        name: documentTitle,
        documentKind: formData.get("documentKind"),
        isRequired: formData.get("isRequired") !== "false",
        hasExpiration: formData.get("hasExpiration") === "true",
      }])
      if ("error" in normalized) return NextResponse.json({ error: normalized.error }, { status: 400 })
      const saved = await saveStaffNewProfessionDocumentUpload(supabase, {
        tenantId, workerId, actorUserId: auth.userId, file,
        professionId: profession.value, document: normalized.documents[0], issuedDate, expiryDate,
      })
      if (saved.ok) await linkWorkerProfession(supabase, tenantId, workerId, profession.value)
      return auditedUploadResponse(saved)
    }

    const isResume = attachmentKind === "resume" || (!requiredDocumentId && documentTitle.toLowerCase().includes("resume"))

    if (isResume) {
      const lowerName = file.name.toLowerCase()
      const mime = (file.type || "").toLowerCase()
      if (file.size > MAX_RESUME_BYTES) {
        return NextResponse.json({ error: "Resume must be 5 MB or smaller." }, { status: 400 })
      }
      if (
        !ALLOWED_RESUME_MIME.has(mime) &&
        !lowerName.endsWith(".pdf") &&
        !lowerName.endsWith(".docx")
      ) {
        return NextResponse.json({ error: "Only PDF and DOCX resumes are supported" }, { status: 400 })
      }

      const buffer = Buffer.from(await file.arrayBuffer())
      const objectPath = `${userId}/${randomUUID()}-${sanitizeFileName(file.name)}`

      const { error: uploadError } = await supabase.storage
        .from(WORKER_RESUMES_BUCKET)
        .upload(objectPath, buffer, {
          contentType: file.type || "application/octet-stream",
          upsert: false,
        })

      if (uploadError) {
        return NextResponse.json({ error: uploadError.message || "Upload failed" }, { status: 500 })
      }

      await persistWorkerResumePath(supabase, userId, objectPath)

      return auditedUploadResponse({ ok: true, path: objectPath, bucket: WORKER_RESUMES_BUCKET })
    }

    if (!requiredDocumentId) {
      const directDocumentField = resolveDocumentField(documentFieldRaw, documentTitle)
      if (!directDocumentField) {
        return NextResponse.json(
          { error: "Missing requiredDocumentId or documentField" },
          { status: 400 }
        )
      }
      if (isSensitiveLegacyDocColumn(directDocumentField) && !canAccessWorkerSensitiveData(auth)) {
        return NextResponse.json(
          { error: "Only an administrator or HR can upload identity documents." },
          { status: 403 }
        )
      }
      return auditedUploadResponse(
        await saveStaffLegacyDocumentUpload(supabase, {
          tenantId,
          workerId,
          actorUserId: auth.userId,
          column: directDocumentField,
          file,
          documentTitle,
        })
      )
    }

    const saved = await saveStaffRequiredDocumentUpload(supabase, {
      tenantId,
      workerId,
      actorUserId: auth.userId,
      uploadedByUserId: auth.devBypass ? null : auth.userId,
      requiredDocumentId,
      file,
      documentTitle,
      documentField: documentFieldRaw,
    })
    if (!saved.ok && saved.status === 404) {
      const professionSaved = await saveStaffProfessionDocumentUpload(supabase, {
        tenantId,
        workerId,
        actorUserId: auth.userId,
        professionDocumentId: requiredDocumentId,
        file,
        issuedDate,
        expiryDate,
        issuingOrganization,
        scope,
        validity,
      })
      if (!professionSaved.ok && professionSaved.status === 404) {
        return auditedUploadResponse(saved)
      }
      return auditedUploadResponse(professionSaved)
    }
    return auditedUploadResponse(saved)
  } catch (err: unknown) {
    console.error("[admin/worker-attachment-upload]", err)
    const msg = err instanceof Error ? err.message : "Unexpected error"
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
