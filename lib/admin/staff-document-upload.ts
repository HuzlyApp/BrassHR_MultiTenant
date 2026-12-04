import { sanitizeDocumentImage } from "@/lib/security/sanitize-document-image";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isAcceptedDocumentFileType,
  maxRequiredFileUploadLabel,
  resolveMaxRequiredFileUploadBytes,
  validateDocumentUploadBytes,
} from "@/lib/document-upload-helpers";
import {
  countWorkerProfessionDocumentFiles,
  MAX_PROFESSION_DOCUMENT_FILES,
  listProfessionDocuments,
  type ProfessionUploadDraft,
} from "@/lib/professions/profession-documents";
import { WORKER_REQUIRED_FILES_BUCKET } from "@/lib/supabase-storage-buckets";

const MAX_DOC_BYTES = resolveMaxRequiredFileUploadBytes();
const MAX_DOC_LABEL = maxRequiredFileUploadLabel(MAX_DOC_BYTES);
const TOO_LARGE_MESSAGE = `File is too large (max ${MAX_DOC_LABEL}).`;

export const STAFF_ALLOWED_DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export type LegacyDocColumn =
  | "nursing_license_url"
  | "tb_test_url"
  | "cpr_certification_url"
  | "ssn_url"
  | "ssn_back_url"
  | "drivers_license_url"
  | "drivers_license_back_url"
  | "document_url"
  | "agreement_w2_url"
  | "agreement_i9_url";

export function isSensitiveLegacyDocColumn(column: LegacyDocColumn): boolean {
  return (
    column === "ssn_url" ||
    column === "ssn_back_url" ||
    column === "drivers_license_url" ||
    column === "drivers_license_back_url" ||
    column === "agreement_i9_url" ||
    column === "agreement_w2_url"
  );
}

const DOCUMENT_FIELD_ALIASES: Record<string, LegacyDocColumn> = {
  authorization: "document_url",
  agreement_w2: "agreement_w2_url",
  agreement_i9: "agreement_i9_url",
  ssn_front: "ssn_url",
  ssn_back: "ssn_back_url",
  dl_front: "drivers_license_url",
  dl_back: "drivers_license_back_url",
};

export type StaffUploadResult =
  | { ok: true; path: string; bucket: string; professionDocumentId?: string }
  | { ok: false; status: number; error: string };

export function sanitizeFileName(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, "_").slice(0, 200);
}

