"use client";

import { useMemo } from "react";
import { Download, Plus, Upload } from "lucide-react";
import BrandedDeleteIcon from "@/app/admin_recruiter/components/BrandedDeleteIcon";
import BrandedFileTypeIcon from "@/app/admin_recruiter/components/BrandedFileTypeIcon";
import { isPdfFile, pathOrUrlForExtension } from "@/lib/document-upload-helpers";
import type { ProfessionDocumentKind } from "@/lib/professions/profession-documents";
import { unifiedDocumentTypeLabel } from "@/lib/professions/profession-documents";
import { isProfessionDocumentExpired } from "@/lib/onboarding/profession-step-uploads";
import type { OnboardingStepType } from "@/lib/onboarding/types";
import { documentPreviewLink } from "@/lib/admin/document-access-link";

export type DocumentsFileRow = {
  key: string;
  id: string;
  title: string;
  url: string | null;
  filename: string;
  requiredDocumentId: string | null;
  submittedDocumentId: string | null;
  legacyDocumentKey: string | null;
  status: string | null;
  stepType: OnboardingStepType | null;
  stepKey: string | null;
  stepTitle: string;
  phase: "pre_hire" | "post_hire";
  isRequired: boolean;
  documentKind: ProfessionDocumentKind | null;
  hasExpiration: boolean;
  issuedDate: string | null;
  expiryDate: string | null;
  uploadedBy: string | null;
  files: Array<{
    id: string;
    url: string | null;
    filename: string;
    status: string | null;
    uploaded_by?: string | null;
  }>;
};

type FileIconType = "jpeg" | "pdf" | "docx";

function fileIconType(filename: string, url: string | null): FileIconType {
  if (isPdfFile(null, filename, url)) return "pdf";
  const path = pathOrUrlForExtension(filename || url || "");
  if (/\.(docx?|rtf)$/i.test(path)) return "docx";
  if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return "jpeg";
  return "pdf";
}

type DocumentLifecycleStatus = "Requested" | "Active" | "Expired";

function resolveDocumentLifecycleStatus(
  hasFile: boolean,
  expiryDate: string | null | undefined
): DocumentLifecycleStatus {
  if (!hasFile) return "Requested";
  if (isProfessionDocumentExpired(expiryDate)) return "Expired";
  return "Active";
}

