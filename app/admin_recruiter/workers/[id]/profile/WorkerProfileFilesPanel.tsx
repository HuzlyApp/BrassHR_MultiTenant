"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import toast from "react-hot-toast";
import BrandedFileTypeIcon from "@/app/admin_recruiter/components/BrandedFileTypeIcon";
import AddDocumentModal, {
  isSensitiveDocumentFormKind,
  sensitiveDocumentFieldAlias,
  type DocumentFormValues,
} from "@/app/admin_recruiter/components/AddDocumentModal";
import {
  fetchStaffDetailJson,
  invalidateStaffDetailCache,
  workerProfileApiUrl,
} from "@/lib/admin/staff-detail-fetch-cache";
import type { ProfessionDocumentKind } from "@/lib/professions/profession-documents";

type AttachmentRequirement = {
  id: string;
  title: string;
  url: string | null;
  filename: string;
  status?: string | null;
  phase?: "pre_hire" | "post_hire";
  step_type?: string;
  step_title?: string;
  issued_date?: string | null;
  expiry_date?: string | null;
  files?: Array<{ id: string; url: string | null; filename: string; status: string | null }>;
};

type FilesPayload = {
  attachment_requirements?: AttachmentRequirement[];
  document_urls?: Record<string, string | null>;
  firma_signing?: {
    firma_status: string | null;
    updated_at: string | null;
  };
  documents?: {
    updated_at: string | null;
    nursing_license_url?: boolean;
    cpr_certification_url?: boolean;
    identity_uploaded?: boolean;
  } | null;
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
  canEditCandidateDocuments?: boolean;
  workerProfessionId: string | null;
  savedProfessionId: string | null;
  professions: SettingsProfession[];
};