function normalizeDate(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function legacyColumnForTitle(title: string): LegacyDocColumn | null {
  const t = title.trim().toLowerCase();
  if (t.includes("i9") || t.includes("i-9")) return "agreement_i9_url";
  if (t.includes("w2") || t.includes("employee agreement") || t.includes("employment agreement")) {
    return "agreement_w2_url";
  }
  if (t.includes("authorization") || t.includes("agreement")) {
    return "document_url";
  }
  if (t.includes("nursing") && t.includes("license")) return "nursing_license_url";
  if (t.includes("tb") || t.includes("tuberculosis")) return "tb_test_url";
  if (t.includes("cpr") || t.includes("bls")) return "cpr_certification_url";
  if (t.includes("ssn") || t.includes("social security")) {
    return t.includes("back") ? "ssn_back_url" : "ssn_url";
  }
  if (t.includes("driver") && t.includes("license")) {
    return t.includes("back") ? "drivers_license_back_url" : "drivers_license_url";
  }
  if (t.includes("license")) return "nursing_license_url";
  return null;
}

export function resolveDocumentField(raw: string, title: string): LegacyDocColumn | null {
  const key = raw.trim().toLowerCase();
  if (key && DOCUMENT_FIELD_ALIASES[key]) return DOCUMENT_FIELD_ALIASES[key];
  return legacyColumnForTitle(title);
}

export async function upsertLegacyWorkerDocumentUrl(
  supabase: SupabaseClient,
  workerId: string,
  tenantId: string,
  column: LegacyDocColumn,
  publicUrl: string,
  extra?: { document_name?: string }
): Promise<void> {
  const { data: existingRows, error: selErr } = await supabase
    .from("worker_documents")
    .select("id")
    .eq("worker_id", workerId)
    .limit(1);

  if (selErr) throw selErr;

  const existing = existingRows?.[0] as { id?: string } | undefined;
  const updated_at = new Date().toISOString();
  const documentName =
    (column === "document_url" || column === "agreement_w2_url") && extra?.document_name
      ? { document_name: extra.document_name }
      : {};

  if (existing?.id) {
    const { error } = await supabase
      .from("worker_documents")
      .update({ updated_at, [column]: publicUrl, ...documentName })
      .eq("id", existing.id);
    if (error) throw error;
    return;
  }

  const { error: insErr } = await supabase.from("worker_documents").insert({
    tenant_id: tenantId,
    worker_id: workerId,
    updated_at,
    [column]: publicUrl,
    ...documentName,
  });
  if (insErr) throw insErr;
}

function legacyPortalTitle(column: LegacyDocColumn, fallback: string): string {
  if (column === "drivers_license_url") return "Driver's license";
  if (column === "nursing_license_url") return "Nursing license";
  if (column === "tb_test_url") return "TB test";
  if (column === "cpr_certification_url") return "CPR certification";
  return fallback;
}

/** Staff upload into a legacy `worker_documents` slot (SSN, driver's license, …). */
export async function saveStaffLegacyDocumentUpload(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    workerId: string;
    actorUserId: string;
    column: LegacyDocColumn;
    file: File;
    documentTitle?: string | null;
  }
): Promise<StaffUploadResult> {
  const { tenantId, workerId, column, file } = input;
  if (file.size > MAX_DOC_BYTES) return { ok: false, status: 400, error: TOO_LARGE_MESSAGE };
  if (!isAcceptedDocumentFileType(file, STAFF_ALLOWED_DOC_TYPES)) {
    return { ok: false, status: 400, error: "File type not allowed. Upload a PNG, JPG, WebP, or PDF." };
  }
  let buffer: Buffer = Buffer.from(await file.arrayBuffer());
  const contentError = validateDocumentUploadBytes(file.name, buffer);
  if (contentError) return { ok: false, status: 400, error: contentError };
  buffer = await sanitizeDocumentImage(file.name, buffer);

  const objectPath = `${tenantId}/${workerId}/admin/${input.actorUserId}/${column}/${randomUUID()}-${sanitizeFileName(file.name)}`;
  const { error: uploadError } = await supabase.storage
    .from(WORKER_REQUIRED_FILES_BUCKET)
    .upload(objectPath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
    });
  if (uploadError) {
    return { ok: false, status: 500, error: uploadError.message || "Upload failed" };
  }

  await upsertLegacyWorkerDocumentUrl(supabase, workerId, tenantId, column, objectPath, {
    document_name: file.name,
  });

  const { error: portalErr } = await supabase.from("worker_portal_documents").insert({
    worker_id: workerId,
    tenant_id: tenantId,
    title: input.documentTitle?.trim() || legacyPortalTitle(column, file.name),
    document_type: "other",
    file_url: objectPath,
    storage_path: objectPath,
    original_file_name: file.name,
    file_type: file.type || null,
    file_size: file.size,
    status: "under_review",
  });
  if (portalErr) {
    console.warn("[staff-document-upload] portal document", portalErr);
  }

  return { ok: true, path: objectPath, bucket: WORKER_REQUIRED_FILES_BUCKET };
}

