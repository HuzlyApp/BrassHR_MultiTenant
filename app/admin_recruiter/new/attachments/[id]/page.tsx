"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { useCandidateDetailChromeActive } from "../../../components/CandidateDetailChrome";
import DetailedCandidateHeader from "../../../components/DetailedCandidateHeader";
import DetailedTabs from "../../../components/DetailedTabs";
import CandidateDetailLoader from "../../../components/CandidateDetailLoader";
import {
  fetchStaffDetailJson,
  invalidateStaffDetailCache,
  workerProfileApiUrl,
} from "@/lib/admin/staff-detail-fetch-cache";
import CandidateDocumentsFilesTable, {
  type DocumentsFileRow,
} from "../../../components/CandidateDocumentsFilesTable";
import AddDocumentModal, {
  isSensitiveDocumentFormKind,
  sensitiveDocumentFieldAlias,
  type DocumentFormValues,
} from "../../../components/AddDocumentModal";
import { BulkDeleteConfirmModal } from "../../../components/BulkDeleteConfirmModal";
import type { ProfessionDocumentKind } from "@/lib/professions/profession-documents";
import { unifiedDocumentTypeSortOrder } from "@/lib/professions/profession-documents";
import { documentAccessLink } from "@/lib/admin/document-access-link";
import type { OnboardingStepType } from "@/lib/onboarding/types";

type WorkerProfile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email?: string | null;
  job_role: string | null;
  status_label?: string;
  profile_photo_url?: string | null;
};

type AttachmentRequirement = {
  id: string;
  title: string;
  url: string | null;
  filename: string;
  required_document_id?: string | null;
  submitted_document_id?: string | null;
  legacy_document_key?: string | null;
  status?: string | null;
  step_type?: OnboardingStepType;
  step_key?: string;
  phase?: "pre_hire" | "post_hire";
  step_title?: string;
  is_required?: boolean;
  document_kind?: ProfessionDocumentKind | null;
  has_expiration?: boolean;
  issued_date?: string | null;
  expiry_date?: string | null;
  uploaded_by?: string | null;
  files?: Array<{
    id: string;
    url: string | null;
    filename: string;
    status: string | null;
    uploaded_by?: string | null;
  }>;
};

type WorkerProfileResponse = {
  worker: WorkerProfile;
  attachment_requirements?: AttachmentRequirement[];
};

type SettingsDocument = {
  id: string;
  name: string;
  documentKind: ProfessionDocumentKind;
  isRequired: boolean;
  hasExpiration: boolean;
};

type SettingsProfession = {
  id: string;
  name: string;
  documents: SettingsDocument[];
};

type SettingsCatalog = {
  canManage: boolean;
  workerProfessionId: string | null;
  savedProfessionId: string | null;
  professions: SettingsProfession[];
};

type AttachmentRow = DocumentsFileRow;

function attachmentRowKey(
  row: Omit<AttachmentRow, "key">,
  index: number
): string {
  if (row.requiredDocumentId) return `req-${row.requiredDocumentId}`;
  if (row.stepKey) return `step-${row.stepKey}`;
  return `${row.id}-${index}`;
}

function isResumeAttachmentRow(row: Pick<AttachmentRow, "id" | "stepType">): boolean {
  return row.stepType === "resume_upload" || row.id === "resume";
}