function StatusBadge({ status }: { status: DocumentLifecycleStatus }) {
  if (status === "Requested") {
    return (
      <span className="inline-flex items-center rounded-md bg-[#F3F4F6] px-2.5 py-1 text-xs font-semibold text-[#6B7280]">
        Requested
      </span>
    );
  }
  if (status === "Expired") {
    return (
      <span className="inline-flex items-center rounded-md bg-[#FEE2E2] px-2.5 py-1 text-xs font-semibold text-[#B91C1C]">
        Expired
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-md bg-[#DCFCE7] px-2.5 py-1 text-xs font-semibold text-[#166534]">
      Active
    </span>
  );
}

function DocTypeTag({ label }: { label: string }) {
  const styles =
    label === "License"
      ? "bg-[#DBEAFE] text-[#1D4ED8]"
      : label === "Certification"
        ? "bg-[#EDE9FE] text-[#6D28D9]"
        : label === "Resume"
          ? "bg-[#E0F2FE] text-[#0369A1]"
          : "bg-[#F3F4F6] text-[#4B5563]";

  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-semibold ${styles}`}
    >
      {label}
    </span>
  );
}

function dash(value: string | null | undefined): string {
  const text = value?.trim();
  return text ? text : "—";
}

type CandidateDocumentsFilesTableProps = {
  rows: DocumentsFileRow[];
  uploadingKey: string | null;
  canManage: boolean;
  savingDocuments: boolean;
  dateDrafts: Record<string, { issuedDate: string; expiryDate: string }>;
  fileNameDrafts: Record<string, string>;
  onPatchDateDraft: (
    rowKey: string,
    patch: Partial<{ issuedDate: string; expiryDate: string }>
  ) => void;
  onOpenUpload: (row: DocumentsFileRow) => void;
  onDeleteFile?: (
    row: DocumentsFileRow,
    file: { id: string; filename: string; url: string | null }
  ) => void;
  onCommitFileName: (
    row: DocumentsFileRow,
    file: { id: string; filename: string },
    draftKey: string
  ) => void;
  onFileNameDraftChange: (draftKey: string, value: string) => void;
  onTopUploadClick: () => void;
  topUploadDisabled?: boolean;
};

type ResolvedDocRow = {
  row: DocumentsFileRow;
  documentType: string;
  lifecycleStatus: DocumentLifecycleStatus;
  primaryUrl: string | null;
  displayFilename: string | null;
  uploadedBy: string | null;
  primaryFile: {
    id: string;
    url: string | null;
    filename: string;
    status: string | null;
    uploaded_by?: string | null;
  } | null;
  canAddAnotherFile: boolean;
};

function resolveDocRow(
  row: DocumentsFileRow,
  dateDrafts: Record<string, { issuedDate: string; expiryDate: string }>
): ResolvedDocRow {
  const files =
    row.files.length > 0
      ? row.files
      : [
          {
            id: row.submittedDocumentId || row.id,
            url: row.url,
            filename: row.filename,
            status: row.status,
            uploaded_by: row.uploadedBy,
          },
        ];
  const expiryValue = dateDrafts[row.key]?.expiryDate ?? row.expiryDate ?? "";
  const primaryFile = files.find((file) => file.url) ?? null;
  const primaryUrl = primaryFile?.url ?? row.url;
  const displayFilename =
    primaryFile?.filename ||
    (row.filename && row.filename !== "—" ? row.filename : null) ||
    null;
  const uploadedBy =
    primaryFile?.uploaded_by ||
    files.find((file) => file.uploaded_by)?.uploaded_by ||
    row.uploadedBy ||
    null;
  const isResume = row.stepType === "resume_upload" || row.id === "resume";
  const documentType = unifiedDocumentTypeLabel(
    isResume ? "resume" : row.documentKind
  );
  const lifecycleStatus = resolveDocumentLifecycleStatus(
    Boolean(primaryUrl),
    expiryValue || row.expiryDate
  );
  const canAddAnotherFile =
    Boolean(primaryUrl) &&
    !isResume &&
    (row.files.length < 5 || !row.files.length);

  return {
    row,
    documentType,
    lifecycleStatus,
    primaryUrl,
    displayFilename,
    uploadedBy,
    primaryFile,
    canAddAnotherFile,
  };
}

function DocumentRowActions({
  resolved,
  uploadingKey,
  canManage,
  savingDocuments,
  onOpenUpload,
  onDeleteFile,
}: {
  resolved: ResolvedDocRow;
  uploadingKey: string | null;
  canManage: boolean;
  savingDocuments: boolean;
  onOpenUpload: (row: DocumentsFileRow) => void;
  onDeleteFile?: (
    row: DocumentsFileRow,
    file: { id: string; filename: string; url: string | null }
  ) => void;
}) {
  const { row, primaryUrl, displayFilename, primaryFile, canAddAnotherFile } = resolved;

  return (
    <div className="flex shrink-0 items-center justify-end gap-1.5">
      {canAddAnotherFile ? (
        <button
          type="button"
          disabled={uploadingKey === row.key}
          onClick={() => onOpenUpload(row)}
          className="inline-flex h-8 items-center rounded-md px-2 text-xs font-semibold text-[color:var(--brand-primary)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)] disabled:opacity-50"
        >
          {uploadingKey === row.key ? "Uploading…" : "+ Add file"}
        </button>
      ) : null}
      {canManage && primaryUrl && onDeleteFile && primaryFile?.url ? (
        <button
          type="button"
          disabled={savingDocuments || uploadingKey === row.key}
          onClick={() => onDeleteFile(row, primaryFile)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#94A3B8] transition hover:bg-[#F8FAFC] hover:text-[#64748B] disabled:opacity-40"
          aria-label={`Delete ${displayFilename || row.title}`}
        >
          <BrandedDeleteIcon className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

function DocumentMobileCard({
  resolved,
  uploadingKey,
  canManage,
  savingDocuments,
  onOpenUpload,
  onDeleteFile,
}: {
  resolved: ResolvedDocRow;
  uploadingKey: string | null;
  canManage: boolean;
  savingDocuments: boolean;
  onOpenUpload: (row: DocumentsFileRow) => void;
  onDeleteFile?: (
    row: DocumentsFileRow,
    file: { id: string; filename: string; url: string | null }
  ) => void;
}) {
  const { row, documentType, lifecycleStatus, primaryUrl, displayFilename, uploadedBy } =
    resolved;

  return (
    <article className="box-border w-full min-w-0 max-w-full rounded-xl border border-[#E5E7EB] bg-white p-3.5">
      <div className="flex w-full min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <DocTypeTag label={documentType} />
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                row.isRequired
                  ? "bg-[#FEF3C7] text-[#92400E]"
                  : "bg-[#F3F4F6] text-[#4B5563]"
              }`}
            >
              {row.isRequired ? "Required" : "Optional"}
            </span>
          </div>
          <h4 className="break-words text-sm font-semibold text-[#111827]">{row.title}</h4>
          <StatusBadge status={lifecycleStatus} />
        </div>
        <DocumentRowActions
          resolved={resolved}
          uploadingKey={uploadingKey}
          canManage={canManage}
          savingDocuments={savingDocuments}
          onOpenUpload={onOpenUpload}
          onDeleteFile={onDeleteFile}
        />
      </div>

      <div className="mt-3 w-full min-w-0 space-y-2 border-t border-[#F1F5F9] pt-3">
        {primaryUrl && displayFilename ? (
          <div className="flex w-full min-w-0 items-center gap-2.5">
            <BrandedFileTypeIcon
              type={fileIconType(displayFilename, primaryUrl)}
              className="h-7 w-7 shrink-0"
            />
            <button
              type="button"
              onClick={() => window.open(documentPreviewLink(primaryUrl), "_blank", "noopener,noreferrer")}
              className="min-w-0 flex-1 break-all text-left text-sm font-semibold text-[color:var(--brand-primary)] hover:underline"
            >
              {displayFilename}
            </button>
          </div>
        ) : (
          <span className="text-sm text-[#9CA3AF]">No file uploaded</span>
        )}

        <p className="text-xs text-[#64748B]">
          Uploaded by:{" "}
          <span className="font-medium text-[#374151]">
            {primaryUrl ? dash(uploadedBy) : "—"}
          </span>
        </p>

        <div className="pt-1">
          {primaryUrl ? (
            <a
              href={primaryUrl}
              download={displayFilename || undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[color:var(--brand-primary)] bg-white text-sm font-semibold text-[color:var(--brand-primary)] underline-offset-2 transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Download
            </a>
          ) : (
            <button
              type="button"
              disabled={uploadingKey === row.key}
              onClick={() => onOpenUpload(row)}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-[color:var(--brand-primary)] bg-white px-3 text-sm font-semibold text-[color:var(--brand-primary)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden />
              {uploadingKey === row.key ? "Uploading…" : "Upload"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function DocumentRows({
  rows,
  uploadingKey,
  canManage,
  savingDocuments,
  dateDrafts,
  onOpenUpload,
  onDeleteFile,
}: Omit<
  CandidateDocumentsFilesTableProps,
  | "onTopUploadClick"
  | "topUploadDisabled"
  | "fileNameDrafts"
  | "onCommitFileName"
  | "onFileNameDraftChange"
  | "onPatchDateDraft"
> & {
  dateDrafts: Record<string, { issuedDate: string; expiryDate: string }>;
}) {
  if (rows.length === 0) {
    return (
      <tr>
        <td colSpan={7} className="px-4 py-8 text-center text-sm text-[#6B7280]">
          No documents in this section yet.
        </td>
      </tr>
    );
  }

  return (
    <>
      {rows.map((row) => {
        const resolved = resolveDocRow(row, dateDrafts);
        const {
          documentType,
          lifecycleStatus,
          primaryUrl,
          displayFilename,
          uploadedBy,
        } = resolved;

        return (
          <tr key={row.key} className="border-b border-[#F3F4F6] last:border-b-0">
            <td className="px-4 py-3.5">
              <DocTypeTag label={documentType} />
            </td>
            <td className="px-4 py-3.5 text-sm font-medium text-[#111827]">
              <div className="flex flex-wrap items-center gap-2">
                <span>{row.title}</span>
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    row.isRequired
                      ? "bg-[#FEF3C7] text-[#92400E]"
                      : "bg-[#F3F4F6] text-[#4B5563]"
                  }`}
                >
                  {row.isRequired ? "Required" : "Optional"}
                </span>
              </div>
            </td>
            <td className="px-4 py-3.5">
              {primaryUrl && displayFilename ? (
                <div className="flex min-w-0 items-center gap-2.5">
                  <BrandedFileTypeIcon
                    type={fileIconType(displayFilename, primaryUrl)}
                    className="h-7 w-7 shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      window.open(documentPreviewLink(primaryUrl), "_blank", "noopener,noreferrer")
                    }
                    className="max-w-[240px] truncate text-left text-sm font-semibold text-[color:var(--brand-primary)] hover:underline"
                  >
                    {displayFilename}
                  </button>
                </div>
              ) : (
                <span className="text-sm text-[#9CA3AF]">No file uploaded</span>
              )}
            </td>
            <td className="px-4 py-3.5 text-sm text-[#374151]">
              {primaryUrl ? dash(uploadedBy) : "—"}
            </td>
            <td className="px-4 py-3.5">
              <StatusBadge status={lifecycleStatus} />
            </td>
            <td className="px-4 py-3.5 text-sm">
              {primaryUrl ? (
                <a
                  href={primaryUrl}
                  download={displayFilename || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-[color:var(--brand-primary)] underline-offset-2 transition hover:underline"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  Download
                </a>
              ) : (
                <button
                  type="button"
                  disabled={uploadingKey === row.key}
                  onClick={() => onOpenUpload(row)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[color:var(--brand-primary)] bg-white px-3 text-xs font-semibold text-[color:var(--brand-primary)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden />
                  {uploadingKey === row.key ? "Uploading…" : "Upload"}
                </button>
              )}
            </td>
            <td className="px-4 py-3.5">
              <DocumentRowActions
                resolved={resolved}
                uploadingKey={uploadingKey}
                canManage={canManage}
                savingDocuments={savingDocuments}
                onOpenUpload={onOpenUpload}
                onDeleteFile={onDeleteFile}
              />
            </td>
          </tr>
        );
      })}
    </>
  );
}

function DocumentSection({
  title,
  rows,
  uploadingKey,
  canManage,
  savingDocuments,
  dateDrafts,
  onOpenUpload,
  onDeleteFile,
}: {
  title: string;
  rows: DocumentsFileRow[];
  uploadingKey: string | null;
  canManage: boolean;
  savingDocuments: boolean;
  dateDrafts: Record<string, { issuedDate: string; expiryDate: string }>;
  onOpenUpload: (row: DocumentsFileRow) => void;
  onDeleteFile?: (
    row: DocumentsFileRow,
    file: { id: string; filename: string; url: string | null }
  ) => void;
}) {
  const resolvedRows = rows.map((row) => resolveDocRow(row, dateDrafts));

  return (
    <section className="w-full min-w-0 max-w-full space-y-3">
      <h4 className="text-sm font-semibold text-[#111827]">{title}</h4>

      {/* Mobile / narrow: stacked full-width cards (desktop table unchanged below lg) */}
      <div className="flex w-full min-w-0 flex-col gap-3 lg:hidden">
        {resolvedRows.length === 0 ? (
          <div className="w-full rounded-xl border border-[#E5E7EB] bg-white px-4 py-8 text-center text-sm text-[#6B7280]">
            No documents in this section yet.
          </div>
        ) : (
          resolvedRows.map((resolved) => (
            <DocumentMobileCard
              key={resolved.row.key}
              resolved={resolved}
              uploadingKey={uploadingKey}
              canManage={canManage}
              savingDocuments={savingDocuments}
              onOpenUpload={onOpenUpload}
              onDeleteFile={onDeleteFile}
            />
          ))
        )}
      </div>

      {/* Desktop table — lg+ only so it never leaves empty right space on phones */}
      <div className="hidden w-full min-w-0 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white lg:block">
        <div className="w-full min-w-0 overflow-x-auto overscroll-x-contain">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC]">
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Doc type
                </th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Doc name
                </th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  File name
                </th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Uploaded by
                </th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Status
                </th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  Upload / Download
                </th>
                <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <DocumentRows
                rows={rows}
                uploadingKey={uploadingKey}
                canManage={canManage}
                savingDocuments={savingDocuments}
                dateDrafts={dateDrafts}
                onOpenUpload={onOpenUpload}
                onDeleteFile={onDeleteFile}
              />
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export default function CandidateDocumentsFilesTable({
  rows,
  uploadingKey,
  canManage,
  savingDocuments,
  dateDrafts,
  onOpenUpload,
  onDeleteFile,
  onTopUploadClick,
  topUploadDisabled,
}: CandidateDocumentsFilesTableProps) {
  const preHireRows = useMemo(
    () => rows.filter((row) => row.phase !== "post_hire"),
    [rows]
  );
  const postHireRows = useMemo(
    () => rows.filter((row) => row.phase === "post_hire"),
    [rows]
  );

  return (
    <div className="w-full min-w-0 max-w-full space-y-6 overflow-x-hidden sm:space-y-8">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3 sm:mb-3">
        <h3 className="text-lg font-semibold text-[#111827]">Documents</h3>
        <button
          type="button"
          disabled={topUploadDisabled}
          onClick={onTopUploadClick}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[color:var(--brand-primary)] bg-white px-3.5 text-sm font-semibold text-[color:var(--brand-primary)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add document
        </button>
      </div>

      {(
        [
          { title: "Pre-Hire", rows: preHireRows },
          { title: "Post-Hire", rows: postHireRows },
        ] as const
      ).map((section) => (
        <DocumentSection
          key={section.title}
          title={section.title}
          rows={section.rows}
          uploadingKey={uploadingKey}
          canManage={canManage}
          savingDocuments={savingDocuments}
          dateDrafts={dateDrafts}
          onOpenUpload={onOpenUpload}
          onDeleteFile={onDeleteFile}
        />
      ))}
    </div>
  );
}
