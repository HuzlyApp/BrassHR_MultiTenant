"use client";

import { ListPaginationControls } from "@/app/admin_recruiter/components/ListPaginationControls";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, FileText, Eye, Upload } from "lucide-react";
import BrandedFileTypeIcon from "@/app/admin_recruiter/components/BrandedFileTypeIcon";
import { formatEastern } from "@/lib/datetime/eastern";
import { openApplicantPortalFile } from "./open-portal-file";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import toast from "react-hot-toast";
import { ApplicantLicensesTab } from "./ApplicantLicensesTab";
import { WorkerDocumentUploadDialog } from "./WorkerDocumentUploadDialog";
import { WORKER_BTN_GHOST_ICON, WORKER_BTN_PRIMARY_SM } from "./worker-portal-buttons";
import { WORKER_PORTAL_PAGE_PAD_CLASS, WORKER_SCHEDULE_CARD_CLASS, WORKER_SCHEDULE_TITLE_STYLE } from "./worker-schedule-typography";

const filters = ["Uploaded", "Pending", "All documents"] as const;
const PAGE_SIZE = 10;

type DocumentItem = {
  canWithdraw?: boolean;
  id: string;
  source: "portal" | "required";
  title: string;
  documentType: string;
  originalFileName: string | null;
  status: string;
  statusLabel: string;
  reviewNotes: string | null;
  uploadedAt: string;
  requiredDocumentId?: string;
  uploadedByName?: string;
  uploadedByRoleLabel?: string;
};

type MissingRequired = {
  id: string;
  title: string;
  description: string | null;
  isRequired: boolean;
};

type AgreementSection = {
  id: "w2" | "i9";
  title: string;
  kind: "esign" | "upload";
  hasFile: boolean;
  fileName: string;
  fileUrl: string | null;
  headerText: string;
  statusBadge: string | null;
  reviewStatus: string | null;
  reviewNotes: string | null;
  uploadRequested: boolean;
  requiredDocumentId: string | null;
  submittedDocumentId: string | null;
  statusLabel: string | null;
};

function ReviewStatusBadge({ label, status }: { label: string; status: string | null }) {
  const isSigned = status === "signed" || status === "approved" || label.trim().toLowerCase() === "signed";

  const tone = isSigned
    ? "border-transparent bg-[color:var(--brand-primary)] text-white"
    : status === "rejected"
      ? "border-red-200 bg-red-50 text-red-700"
      : status === "needs_revision"
        ? "border-[color:var(--brand-primary)] bg-white text-[color:var(--brand-primary)]"
        : "border-[#E5E7EB] bg-[#F8FAFC] text-[#64748B]";

  return (
    <span className={`inline-flex shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold ${tone}`}>
      {label}
    </span>
  );
}

function AgreementDocumentFileCard({ section }: { section: AgreementSection }) {
  if (!section.hasFile) {
    return (
      <div className="flex min-h-[50px] min-w-0 flex-1 items-center justify-between gap-3 rounded-[8px] border border-dashed border-[color:color-mix(in_srgb,var(--brand-primary)_30%,white)] bg-[#F8FAFC] px-3 py-2 max-w-[520px]">
        <span className="text-xs text-[#6B7280]">No Document</span>
        {section.uploadRequested ? <ReviewStatusBadge label="Upload needed" status="needs_revision" /> : null}
      </div>
    );
  }

  return (
    <div className="flex min-h-[50px] min-w-0 flex-1 items-center gap-2 rounded-[8px] border border-[color:color-mix(in_srgb,var(--brand-primary)_30%,white)] bg-[#F8FAFC] px-3 py-2 max-w-[520px]">
      <BrandedFileTypeIcon type="pdf" className="h-6 w-6 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold leading-4 text-[color:var(--brand-primary)]">
          {section.fileName}
        </div>
        {section.statusLabel ? (
          <div className="truncate text-xs text-[#6B7280]">{section.statusLabel}</div>
        ) : null}
      </div>
      {section.statusBadge ? (
        <ReviewStatusBadge
          label={section.statusBadge}
          status={
            section.statusBadge.trim().toLowerCase() === "signed" || section.reviewStatus === "approved"
              ? "signed"
              : section.reviewStatus
          }
        />
      ) : section.statusLabel ? (
        <ReviewStatusBadge label={section.statusLabel} status={section.reviewStatus} />
      ) : null}
    </div>
  );
}