export default function NewApplicantAttachmentsFilledPage() {
  const params = useParams<{ id: string }>();
  const applicantId = params?.id;
  const chromeActive = useCandidateDetailChromeActive();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<WorkerProfileResponse | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pendingUploadRow, setPendingUploadRow] = useState<AttachmentRow | null>(null);
  const [settings, setSettings] = useState<SettingsCatalog | null>(null);
  const [professionId, setProfessionId] = useState("");
  const [fileNameDrafts, setFileNameDrafts] = useState<Record<string, string>>({});
  const [dateDrafts, setDateDrafts] = useState<
    Record<string, { issuedDate: string; expiryDate: string }>
  >({});
  const [savingDocuments, setSavingDocuments] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalError, setAddModalError] = useState<string | null>(null);
  const [addingDocument, setAddingDocument] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    row: AttachmentRow;
    file: { id: string; filename: string; url: string | null };
  } | null>(null);
  const [deletingDocument, setDeletingDocument] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchApplicant = useCallback(async (quiet = false) => {
    if (!applicantId) return;
    if (!quiet) setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchStaffDetailJson<WorkerProfileResponse & { error?: string }>(
        workerProfileApiUrl(applicantId),
        quiet ? { bust: true } : undefined
      );
      if (!result.ok) {
        throw new Error(result.payload.error || `Failed to load profile (${result.status})`);
      }
      setProfile(result.payload);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("Failed to fetch applicant for attachments:", msg, e);
      setLoadError(msg);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [applicantId]);

  const loadSettings = useCallback(async () => {
    if (!applicantId) return;
    const response = await fetch(
      `/api/admin/profession-documents?workerId=${encodeURIComponent(applicantId)}`
    );
    const payload = (await response.json()) as SettingsCatalog & { error?: string };
    if (!response.ok) throw new Error(payload.error || "Could not load document settings");
    setSettings(payload);
    setProfessionId(payload.savedProfessionId || payload.workerProfessionId || "");
  }, [applicantId]);

  useEffect(() => {
    void fetchApplicant();
    void loadSettings().catch((error: unknown) => {
      setUploadError(error instanceof Error ? error.message : "Could not load document settings");
    });
  }, [fetchApplicant, loadSettings]);

  const professionLocked = Boolean(
    settings?.savedProfessionId || settings?.workerProfessionId
  );
  const selectedProfession =
    settings?.professions.find((profession) => profession.id === professionId) ?? null;
  const professionOptions = (settings?.professions ?? [])
    .map((profession) => profession.name)
    .filter(Boolean);
  const professionName = selectedProfession?.name?.trim() || "";

  function setProfessionByName(name: string) {
    if (professionLocked) return;
    const match =
      settings?.professions.find((profession) => profession.name === name) ?? null;
    setProfessionId(match?.id ?? "");
    setUploadError(null);
    setAddModalError(null);
  }

  async function commitFileName(
    row: AttachmentRow,
    file: { id: string; filename: string },
    draftKey: string
  ) {
    if (!applicantId) return;
    const fileName = (fileNameDrafts[draftKey] ?? file.filename).trim();
    if (!fileName || fileName === file.filename || fileName === "—") return;
    setSavingDocuments(true);
    setUploadError(null);
    try {
      const response = await fetch("/api/admin/profession-documents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: applicantId,
          fileName,
          professionUploadId: file.id.startsWith("legacy") ? undefined : file.id,
          professionDocumentId: row.requiredDocumentId,
          submittedDocumentId: row.submittedDocumentId,
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not rename file");
      await fetchApplicant(true);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Could not rename file");
    } finally {
      setSavingDocuments(false);
    }
  }

  function requestDeleteDocumentFile(
    row: AttachmentRow,
    file: { id: string; filename: string; url: string | null }
  ) {
    if (!file.id) return;
    setDeleteError(null);
    setPendingDelete({ row, file });
  }

  async function confirmDeleteDocumentFile() {
    if (!applicantId || !pendingDelete?.file.id) return;
    const { row, file } = pendingDelete;
    setDeletingDocument(true);
    setDeleteError(null);
    setUploadError(null);
    try {
      const response = await fetch("/api/admin/profession-documents", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId: applicantId,
          professionUploadId: file.id.startsWith("legacy") ? undefined : file.id,
          submittedDocumentId: row.submittedDocumentId,
        }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not delete file");
      setPendingDelete(null);
      await fetchApplicant(true);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete file");
    } finally {
      setDeletingDocument(false);
    }
  }

  function rowNeedsExpiration(row: AttachmentRow): boolean {
    if (row.hasExpiration) return true;
    return (
      selectedProfession?.documents.find((document) => document.id === row.requiredDocumentId)
        ?.hasExpiration === true
    );
  }

  function patchDateDraft(rowKey: string, patch: Partial<{ issuedDate: string; expiryDate: string }>) {
    setDateDrafts((current) => ({
      ...current,
      [rowKey]: {
        issuedDate: patch.issuedDate ?? current[rowKey]?.issuedDate ?? "",
        expiryDate: patch.expiryDate ?? current[rowKey]?.expiryDate ?? "",
      },
    }));
  }

  const openUploadPicker = (row: AttachmentRow) => {
    setUploadError(null);
    if (rowNeedsExpiration(row)) {
      const dates = dateDrafts[row.key] ?? {
        issuedDate: row.issuedDate ?? "",
        expiryDate: row.expiryDate ?? "",
      };
      if (!dates.issuedDate.trim() || !dates.expiryDate.trim()) {
        setUploadError(`Add issued and expiry dates for ${row.title} before uploading.`);
        return;
      }
      if (dates.expiryDate < dates.issuedDate) {
        setUploadError(`Expiry date for ${row.title} must be on or after the issued date.`);
        return;
      }
    }
    setPendingUploadRow(row);
    const input = fileInputRef.current;
    if (input) {
      const settingsDoc = selectedProfession?.documents.find(
        (document) => document.id === row.requiredDocumentId
      );
      input.multiple = Boolean(settingsDoc) && !isResumeAttachmentRow(row);
    }
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (fileList: FileList | null) => {
    const row = pendingUploadRow;
    setPendingUploadRow(null);
    const files = Array.from(fileList ?? []);
    if (!files.length || !row || !applicantId) return;

    const dates = dateDrafts[row.key] ?? {
      issuedDate: row.issuedDate ?? "",
      expiryDate: row.expiryDate ?? "",
    };
    const issuedDate = dates.issuedDate.trim();
    const expiryDate = dates.expiryDate.trim();
    if (rowNeedsExpiration(row) && (!issuedDate || !expiryDate)) {
      setUploadError(`Add issued and expiry dates for ${row.title} before uploading.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setUploadingId(row.key);
    setUploadError(null);

    try {
      for (const file of files.slice(0, 5)) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("workerId", applicantId);
        fd.append("documentTitle", row.title);

        if (isResumeAttachmentRow(row)) {
          fd.append("attachmentKind", "resume");
        } else if (row.requiredDocumentId) {
          fd.append("requiredDocumentId", row.requiredDocumentId);
        } else {
          throw new Error(`Upload is not configured for "${row.title}".`);
        }
        if (issuedDate) fd.append("issuedDate", issuedDate);
        if (expiryDate) fd.append("expiryDate", expiryDate);

        const res = await fetch("/api/admin/worker-attachment-upload", {
          method: "POST",
          body: fd,
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(json.error || "Upload failed");
        }
      }

      await fetchApplicant();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Upload failed";
      setUploadError(msg);
    } finally {
      setUploadingId(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
        fileInputRef.current.multiple = false;
      }
    }
  };

  const applicant = profile?.worker ?? null;

  const attachmentRows: AttachmentRow[] = useMemo(() => {
    if (!profile) return [];
    // Unified Documents view: Resume → License → Certification → Other.
    const fromConfig = profile.attachment_requirements ?? [];
    return fromConfig
      .map((row, index) => {
        const settingsDoc = selectedProfession?.documents.find(
          (document) => document.id === row.required_document_id
        );
        const mapped = {
          id: row.id,
          title: row.title,
          url: row.url,
          filename: row.filename?.trim() ? row.filename : "—",
          requiredDocumentId: row.required_document_id ?? null,
          submittedDocumentId: row.submitted_document_id ?? null,
          legacyDocumentKey: row.legacy_document_key ?? null,
          status: row.status ?? null,
          stepType: row.step_type ?? null,
          stepKey: row.step_key ?? null,
          phase: row.phase ?? "pre_hire",
          stepTitle: row.step_title ?? row.title,
          isRequired: row.is_required !== false,
          documentKind: row.document_kind ?? null,
          hasExpiration: row.has_expiration === true || settingsDoc?.hasExpiration === true,
          issuedDate: row.issued_date ?? null,
          expiryDate: row.expiry_date ?? null,
          uploadedBy: row.uploaded_by ?? null,
          files:
            row.files && row.files.length
              ? row.files
              : row.url
                ? [
                    {
                      id: row.submitted_document_id || row.id,
                      url: row.url,
                      filename: row.filename?.trim() ? row.filename : "—",
                      status: row.status ?? null,
                      uploaded_by: row.uploaded_by ?? null,
                    },
                  ]
                : [],
        };
        return {
          ...mapped,
          key: attachmentRowKey(mapped, index),
          url: documentAccessLink(applicantId, mapped, mapped.files[0] ?? { id: mapped.submittedDocumentId || mapped.id, url: mapped.url }),
          files: mapped.files.map(file => ({ ...file, url: documentAccessLink(applicantId, mapped, file) })),
        };
      })
      .sort((a, b) => {
        const aIsResume = a.stepType === "resume_upload" || a.id === "resume";
        const bIsResume = b.stepType === "resume_upload" || b.id === "resume";
        const byType =
          unifiedDocumentTypeSortOrder(aIsResume ? "resume" : a.documentKind) -
          unifiedDocumentTypeSortOrder(bIsResume ? "resume" : b.documentKind);
        if (byType !== 0) return byType;
        return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      });
  }, [applicantId, profile, selectedProfession]);

  useEffect(() => {
    setDateDrafts((current) => {
      const next = { ...current };
      for (const row of attachmentRows) {
        if (!row.hasExpiration) continue;
        if (next[row.key]?.issuedDate || next[row.key]?.expiryDate) continue;
        if (!row.issuedDate && !row.expiryDate) continue;
        next[row.key] = {
          issuedDate: row.issuedDate ?? "",
          expiryDate: row.expiryDate ?? "",
        };
      }
      return next;
    });
  }, [attachmentRows]);

  /**
   * Inserts (or refreshes) a row for a newly uploaded profession document
   * immediately using data we already have client-side, so the new document
   * shows up in the table right away instead of waiting on the follow-up
   * fetchApplicant()/loadSettings() round trip (BUG-468). The background
   * refetch still runs afterward and reconciles this with the server copy.
   */
  function applyOptimisticDocumentUpload(requiredDocumentId: string, values: DocumentFormValues) {
    if (!values.file) return;
    const previewUrl = URL.createObjectURL(values.file);
    const fileName = values.file.name;
    setProfile((current) => {
      if (!current) return current;
      const existing = current.attachment_requirements ?? [];
      const idx = existing.findIndex((row) => row.required_document_id === requiredDocumentId);
      const optimisticRow: AttachmentRequirement = {
        ...(idx >= 0 ? existing[idx] : {}),
        id: idx >= 0 ? existing[idx].id : requiredDocumentId,
        title: values.name,
        url: previewUrl,
        filename: fileName,
        required_document_id: requiredDocumentId,
        status: "submitted",
        phase: idx >= 0 ? existing[idx].phase : "pre_hire",
        step_title: values.name,
        is_required: values.isRequired,
        document_kind:
          values.documentKind === "license" ||
          values.documentKind === "certificate" ||
          values.documentKind === "other"
            ? values.documentKind
            : null,
        has_expiration: values.hasExpiration,
        issued_date: values.hasExpiration ? values.issuedDate || null : null,
        expiry_date: values.hasExpiration ? values.expiryDate || null : null,
        files: [
          {
            id: `optimistic-${requiredDocumentId}`,
            url: previewUrl,
            filename: fileName,
            status: "submitted",
          },
        ],
      };
      const nextRequirements =
        idx >= 0
          ? existing.map((row, i) => (i === idx ? optimisticRow : row))
          : [...existing, optimisticRow];
      return { ...current, attachment_requirements: nextRequirements };
    });
  }

  /** Same optimistic-row idea as above, but for the singleton resume upload. */
  function applyOptimisticResumeUpload(file: File) {
    const previewUrl = URL.createObjectURL(file);
    setProfile((current) => {
      if (!current) return current;
      const existing = current.attachment_requirements ?? [];
      const idx = existing.findIndex((row) => isResumeAttachmentRow({ id: row.id, stepType: row.step_type ?? null }));
      if (idx < 0) return current;
      const nextRequirements = existing.map((row, i) =>
        i === idx
          ? {
              ...row,
              url: previewUrl,
              filename: file.name,
              status: "submitted",
              files: [{ id: "optimistic-resume", url: previewUrl, filename: file.name, status: "submitted" }],
            }
          : row
      );
      return { ...current, attachment_requirements: nextRequirements };
    });
  }

  const openTopUploadPicker = () => {
    if (!settings?.canManage) {
      setUploadError("Only an administrator can add documents.");
      return;
    }
    setAddModalError(null);
    setAddModalOpen(true);
  };

  async function handleAddDocument(values: DocumentFormValues) {
    if (!applicantId) return;
    if (!settings?.canManage) {
      setAddModalError("Only an administrator can add documents.");
      return;
    }
    if (!values.file) {
      setAddModalError("Choose a file to upload.");
      return;
    }

    setAddingDocument(true);
    setAddModalError(null);
    setUploadError(null);
    try {
      // Resume / identity docs are worker attachments, not profession document kinds.
      if (values.documentKind === "resume" || isSensitiveDocumentFormKind(values.documentKind)) {
        const fd = new FormData();
        fd.append("file", values.file);
        fd.append("workerId", applicantId);
        fd.append("documentTitle", values.name.trim() || values.documentKind);
        if (values.documentKind === "resume") {
          fd.append("attachmentKind", "resume");
        } else {
          fd.append("documentField", sensitiveDocumentFieldAlias(values.documentKind));
        }

        const uploadRes = await fetch("/api/admin/worker-attachment-upload", {
          method: "POST",
          body: fd,
        });
        const uploadJson = (await uploadRes.json().catch(() => ({}))) as { error?: string };
        if (!uploadRes.ok) throw new Error(uploadJson.error || "Upload failed");

        setAddModalOpen(false);
        setAddingDocument(false);
        toast.success(
          values.documentKind === "resume" ? "Resume uploaded" : `"${values.name}" uploaded`
        );
        if (values.documentKind === "resume") applyOptimisticResumeUpload(values.file);
        invalidateStaffDetailCache(workerProfileApiUrl(applicantId));
        await fetchApplicant(true);
        return;
      }

      if (!professionId) {
        setAddModalError("Select a profession before adding a document.");
        return;
      }

      const currentDocs = selectedProfession?.documents ?? [];
      const existingSameName = currentDocs.find(
        (document) => document.name.trim().toLowerCase() === values.name.trim().toLowerCase()
      );
      const documentsPayload = existingSameName
        ? currentDocs.map((document) => ({
            ...(document.id ? { id: document.id } : {}),
            name: document.name,
            documentKind:
              document.id === existingSameName.id
                ? (values.documentKind as ProfessionDocumentKind)
                : document.documentKind,
            isRequired:
              document.id === existingSameName.id ? values.isRequired : document.isRequired,
            hasExpiration:
              document.id === existingSameName.id ? values.hasExpiration : document.hasExpiration,
          }))
        : [
            ...currentDocs.map((document) => ({
              ...(document.id ? { id: document.id } : {}),
              name: document.name,
              documentKind: document.documentKind,
              isRequired: document.isRequired,
              hasExpiration: document.hasExpiration,
            })),
            {
              name: values.name,
              documentKind: values.documentKind as ProfessionDocumentKind,
              isRequired: values.isRequired,
              hasExpiration: values.hasExpiration,
            },
          ];

      const response = await fetch("/api/admin/profession-documents", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          professionId,
          workerId: applicantId,
          documents: documentsPayload,
        }),
      });
      const payload = (await response.json()) as {
        error?: string;
        documents?: SettingsDocument[];
        professionId?: string;
      };
      if (!response.ok) throw new Error(payload.error || "Could not save document settings");

      const createdNewSlot = !existingSameName;
      const effectiveProfessionId = payload.professionId || professionId;

      if (payload.professionId) {
        setProfessionId(payload.professionId);
        setSettings((current) =>
          current
            ? {
                ...current,
                savedProfessionId: payload.professionId ?? current.savedProfessionId,
                professions: current.professions.map((profession) =>
                  profession.id === (payload.professionId || professionId)
                    ? { ...profession, documents: payload.documents ?? profession.documents }
                    : profession
                ),
              }
            : current
        );
      } else if (payload.documents) {
        setSettings((current) =>
          current
            ? {
                ...current,
                professions: current.professions.map((profession) =>
                  profession.id === professionId
                    ? { ...profession, documents: payload.documents ?? profession.documents }
                    : profession
                ),
              }
            : current
        );
      }

      const savedDocs = payload.documents ?? [];
      const match =
        savedDocs.find(
          (document) =>
            document.name.trim().toLowerCase() === values.name.trim().toLowerCase() &&
            document.documentKind === values.documentKind
        ) ?? null;
      if (!match?.id) {
        throw new Error("Document was saved but could not be uploaded yet. Try Upload on the new row.");
      }

      const fd = new FormData();
      fd.append("file", values.file);
      fd.append("workerId", applicantId);
      fd.append("documentTitle", values.name);
      fd.append("requiredDocumentId", match.id);
      if (values.hasExpiration && values.issuedDate) {
        fd.append("issuedDate", values.issuedDate);
      }
      if (values.hasExpiration && values.expiryDate) {
        fd.append("expiryDate", values.expiryDate);
      }

      const uploadRes = await fetch("/api/admin/worker-attachment-upload", {
        method: "POST",
        body: fd,
      });
      const uploadJson = (await uploadRes.json().catch(() => ({}))) as { error?: string };
      if (!uploadRes.ok) {
        if (createdNewSlot) {
          await fetch("/api/admin/profession-documents", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              professionId: effectiveProfessionId,
              workerId: applicantId,
              documents: currentDocs.map((document) => ({
                ...(document.id ? { id: document.id } : {}),
                name: document.name,
                documentKind: document.documentKind,
                isRequired: document.isRequired,
                hasExpiration: document.hasExpiration,
              })),
            }),
          }).catch(() => undefined);
          await loadSettings().catch(() => undefined);
        }
        throw new Error(uploadJson.error || "Upload failed");
      }

      setAddModalOpen(false);
      setAddingDocument(false);
      toast.success(`"${values.name}" added`);
      applyOptimisticDocumentUpload(match.id, values);
      invalidateStaffDetailCache(workerProfileApiUrl(applicantId));
      await Promise.all([fetchApplicant(true), loadSettings()]);
    } catch (error) {
      setAddModalError(error instanceof Error ? error.message : "Could not add document.");
    } finally {
      setAddingDocument(false);
    }
  }

  const candidateName = useMemo(() => {
    const n = `${applicant?.first_name ?? ""} ${applicant?.last_name ?? ""}`.trim();
    return n || "Applicant";
  }, [applicant]);

  const candidateRole = applicant?.job_role || "N/A";

  if (!applicantId) {
    return (
      <div className="admin-recruiter-page-pad">
        <p className="text-sm text-red-700">Missing candidate id.</p>
      </div>
    );
  }

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden bg-zinc-50">
      <div className="w-full min-w-0 max-w-full">
        <div className="admin-recruiter-page-pad w-full min-w-0 max-w-full overflow-x-hidden">
          <div className="admin-recruiter-content-width w-full min-w-0 max-w-full">
            {loadError ? (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {loadError}
              </div>
            ) : null}

            {uploadError ? (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {uploadError}
              </div>
            ) : null}

            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept=".pdf,.png,.jpg,.jpeg,.docx,application/pdf,image/png,image/jpeg"
              onChange={(e) => {
                void handleFileSelected(e.target.files);
              }}
            />

            {loading && !chromeActive ? (
              <CandidateDetailLoader label="Loading attachments..." />
            ) : (
              <>
                {!chromeActive ? (
                  <>
                    <DetailedCandidateHeader
                      name={candidateName}
                      role={candidateRole}
                      profilePhotoUrl={applicant?.profile_photo_url}
                      workerId={applicantId}
                      candidateEmail={applicant?.email ?? null}
                    />
                    <DetailedTabs applicantId={applicantId} activeTab="Attachments" />
                  </>
                ) : null}

                {loading ? (
                  <CandidateDetailLoader label="Loading attachments..." />
                ) : (
                  <div className="box-border w-full min-w-0 max-w-full space-y-6 overflow-x-hidden">
                    <div className="w-full min-w-0 max-w-full space-y-1.5 sm:max-w-md">
                      <label
                        htmlFor="documents-profession"
                        className="block text-sm font-medium text-[#374151]"
                      >
                        Profession
                      </label>
                      {professionLocked ? (
                        <input
                          id="documents-profession"
                          value={professionName || "—"}
                          readOnly
                          disabled
                          className="h-11 w-full cursor-not-allowed rounded-lg border border-[#D1D5DB] bg-[#F8FAFC] px-3 text-sm font-semibold text-[#111827] outline-none"
                        />
                      ) : (
                        <select
                          id="documents-profession"
                          value={professionName}
                          disabled={!settings?.canManage || professionOptions.length === 0}
                          onChange={(event) => setProfessionByName(event.target.value)}
                          className="h-11 w-full cursor-pointer appearance-none rounded-lg border border-[#D1D5DB] bg-white bg-[length:16px_16px] bg-[right_12px_center] bg-no-repeat px-3 pr-10 text-sm text-[#0F172A] outline-none transition focus:border-[color:var(--brand-primary)] disabled:cursor-not-allowed disabled:bg-[#F8FAFC]"
                          style={{
                            backgroundImage:
                              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2364748B' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E\")",
                          }}
                        >
                          <option value="">
                            {professionOptions.length === 0
                              ? "No professions in settings"
                              : "Select profession"}
                          </option>
                          {professionOptions.map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      )}
                      <p className="text-xs text-[#64748B]">
                        {professionLocked
                          ? "Profession comes from the job and cannot be changed here."
                          : "Select a profession from settings to add documents."}
                      </p>
                    </div>

                    <CandidateDocumentsFilesTable
                      rows={attachmentRows}
                      uploadingKey={uploadingId}
                      canManage={Boolean(settings?.canManage)}
                      savingDocuments={savingDocuments}
                      dateDrafts={dateDrafts}
                      fileNameDrafts={fileNameDrafts}
                      onPatchDateDraft={patchDateDraft}
                      onOpenUpload={openUploadPicker}
                      onDeleteFile={requestDeleteDocumentFile}
                      onCommitFileName={(row, file, draftKey) =>
                        void commitFileName(row, file, draftKey)
                      }
                      onFileNameDraftChange={(draftKey, value) =>
                        setFileNameDrafts((current) => ({
                          ...current,
                          [draftKey]: value,
                        }))
                      }
                      onTopUploadClick={openTopUploadPicker}
                      topUploadDisabled={Boolean(uploadingId) || addingDocument || !settings?.canManage}
                    />

                    <AddDocumentModal
                      open={addModalOpen}
                      saving={addingDocument}
                      error={addModalError}
                      professionOptions={professionOptions}
                      professionValue={professionName}
                      professionLocked={professionLocked}
                      onProfessionChange={setProfessionByName}
                      onClose={() => {
                        if (addingDocument) return;
                        setAddModalOpen(false);
                        setAddModalError(null);
                      }}
                      onSubmit={(values) => void handleAddDocument(values)}
                    />

                    <BulkDeleteConfirmModal
                      open={pendingDelete != null}
                      busy={deletingDocument}
                      error={deleteError}
                      requireConfirmationText="DELETE"
                      title="Delete document?"
                      description={
                        pendingDelete ? (
                          <p>
                            Are you sure you want to delete{" "}
                            <span className="font-semibold text-[#101828]">
                              {pendingDelete.file.filename || pendingDelete.row.title || "this file"}
                            </span>
                            ? This action cannot be undone.
                          </p>
                        ) : null
                      }
                      onCancel={() => {
                        if (deletingDocument) return;
                        setPendingDelete(null);
                        setDeleteError(null);
                      }}
                      onConfirm={() => void confirmDeleteDocumentFile()}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