/** Staff upload against a tenant required document; counts the same as the candidate's own upload. */
export async function saveStaffRequiredDocumentUpload(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    workerId: string;
    actorUserId: string;
    /** Stored as the uploader; null when the actor has no auth user (dev bypass). */
    uploadedByUserId: string | null;
    requiredDocumentId: string;
    file: File;
    documentTitle?: string | null;
    documentField?: string | null;
    applicationId?: string | null;
  }
): Promise<StaffUploadResult> {
  const { tenantId, workerId, requiredDocumentId, file } = input;
  if (file.size > MAX_DOC_BYTES) return { ok: false, status: 400, error: TOO_LARGE_MESSAGE };
  if (!isAcceptedDocumentFileType(file, STAFF_ALLOWED_DOC_TYPES)) {
    return { ok: false, status: 400, error: "File type not allowed. Upload a PNG, JPG, WebP, or PDF." };
  }
  let buffer: Buffer = Buffer.from(await file.arrayBuffer());
  const contentError = validateDocumentUploadBytes(file.name, buffer);
  if (contentError) return { ok: false, status: 400, error: contentError };
  buffer = await sanitizeDocumentImage(file.name, buffer);

  const { data: reqDoc, error: docErr } = await supabase
    .from("tenant_required_documents")
    .select("id, tenant_id, max_file_size_mb, accepted_file_types, title")
    .eq("id", requiredDocumentId)
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (docErr) throw docErr;
  if (!reqDoc) return { ok: false, status: 404, error: "Document requirement not found" };

  const maxMb = Number(reqDoc.max_file_size_mb) || 10;
  if (file.size > maxMb * 1024 * 1024) {
    return { ok: false, status: 400, error: `File exceeds ${maxMb}MB limit` };
  }
  const accepted = Array.isArray(reqDoc.accepted_file_types)
    ? (reqDoc.accepted_file_types as string[])
    : [];
  if (!isAcceptedDocumentFileType(file, accepted)) {
    return {
      ok: false,
      status: 400,
      error: "File type not allowed for this requirement. Upload a PNG, JPG, WebP, or PDF.",
    };
  }

  const objectPath = `${tenantId}/${workerId}/admin/${input.actorUserId}/${requiredDocumentId}/${randomUUID()}-${sanitizeFileName(file.name)}`;
  const { error: uploadError } = await supabase.storage
    .from(WORKER_REQUIRED_FILES_BUCKET)
    .upload(objectPath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
    });
  if (uploadError) {
    return { ok: false, status: 500, error: uploadError.message || "Upload failed" };
  }

  const row = {
    worker_id: workerId,
    tenant_id: tenantId,
    required_document_id: requiredDocumentId,
    file_url: objectPath,
    original_file_name: file.name,
    file_type: file.type || null,
    file_size: file.size,
    status: "uploaded",
    uploaded_at: new Date().toISOString(),
    uploaded_by_user_id: input.uploadedByUserId,
    review_notes: null,
    reviewed_at: null,
    reviewed_by: null,
  };

  const { data: existingRows, error: existingError } = await supabase
    .from("worker_submitted_documents")
    .select("id")
    .eq("worker_id", workerId)
    .eq("required_document_id", requiredDocumentId)
    .order("uploaded_at", { ascending: false })
    .limit(1);
  if (existingError) throw existingError;
  const existingId = (existingRows?.[0] as { id?: string } | undefined)?.id;

  if (existingId) {
    const { error } = await supabase.from("worker_submitted_documents").update(row).eq("id", existingId);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from("worker_submitted_documents")
      .insert({ ...row, ...(input.applicationId ? { application_id: input.applicationId } : {}) });
    if (error) throw error;
  }

  const title = input.documentTitle?.trim() || String(reqDoc.title ?? "");
  const legacyColumn = resolveDocumentField(input.documentField ?? "", title);
  if (legacyColumn) {
    await upsertLegacyWorkerDocumentUrl(supabase, workerId, tenantId, legacyColumn, objectPath, {
      document_name: file.name,
    });
  }

  return { ok: true, path: objectPath, bucket: WORKER_REQUIRED_FILES_BUCKET };
}

function optionalText(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

function professionUploadMetaFields(input: {
  issuedDate?: string | null;
  expiryDate?: string | null;
  issuingOrganization?: string | null;
  scope?: string | null;
  validity?: string | null;
}) {
  return {
    issued_date: normalizeDate(input.issuedDate),
    expiry_date: normalizeDate(input.expiryDate),
    issuing_organization: optionalText(input.issuingOrganization),
    scope: optionalText(input.scope),
    validity: optionalText(input.validity),
  };
}

/** Update optional certificate/license metadata without replacing the file. */
export async function saveStaffProfessionDocumentMeta(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    workerId: string;
    professionDocumentId: string;
    issuedDate?: string | null;
    expiryDate?: string | null;
    issuingOrganization?: string | null;
    scope?: string | null;
    validity?: string | null;
  }
): Promise<StaffUploadResult> {
  const { tenantId, workerId, professionDocumentId } = input;
  const { data, error } = await supabase
    .from("tenant_profession_documents")
    .select("id, has_expiration")
    .eq("id", professionDocumentId)
    .eq("tenant_id", tenantId)
    .or(`worker_id.is.null,worker_id.eq.${workerId}`)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, status: 404, error: "Profession document not found" };

  const requiresDates = Boolean((data as { has_expiration?: boolean }).has_expiration);
  const meta = professionUploadMetaFields(input);
  if (requiresDates && (!meta.issued_date || !meta.expiry_date)) {
    return { ok: false, status: 400, error: "Issued date and expiry date are required" };
  }
  if (meta.issued_date && meta.expiry_date && meta.expiry_date < meta.issued_date) {
    return { ok: false, status: 400, error: "Expiry date must be on or after the issued date" };
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("worker_profession_document_uploads")
    .select("id, file_url")
    .eq("tenant_id", tenantId)
    .eq("worker_id", workerId)
    .eq("profession_document_id", professionDocumentId)
    .order("uploaded_at", { ascending: false })
    .limit(1);
  if (existingError) throw existingError;
  const existing = (existingRows?.[0] as { id?: string; file_url?: string | null } | undefined) ?? null;
  if (!existing?.id) {
    return { ok: false, status: 404, error: "Upload a document file before saving details." };
  }

  let writeError = (
    await supabase.from("worker_profession_document_uploads").update(meta).eq("id", existing.id)
  ).error;
  if (
    writeError &&
    /issuing_organization|scope|validity/i.test(writeError.message)
  ) {
    writeError = (
      await supabase
        .from("worker_profession_document_uploads")
        .update({
          issued_date: meta.issued_date,
          expiry_date: meta.expiry_date,
        })
        .eq("id", existing.id)
    ).error;
  }
  if (writeError) {
    return { ok: false, status: 500, error: writeError.message || "Could not save document details" };
  }

  return {
    ok: true,
    path: String(existing.file_url ?? ""),
    bucket: WORKER_REQUIRED_FILES_BUCKET,
  };
}

