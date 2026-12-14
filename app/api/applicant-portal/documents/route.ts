import { NextRequest, NextResponse } from "next/server";
import { documentStatusLabel } from "@/lib/applicant-portal/documents";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";
import { createSignedPortalFileUrl, uploadApplicantPortalFile } from "@/lib/applicant-portal/upload";
import { removeStoredStorageFile } from "@/lib/supabase/resolve-storage-accessible-url";
import {
  documentUploaderRoleDisplay,
  applicantDocumentLists,
  listWorkerDocumentsForApplicant,
} from "@/lib/applicant-portal/worker-document-service";
import { WORKER_REQUIRED_FILES_BUCKET } from "@/lib/supabase-storage-buckets";
import { isApplicationDocumentAccessLocked } from "@/lib/onboarding/application-document-access";

/** Worker-withdrawable statuses — once a reviewer approves/rejects, the record must stay as an audit trail. */
const WITHDRAWABLE_STATUSES = new Set(["pending", "under_review", "uploaded"]);

export const runtime = "nodejs";

type PortalDocumentRow = {
  id: string;
  title: string;
  document_type: string;
  original_file_name: string | null;
  file_type: string | null;
  file_size: number | null;
  status: string;
  review_notes: string | null;
  uploaded_at: string;
  storage_path: string;
};

type SubmittedDocumentRow = {
  id: string;
  required_document_id: string;
  original_file_name: string | null;
  file_type: string | null;
  file_size: number | null;
  status: string;
  review_notes: string | null;
  uploaded_at: string;
  file_url: string;
};

function serializePortalDocument(row: PortalDocumentRow) {
  return {
    id: row.id,
    source: "portal" as const,
    title: row.title,
    documentType: row.document_type,
    originalFileName: row.original_file_name,
    fileType: row.file_type,
    fileSize: row.file_size,
    status: row.status,
    statusLabel: documentStatusLabel(row.status),
    reviewNotes: row.review_notes,
    uploadedAt: row.uploaded_at,
  };
}