function formatDate(iso: string | null | undefined) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusBadge(label: string, tone: "green" | "gray" = "green") {
  const cls =
    tone === "green"
      ? "bg-[rgba(18,170,0,0.12)] text-[#12AA00]"
      : "bg-[#F3F4F6] text-[#6B7280]";
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${cls}`}>
      {label}
    </span>
  );
}

function signedStatusLabel(row: AttachmentRequirement, firmaStatus: string | null): string {
  const status = (row.status || "").toLowerCase();
  if (status.includes("signed") || firmaStatus === "completed" || firmaStatus === "signed") {
    const when = formatDate(row.issued_date);
    return when ? `Signed ${when}` : "Signed";
  }
  if (status.includes("complete") || status === "approved") return "Complete";
  if (row.url || (row.files && row.files.some((f) => f.url))) return "On file";
  if (status) return status.replace(/_/g, " ");
  return "Pending";
}

export function WorkerProfileFilesPanel({ workerId }: { workerId: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<FilesPayload | null>(null);
  const [settings, setSettings] = useState<SettingsCatalog | null>(null);
  const [professionId, setProfessionId] = useState("");
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalError, setAddModalError] = useState<string | null>(null);
  const [addingDocument, setAddingDocument] = useState(false);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { ok, payload } = await fetchStaffDetailJson<FilesPayload & { error?: string }>(
        workerProfileApiUrl(workerId),
        { bust: true }
      );
      if (!ok) throw new Error(payload.error || "Could not load files.");
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load files.");
    } finally {
      setLoading(false);
    }
  }, [workerId]);

  const loadSettings = useCallback(async () => {
    const response = await fetch(
      `/api/admin/profession-documents?workerId=${encodeURIComponent(workerId)}`
    );
    const payload = (await response.json()) as SettingsCatalog & { error?: string };
    if (!response.ok) {
      throw new Error(payload.error || "Could not load document settings.");
    }
    setSettings(payload);
    const nextProfessionId =
      payload.savedProfessionId ||
      payload.workerProfessionId ||
      payload.professions[0]?.id ||
      "";
    setProfessionId(nextProfessionId);
    return payload;
  }, [workerId]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await loadFiles();
        if (!alive) return;
        await loadSettings().catch(() => {
          /* Settings optional until Add is used */
        });
      } finally {
        /* loadFiles manages loading flag */
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadFiles, loadSettings]);

  const selectedProfession = useMemo(
    () => settings?.professions.find((profession) => profession.id === professionId) ?? null,
    [settings, professionId]
  );

  const professionOptions = useMemo(
    () => (settings?.professions ?? []).map((profession) => profession.name),
    [settings]
  );

  const professionLocked = Boolean(settings?.savedProfessionId || settings?.workerProfessionId);

  const requirements = data?.attachment_requirements ?? [];

  const signedRows = useMemo(() => {
    return requirements.filter((row) => {
      const kind = `${row.step_type ?? ""} ${row.title ?? ""} ${row.step_title ?? ""}`.toLowerCase();
      return (
        !kind.includes("authorization") &&
        (row.phase !== "post_hire" ||
          kind.includes("offer") ||
          kind.includes("agreement") ||
          kind.includes("handbook") ||
          kind.includes("license") ||
          kind.includes("handler") ||
          kind.includes("credential"))
      );
    });
  }, [requirements]);

  const authRows = useMemo(() => {
    const fromReqs = requirements.filter((row) => {
      const kind = `${row.step_type ?? ""} ${row.title ?? ""} ${row.step_title ?? ""}`.toLowerCase();
      return kind.includes("authorization") || kind.includes("authorisation");
    });
    if (fromReqs.length > 0) return fromReqs;

    const authUrl = data?.document_urls?.authorization_document_url ?? null;
    if (authUrl) {
      return [
        {
          id: "authorization",
          title: "Authorization_agreement.pdf",
          filename: "Authorization_agreement.pdf",
          url: authUrl,
          status: "verified",
          issued_date: data?.documents?.updated_at ?? null,
          expiry_date: null,
        } satisfies AttachmentRequirement,
      ];
    }
    return [];
  }, [requirements, data?.document_urls, data?.documents?.updated_at]);

  const displaySigned =
    signedRows.length > 0
      ? signedRows
      : [
          ...(data?.firma_signing
            ? [
                {
                  id: "offer-agreement",
                  title: "Offer + Agreement",
                  filename: "Offer + Agreement",
                  url: null,
                  status: data.firma_signing.firma_status || "pending",
                  issued_date: data.firma_signing.updated_at,
                } satisfies AttachmentRequirement,
              ]
            : []),
          ...(data?.documents?.nursing_license_url
            ? [
                {
                  id: "license-card",
                  title: "License / Credential",
                  filename: "License",
                  url: data.document_urls?.nursing_license_url ?? null,
                  status: "on_file",
                } satisfies AttachmentRequirement,
              ]
            : []),
        ];

  async function openAddModal() {
    setAddModalError(null);
    try {
      if (!settings) {
        await loadSettings();
      }
      setAddModalOpen(true);
    } catch (err) {
      setAddModalError(err instanceof Error ? err.message : "Could not open add document.");
      setAddModalOpen(true);
    }
  }

  function setProfessionByName(name: string) {
    const match = settings?.professions.find((profession) => profession.name === name);
    if (match) setProfessionId(match.id);
  }

  async function handleAddDocument(values: DocumentFormValues) {
    if (!settings?.canEditCandidateDocuments && !settings?.canManage) {
      setAddModalError("You do not have permission to add documents.");
      return;
    }
    if (!values.file) {
      setAddModalError("Choose a file to upload.");
      return;
    }

    setAddingDocument(true);
    setAddModalError(null);
    try {
      if (values.documentKind === "resume" || isSensitiveDocumentFormKind(values.documentKind)) {
        const fd = new FormData();
        fd.append("file", values.file);
        fd.append("workerId", workerId);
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
        invalidateStaffDetailCache(workerProfileApiUrl(workerId));
        await loadFiles();
        return;
      }

      const activeProfessionId = professionId || settings.savedProfessionId || settings.workerProfessionId || "";
      if (!activeProfessionId) {
        setAddModalError("Select a profession before adding a document.");
        return;
      }

      const currentDocs =
        settings.professions.find((profession) => profession.id === activeProfessionId)?.documents ??
        selectedProfession?.documents ??
        [];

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
          professionId: activeProfessionId,
          workerId,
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
      const effectiveProfessionId = payload.professionId || activeProfessionId;

      if (payload.professionId) {
        setProfessionId(payload.professionId);
      }

      const savedDocs = payload.documents ?? [];
      const match =
        savedDocs.find(
          (document) =>
            document.name.trim().toLowerCase() === values.name.trim().toLowerCase() &&
            document.documentKind === values.documentKind
        ) ?? null;
      if (!match?.id) {
        throw new Error("Document was saved but could not be uploaded yet. Try again.");
      }

      const fd = new FormData();
      fd.append("file", values.file);
      fd.append("workerId", workerId);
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
              workerId,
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
      invalidateStaffDetailCache(workerProfileApiUrl(workerId));
      await Promise.all([loadFiles(), loadSettings().catch(() => undefined)]);
    } catch (err) {
      setAddModalError(err instanceof Error ? err.message : "Could not add document.");
    } finally {
      setAddingDocument(false);
    }
  }

  if (loading && !data) {
    return <div className="mt-5 h-48 animate-pulse rounded-xl bg-[#F3F4F6]" />;
  }

  if (error && !data) {
    return (
      <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        {error}
      </div>
    );
  }

  return (
    <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
          <h2 className="text-sm font-semibold text-[#111827]">Signed files and credentials</h2>
          <button
            type="button"
            onClick={() => void openAddModal()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
          >
            <Plus className="size-3.5" aria-hidden />
            Add
          </button>
        </div>
        <ul className="divide-y divide-[#F3F4F6]">
          {displaySigned.length === 0 ? (
            <li className="px-4 py-6 text-sm text-[#6B7280]">No signed files yet.</li>
          ) : (
            displaySigned.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#111827]">
                    {row.title || row.filename}
                  </p>
                </div>
                {statusBadge(
                  signedStatusLabel(row, data?.firma_signing?.firma_status ?? null),
                  "green"
                )}
              </li>
            ))
          )}
        </ul>
        <p className="border-t border-[#F3F4F6] px-4 py-2.5 text-[11px] text-[#9CA3AF]">
          No file viewing activity yet. File activity will appear here.
        </p>
      </section>

      <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
          <h2 className="text-sm font-semibold text-[#111827]">Authorization</h2>
          <button
            type="button"
            onClick={() => void openAddModal()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
          >
            <Plus className="size-3.5" aria-hidden />
            Add
          </button>
        </div>
        <ul className="divide-y divide-[#F3F4F6]">
          {authRows.length === 0 ? (
            <li className="px-4 py-6 text-sm text-[#6B7280]">No authorization documents yet.</li>
          ) : (
            authRows.map((row) => {
              const verified = formatDate(row.issued_date) || formatDate(data?.documents?.updated_at);
              const expires = formatDate(row.expiry_date);
              const fileName = row.filename || row.title || "Authorization.pdf";
              const openUrl = row.url || row.files?.find((f) => f.url)?.url || null;
              return (
                <li key={row.id} className="flex items-start gap-3 px-4 py-3.5">
                  <BrandedFileTypeIcon type="pdf" className="mt-0.5 size-8 shrink-0" />
                  <div className="min-w-0">
                    {openUrl ? (
                      <a
                        href={openUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate text-sm font-semibold text-[#111827] hover:underline"
                      >
                        {fileName}
                      </a>
                    ) : (
                      <p className="truncate text-sm font-semibold text-[#111827]">{fileName}</p>
                    )}
                    <p className="mt-0.5 text-xs text-[#6B7280]">
                      {verified ? `Verified: ${verified}` : "Not verified"}
                      {expires ? ` • Expires: ${expires}` : ""}
                    </p>
                  </div>
                </li>
              );
            })
          )}
        </ul>
      </section>

      <AddDocumentModal
        open={addModalOpen}
        saving={addingDocument}
        error={addModalError}
        professionOptions={professionOptions}
        professionValue={selectedProfession?.name ?? ""}
        professionLocked={professionLocked}
        onProfessionChange={setProfessionByName}
        onClose={() => {
          if (addingDocument) return;
          setAddModalOpen(false);
          setAddModalError(null);
        }}
        onSubmit={(values) => void handleAddDocument(values)}
      />
    </div>
  );
}