/** Staff upload for a profession license or certificate configured in settings. */
export async function saveStaffProfessionDocumentUpload(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    workerId: string;
    actorUserId: string;
    professionDocumentId: string;
    /** Internal only: a new candidate field stays hidden until its first upload succeeds. */
    pendingDocument?: boolean;
    file: File;
    issuedDate?: string | null;
    expiryDate?: string | null;
    issuingOrganization?: string | null;
    scope?: string | null;
    validity?: string | null;
  }
): Promise<StaffUploadResult> {
  const { tenantId, workerId, professionDocumentId, file } = input;
  if (file.size > MAX_DOC_BYTES) return { ok: false, status: 400, error: TOO_LARGE_MESSAGE };
  if (!isAcceptedDocumentFileType(file, STAFF_ALLOWED_DOC_TYPES)) {
    return { ok: false, status: 400, error: "File type not allowed. Upload a PNG, JPG, WebP, or PDF." };
  }
  let buffer: Buffer = Buffer.from(await file.arrayBuffer());
  const contentError = validateDocumentUploadBytes(file.name, buffer);
  if (contentError) return { ok: false, status: 400, error: contentError };
  buffer = await sanitizeDocumentImage(file.name, buffer);

  let documentQuery = supabase
    .from("tenant_profession_documents")
    .select("id, has_expiration")
    .eq("id", professionDocumentId)
    .eq("tenant_id", tenantId)
    .or(`worker_id.is.null,worker_id.eq.${workerId}`)
    .eq("is_active", !input.pendingDocument);
  if (input.pendingDocument) {
    documentQuery = documentQuery.eq("worker_id", workerId).eq("created_by", input.actorUserId);
  }
  const { data, error } = await documentQuery.maybeSingle();
  if (error) throw error;
  if (!data) return { ok: false, status: 404, error: "Profession document not found" };
  const requiresDates = Boolean((data as { has_expiration?: boolean }).has_expiration);
  const meta = professionUploadMetaFields(input);
  if (requiresDates && (!meta.issued_date || !meta.expiry_date)) {
    return { ok: false, status: 400, error: "Issued date and expiry date are required" };
  }
  if (meta.issued_date && meta.expiry_date && meta.expiry_date < meta.issued_date) {
    return { ok: false, status: 400, error: "Expiry date must be on or after the issued date" };
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("worker_profession_document_uploads")
    .select("id, file_url")
    .eq("tenant_id", tenantId)
    .eq("worker_id", workerId)
    .eq("profession_document_id", professionDocumentId)
    .order("uploaded_at", { ascending: false })
    .limit(1);
  if (existingError) throw existingError;
  const existing = (existingRows?.[0] as { id?: string; file_url?: string | null } | undefined) ?? null;

  if (!existing?.id) {
    const existingCount = await countWorkerProfessionDocumentFiles(
      supabase,
      tenantId,
      workerId,
      professionDocumentId
    );
    if (existingCount >= MAX_PROFESSION_DOCUMENT_FILES) {
      return {
        ok: false,
        status: 400,
        error: `You can upload at most ${MAX_PROFESSION_DOCUMENT_FILES} files for this document.`,
      };
    }
  }

  const objectPath = `${tenantId}/${workerId}/admin/${input.actorUserId}/${professionDocumentId}/${randomUUID()}-${sanitizeFileName(file.name)}`;
  const { error: uploadError } = await supabase.storage
    .from(WORKER_REQUIRED_FILES_BUCKET)
    .upload(objectPath, buffer, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
    });
  if (uploadError) {
    return { ok: false, status: 500, error: uploadError.message || "Upload failed" };
  }

  const rowBase = {
    file_url: objectPath,
    original_file_name: file.name,
    file_type: file.type || null,
    file_size: file.size,
    status: "uploaded",
    uploaded_at: new Date().toISOString(),
    ...meta,
  };
  const rowWithUploader = {
    ...rowBase,
    uploaded_by_user_id: input.actorUserId || null,
  };
  if (existing?.id) {
    let writeError = (
      await supabase
        .from("worker_profession_document_uploads")
        .update(rowWithUploader)
        .eq("id", existing.id)
    ).error;
    if (writeError && /uploaded_by_user_id|issuing_organization|scope|validity/i.test(writeError.message)) {
      const { uploaded_by_user_id: _uploader, issuing_organization: _org, scope: _scope, validity: _validity, ...legacyRow } =
        rowWithUploader;
      writeError = (
        await supabase.from("worker_profession_document_uploads").update(legacyRow).eq("id", existing.id)
      ).error;
    }
    if (writeError) return { ok: false, status: 500, error: writeError.message || "Could not save the document" };
    const previousPath = typeof existing.file_url === "string" ? existing.file_url.trim() : "";
    if (previousPath && previousPath !== objectPath) {
      await supabase.storage.from(WORKER_REQUIRED_FILES_BUCKET).remove([previousPath]);
    }
  } else {
    let writeError = (
      await supabase.from("worker_profession_document_uploads").insert({
        tenant_id: tenantId,
        worker_id: workerId,
        profession_document_id: professionDocumentId,
        ...rowWithUploader,
      })
    ).error;
    if (writeError && /uploaded_by_user_id|issuing_organization|scope|validity/i.test(writeError.message)) {
      const { uploaded_by_user_id: _uploader, issuing_organization: _org, scope: _scope, validity: _validity, ...legacyRow } =
        rowWithUploader;
      writeError = (
        await supabase.from("worker_profession_document_uploads").insert({
          tenant_id: tenantId,
          worker_id: workerId,
          profession_document_id: professionDocumentId,
          ...legacyRow,
        })
      ).error;
    }
    if (writeError) return { ok: false, status: 500, error: writeError.message || "Could not save the document" };
  }

  return { ok: true, path: objectPath, bucket: WORKER_REQUIRED_FILES_BUCKET };
}