function serializeSubmittedDocument(
  row: SubmittedDocumentRow,
  requiredTitle: string | null,
  requiredDescription: string | null
) {
  return {
    id: row.id,
    source: "required" as const,
    title: requiredTitle ?? "Required document",
    documentType: requiredDescription ?? "required",
    originalFileName: row.original_file_name,
    fileType: row.file_type,
    fileSize: row.file_size,
    status: row.status,
    statusLabel: documentStatusLabel(row.status),
    reviewNotes: row.review_notes,
    uploadedAt: row.uploaded_at,
    requiredDocumentId: row.required_document_id,
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const { data: latestApplication, error: latestApplicationError } = await auth.supabase
      .from("job_applications")
      .select("id")
      .eq("worker_id", auth.applicant.id)
      .eq("tenant_id", auth.applicant.tenant_id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latestApplicationError) throw latestApplicationError;

  const documentsLocked = await isApplicationDocumentAccessLocked(auth.supabase, {
    tenantId: auth.applicant.tenant_id,
    applicationId: latestApplication?.id ? String(latestApplication.id) : null,
  });

    const [documents, requiredRes, submittedRes] = await Promise.all([
      listWorkerDocumentsForApplicant(auth.supabase, auth.applicant.id, auth.applicant.tenant_id),
      auth.supabase
        .from("tenant_required_documents")
        .select("id, title, description, is_required")
        .eq("tenant_id", auth.applicant.tenant_id)
        .or(`worker_id.is.null,worker_id.eq.${auth.applicant.id}`),
      auth.supabase
        .from("worker_submitted_documents")
        .select("required_document_id")
        .eq("worker_id", auth.applicant.id),
    ]);
    if (requiredRes.error) throw requiredRes.error;
    if (submittedRes.error) throw submittedRes.error;

    const missingRequired = (requiredRes.data ?? [])
      .filter((row) => row.is_required)
      .filter(
        (row) => !(submittedRes.data ?? []).some((doc) => doc.required_document_id === row.id)
      )
      .map((row) => ({
        id: String(row.id),
        title: row.title as string,
        description: (row.description as string | null) ?? null,
        isRequired: true,
      }));

    const serialize = (doc: (typeof documents)[number]) => ({
      id: doc.id,
      source: doc.source === "required" ? ("required" as const) : ("portal" as const),
      title: doc.title,
      documentType: doc.source,
      originalFileName: doc.fileName,
      fileType: doc.fileType,
      status: doc.status,
      statusLabel: doc.statusLabel,
      reviewNotes: null as string | null,
      uploadedAt: doc.uploadedAt,
      uploadedByName: doc.uploadedByName,
      uploadedByRoleLabel: documentUploaderRoleDisplay(doc.uploadedByRoleLabel),
      canWithdraw: doc.uploadedByRoleLabel === "Worker" && WITHDRAWABLE_STATUSES.has(doc.status),
    });

    const lists = applicantDocumentLists(documents, missingRequired, documentsLocked);
    return NextResponse.json({
      portalDocuments: lists.portalDocuments.map(serialize),
      requiredDocuments: lists.requiredDocuments.map(serialize),
      missingRequired: lists.missingRequired,
      documentsLocked: lists.documentsLocked,
    });
  } catch (err) {
    console.error("[applicant-portal/documents:get]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not load documents" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;
    const id = req.nextUrl.searchParams.get("id")?.trim();
    const source = req.nextUrl.searchParams.get("source");
    if (!id || (source !== "portal" && source !== "required")) return NextResponse.json({ error: "Choose a document to withdraw." }, { status: 400 });
    const documents = await listWorkerDocumentsForApplicant(auth.supabase, auth.applicant.id, auth.applicant.tenant_id);
    const document = documents.find((row) => row.id === id && row.source === source);
    if (!document) return NextResponse.json({ error: "Document not found." }, { status: 404 });
    if (document.uploadedByRoleLabel !== "Worker" || !WITHDRAWABLE_STATUSES.has(document.status)) {
      return NextResponse.json({ error: "Only your own unapproved uploads can be withdrawn." }, { status: 403 });
    }
    const table = source === "portal" ? "worker_portal_documents" : "worker_submitted_documents";
    const existing = await auth.supabase.from(table).select(source === "portal" ? "file_url, storage_path" : "file_url")
      .eq("tenant_id", auth.applicant.tenant_id).eq("worker_id", auth.applicant.id).eq("id", id).maybeSingle();
    if (existing.error) throw existing.error;
    const stored = existing.data as unknown as { storage_path?: string; file_url?: string } | null;
    const storedFile = stored?.storage_path || stored?.file_url;
    if (!storedFile) return NextResponse.json({ error: "Document not found." }, { status: 404 });
    await removeStoredStorageFile(auth.supabase, storedFile);
    const removed = await auth.supabase.from(table).delete()
      .eq("tenant_id", auth.applicant.tenant_id).eq("worker_id", auth.applicant.id).eq("id", id);
    if (removed.error) throw removed.error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not withdraw document." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const form = await req.formData();
    const title = String(form.get("title") ?? "").trim();
    const documentType = String(form.get("documentType") ?? "other").trim() || "other";
    const requiredDocumentId = String(form.get("requiredDocumentId") ?? "").trim();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Document file is required." }, { status: 400 });
    }
    if (!requiredDocumentId && !title) return NextResponse.json({ error: "Document title is required." }, { status: 400 });
    if (requiredDocumentId) {
      const requirement = await auth.supabase.from("tenant_required_documents").select("id")
        .eq("tenant_id", auth.applicant.tenant_id).eq("id", requiredDocumentId).maybeSingle();
      if (requirement.error) throw requirement.error;
      if (!requirement.data) return NextResponse.json({ error: "Required document not found." }, { status: 404 });
    }

    const { storagePath, publicUrl } = await uploadApplicantPortalFile(
      auth.supabase,
      file,
      auth.applicant.id,
      requiredDocumentId ? `required/${requiredDocumentId}` : "other"
    );

    if (requiredDocumentId) {
      const upsertRes = await auth.supabase
        .from("worker_submitted_documents")
        .upsert(
          {
            worker_id: auth.applicant.id,
            tenant_id: auth.applicant.tenant_id,
            required_document_id: requiredDocumentId,
            file_url: publicUrl,
            original_file_name: file.name,
            file_type: file.type || null,
            file_size: file.size,
            status: "under_review",
            uploaded_at: new Date().toISOString(),
            uploaded_by_user_id: null,
            review_notes: null,
            reviewed_at: null,
            reviewed_by: null,
          },
          { onConflict: "worker_id,required_document_id" }
        )
        .select(
          "id, required_document_id, original_file_name, file_type, file_size, status, review_notes, uploaded_at, file_url"
        )
        .single();
      if (upsertRes.error) throw upsertRes.error;

      const requiredRes = await auth.supabase
        .from("tenant_required_documents")
        .select("title, description")
        .eq("id", requiredDocumentId)
        .eq("tenant_id", auth.applicant.tenant_id)
        .maybeSingle();

      return NextResponse.json({
        ok: true,
        document: serializeSubmittedDocument(
          upsertRes.data as SubmittedDocumentRow,
          (requiredRes.data?.title as string | undefined) ?? null,
          (requiredRes.data?.description as string | null | undefined) ?? null
        ),
      });
    }

    if (!title) {
      return NextResponse.json({ error: "Document title is required." }, { status: 400 });
    }

    const insertRes = await auth.supabase
      .from("worker_portal_documents")
      .insert({
        worker_id: auth.applicant.id,
        tenant_id: auth.applicant.tenant_id,
        title,
        document_type: documentType,
        file_url: publicUrl,
        storage_path: storagePath,
        original_file_name: file.name,
        file_type: file.type || null,
        file_size: file.size,
        status: "under_review",
      })
      .select(
        "id, title, document_type, original_file_name, file_type, file_size, status, review_notes, uploaded_at, storage_path"
      )
      .single();
    if (insertRes.error) throw insertRes.error;

    return NextResponse.json({
      ok: true,
      document: serializePortalDocument(insertRes.data as PortalDocumentRow),
    });
  } catch (err) {
    console.error("[applicant-portal/documents:post]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Could not upload document" },
      { status: 500 }
    );
  }
}