function AgreementDocumentSection({
  section,
  index,
  uploading,
  onUpload,
  onView,
}: {
  section: AgreementSection;
  index: number;
  uploading: boolean;
  onUpload: (file: File) => void;
  onView: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const canUpload = section.uploadRequested || (section.reviewStatus === "rejected" && section.hasFile);
  const canView = Boolean(section.hasFile && section.fileUrl);

  return (
    <section className="rounded-md border border-[#D1D5DB]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
        <h3 className="text-[15px] font-semibold text-[#111827]">
          {index + 1}. {section.title}
        </h3>
        <span className="text-sm text-[#6B7280]">{section.headerText}</span>
      </div>

      {section.reviewNotes && section.uploadRequested ? (
        <div className="border-b border-[#E5E7EB] bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {section.reviewNotes}
        </div>
      ) : null}

      <div className="flex items-center gap-2 px-3 py-3 min-[480px]:gap-3 min-[480px]:px-4">
        <AgreementDocumentFileCard section={section} />

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={!canView}
            onClick={onView}
            className={`${WORKER_BTN_GHOST_ICON} shrink-0`}
            aria-label={`View ${section.title}`}
          >
            <Eye className="h-5 w-5" />
          </button>

          {canUpload ? (
            <>
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className={WORKER_BTN_PRIMARY_SM}
              >
                <Upload className="h-4 w-4" />
                {uploading ? "Uploading..." : section.hasFile ? "Upload again" : "Upload file"}
              </button>
              <input
                ref={inputRef}
                type="file"
                accept=".pdf,image/*"
                className="hidden"
                disabled={uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  onUpload(file);
                  event.target.value = "";
                }}
              />
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function FileIcon() {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--brand-primary)]/10 text-[color:var(--brand-primary)]">
      <FileText size={16} />
    </span>
  );
}

export function ApplicantDocumentsTab({ embedded = false }: { embedded?: boolean }) {
  const [filter, setFilter] = useState<(typeof filters)[number]>("Uploaded");
  const [page, setPage] = useState(1);
  const [uploadTarget, setUploadTarget] = useState<MissingRequired | "general" | null>(null);
  const { sessionReady, authHeaders } = useApplicantPortal();

  const [portalDocuments, setPortalDocuments] = useState<DocumentItem[]>([]);
  const [requiredDocuments, setRequiredDocuments] = useState<DocumentItem[]>([]);
  const [missingRequired, setMissingRequired] = useState<MissingRequired[]>([]);
  const [agreementSections, setAgreementSections] = useState<AgreementSection[]>([]);
  const [agreementUploadSection, setAgreementUploadSection] = useState<"w2" | "i9" | "">("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const loadDocuments = useCallback(async () => {
    const headers = await authHeaders();
    if (!headers) return;
    const res = await fetch("/api/applicant-portal/documents", { headers, cache: "no-store" });
    const payload = (await res.json().catch(() => ({}))) as {
      portalDocuments?: DocumentItem[];
      requiredDocuments?: DocumentItem[];
      missingRequired?: MissingRequired[];
      error?: string;
    };
    if (!res.ok) throw new Error(payload.error || "Could not load documents.");
    setPortalDocuments(payload.portalDocuments ?? []);
    setRequiredDocuments(payload.requiredDocuments ?? []);
    setMissingRequired(payload.missingRequired ?? []);
  }, [authHeaders]);

  const loadAgreementSections = useCallback(async () => {
    const headers = await authHeaders();
    if (!headers) return;
    const res = await fetch("/api/applicant-portal/agreement", { headers, cache: "no-store" });
    const payload = (await res.json().catch(() => ({}))) as {
      sections?: AgreementSection[];
      error?: string;
    };
    if (!res.ok) throw new Error(payload.error || "Could not load agreement");
    setAgreementSections(payload.sections ?? []);
  }, [authHeaders]);

  useEffect(() => {
    if (!sessionReady) return;

    let alive = true;
    setLoading(true);

    void (async () => {
      try {
        await Promise.all([loadDocuments(), loadAgreementSections()]);
      } catch (err) {
        if (alive) setPageError(err instanceof Error ? err.message : "Could not load documents.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadDocuments, loadAgreementSections, sessionReady]);

  async function openFile(item: DocumentItem) {
    const headers = await authHeaders();
    if (!headers) return;
    const error = await openApplicantPortalFile(headers, item.source, item.id);
    if (error) setDocumentsError(error);
  }

  async function handleAgreementUpload(section: AgreementSection, file: File) {
    setUploading(true);
    setAgreementUploadSection(section.id);
    setDocumentsError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");
      const form = new FormData();
      form.append("file", file);
      form.append("section", section.id);
      if (section.requiredDocumentId) {
        form.append("requiredDocumentId", section.requiredDocumentId);
      }
      const res = await fetch("/api/applicant-portal/agreement/upload", {
        method: "POST",
        headers,
        body: form,
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(payload.error || "Could not upload document.");
      await Promise.all([loadDocuments(), loadAgreementSections()]);
      setFilter("Uploaded");
      setPage(1);
    } catch (err) {
      setDocumentsError(err instanceof Error ? err.message : "Could not upload document.");
    } finally {
      setUploading(false);
      setAgreementUploadSection("");
    }
  }

  async function handleUpload(file: File) {
    const headers = await authHeaders();
    if (!headers) throw new Error("You need to sign in again.");
    const form = new FormData();
    if (uploadTarget && uploadTarget !== "general") form.append("requiredDocumentId", uploadTarget.id);
    else {
      form.append("title", file.name);
      form.append("documentType", "other");
    }
    form.append("file", file);
    const res = await fetch("/api/applicant-portal/documents", { method: "POST", headers, body: form });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || "Could not upload document.");
    }
    setFilter("Uploaded");
    setPage(1);
    toast.success("Document added");
    await loadDocuments().catch(() => setDocumentsError("Document added, but the list could not refresh."));
  }
  const teamDocuments = agreementSections.filter((section) => section.hasFile || section.uploadRequested);

  const requests = missingRequired.filter(
    (doc) => !teamDocuments.some((section) => section.requiredDocumentId === doc.id),
  );
  const otherDocuments = [...requiredDocuments, ...portalDocuments]
    .filter((doc) => {
      return !agreementSections.some((section) => section.submittedDocumentId === doc.id);
    })
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());

  const requestRows = requests.map((doc) => (
    <div key={"request-" + doc.id} className="flex items-center gap-3 px-5 py-3">
      <FileIcon />
      <span className="min-w-0 flex-1 break-words text-sm font-semibold">{doc.title}</span>
      <button className="py-2 text-sm text-[color:var(--brand-primary)]" onClick={() => setUploadTarget(doc)}>
        Upload
      </button>
    </div>
  ));
  const agreementRows = teamDocuments.map((section, index) =>
    section.uploadRequested || section.reviewStatus === "rejected" || !section.fileUrl ? (
      <div key={section.id} className="p-4">
        <AgreementDocumentSection
          key={section.id}
          section={section}
          index={index}
          uploading={uploading && agreementUploadSection === section.id}
          onUpload={(file) => void handleAgreementUpload(section, file)}
          onView={() => {
            if (!section.fileUrl) return;
            window.open(section.fileUrl, "_blank", "noopener,noreferrer");
          }}
        />
      </div>
    ) : (
      <div key={section.id} className="flex items-center gap-3 px-4 py-3">
        <FileIcon />
        <div className="min-w-0 flex-1 break-words">
          <p className="text-sm font-semibold">{section.title}</p>
          <p className="text-xs text-slate-500">
            Onboarding · {section.statusLabel || section.statusBadge || section.headerText}
          </p>
        </div>
        <a
          href={section.fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="py-2 text-sm text-[color:var(--brand-primary)] hover:underline"
        >
          View
        </a>
      </div>
    ),
  );
  const fileRows = otherDocuments.map((doc) => (
    <div key={doc.source + doc.id} className="flex items-center gap-3 px-5 py-3">
      <FileIcon />
      <div className="min-w-0 flex-1 break-words">
        <p className="text-sm font-semibold">{doc.title || doc.originalFileName}</p>
        <p className="text-xs text-slate-500">
          {doc.source === "required"
            ? "Onboarding"
            : doc.uploadedByRoleLabel === "Worker"
              ? "Uploaded by you"
              : "Uploaded"}{" "}
          · Added {formatEastern(doc.uploadedAt, { month: "short", day: "numeric", year: "numeric" })}
        </p>
      </div>
      <button
        type="button"
        className="py-2 text-sm text-[color:var(--brand-primary)] hover:underline"
        onClick={() => void openFile(doc)}
      >
        View
      </button>
    </div>
  ));
  const uploaded = [...fileRows];
  const pending = [...requestRows];
  teamDocuments.forEach((section, index) => {
    const needsUpload = section.uploadRequested || section.reviewStatus === "rejected";
    (needsUpload ? pending : uploaded).push(agreementRows[index]);
  });
  const groups = { Uploaded: uploaded, Pending: pending, "All documents": [...uploaded, ...pending] };
  const rows = groups[filter];
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(1, pageCount));
  return (
    <div className={(embedded ? "" : WORKER_PORTAL_PAGE_PAD_CLASS) + " worker-documents space-y-4"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-semibold" style={WORKER_SCHEDULE_TITLE_STYLE}>Documents</h1>
          <p className="mt-1 text-sm text-slate-500">
            Your files and credentials. Upload a replacement before something expires.
          </p>
        </div>
        <button
          onClick={() => setUploadTarget("general")}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium hover:text-[color:var(--brand-primary)]"
        >
          <ArrowUp size={16} />
          Upload a document
        </button>
      </header>
      {pageError && (
        <p role="alert" className="text-sm text-red-700">
          {pageError}
        </p>
      )}
      <ApplicantLicensesTab documentsView />
      <section className={WORKER_SCHEDULE_CARD_CLASS}>
        <header className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <h2 className="font-semibold">My documents</h2>
          <div
            role="group"
            aria-label="Filter my documents"
            className="worker-document-filters flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1"
          >
            {filters.map((name) => (
              <button
                type="button"
                key={name}
                aria-pressed={filter === name}
                onClick={() => {
                  setFilter(name);
                  setPage(1);
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-white aria-pressed:bg-[color:var(--brand-secondary)] aria-pressed:text-white"
              >
                <span>{name}</span>
                {!loading && <span className="tabular-nums">({groups[name].length})</span>}
              </button>
            ))}
          </div>
        </header>
        {documentsError && (
          <p role="alert" className="p-4 text-sm text-red-700">
            {documentsError}
          </p>
        )}
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {!rows.length && !documentsError && (
            <p className="p-4 text-sm text-slate-500">
              {loading
                ? "Loading documents…"
                : filter === "Uploaded"
                  ? "No uploaded documents yet."
                  : filter === "Pending"
                    ? "No pending documents."
                    : "No documents yet."}
            </p>
          )}
          {rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)}
        </div>
        {pageCount > 1 && (
          <nav
            aria-label="My documents pagination"
            className="flex justify-end border-t border-slate-100 p-3"
          >
            <ListPaginationControls
              className="flex-wrap justify-end !shrink"
              currentPage={currentPage}
              totalPages={pageCount}
              onPageChange={setPage}
            />
          </nav>
        )}
      </section>
      {uploadTarget && (
        <WorkerDocumentUploadDialog
          subtitle={uploadTarget === "general" ? undefined : uploadTarget.title}
          onUpload={handleUpload}
          onClose={() => setUploadTarget(null)}
        />
      )}
    </div>
  );
}