/** Create a candidate field and upload together, without exposing an empty Requested slot. */
export async function saveStaffNewProfessionDocumentUpload(
  supabase: SupabaseClient,
  input: Omit<Parameters<typeof saveStaffProfessionDocumentUpload>[1], "professionDocumentId" | "pendingDocument"> & {
    professionId: string;
    document: ProfessionUploadDraft;
  }
): Promise<StaffUploadResult> {
  const { tenantId, workerId, professionId, document } = input;
  const { data: profession, error: professionError } = await supabase.from("tenant_professions")
    .select("id").eq("tenant_id", tenantId).eq("id", professionId).eq("is_active", true).maybeSingle();
  if (professionError) throw professionError;
  if (!profession) return { ok: false, status: 404, error: "Profession not found" };
  const documents = (await listProfessionDocuments(supabase, tenantId, workerId)).get(professionId) ?? [];
  const existing = documents.find(row => row.name.trim().toLowerCase() === document.name.trim().toLowerCase());
  if (existing) {
    const result = await saveStaffProfessionDocumentUpload(supabase, { ...input, professionDocumentId: existing.id });
    return result.ok ? { ...result, professionDocumentId: existing.id } : result;
  }
  if (documents.length >= 40) return { ok: false, status: 400, error: "A profession can have at most 40 documents." };

  const id = randomUUID();
  const { error: insertError } = await supabase.from("tenant_profession_documents").insert({
    id, tenant_id: tenantId, profession_id: professionId, worker_id: workerId, created_by: input.actorUserId,
    name: document.name, document_kind: document.documentKind, is_required: document.isRequired,
    has_expiration: document.hasExpiration, sort_order: (documents.length + 1) * 10, is_active: false,
  });
  if (insertError) throw insertError;
  const result = await saveStaffProfessionDocumentUpload(supabase, {
    ...input, professionDocumentId: id, pendingDocument: true,
  });
  if (!result.ok) return result;
  // No client rollback: another tab's fields and successful uploads remain untouched.
  const { error: activateError } = await supabase.from("tenant_profession_documents")
    .update({ is_active: true }).eq("tenant_id", tenantId).eq("worker_id", workerId)
    .eq("created_by", input.actorUserId).eq("id", id).eq("is_active", false);
  if (activateError) throw activateError;
  return { ...result, professionDocumentId: id };
}
