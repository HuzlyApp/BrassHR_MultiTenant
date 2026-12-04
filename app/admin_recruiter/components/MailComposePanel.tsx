"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Loader2, Pencil, Save } from "lucide-react";
import toast from "react-hot-toast";
import BrandedDeleteIcon from "./BrandedDeleteIcon";
import { EmailComposeForm } from "./CommunicationThreadParts";
import { MailComposeCandidateDropdown } from "./MailComposeCandidateDropdown";
import type { MailComposeDropdownOption } from "./MailComposeDropdown";
import { MailComposeFieldRow } from "./MailComposeFieldRow";
import { MailEmailTemplateSelect } from "./MailEmailTemplateSelect";
import { useCandidateEmailTemplates } from "./useCandidateEmailTemplates";
import { useMailDraftSave } from "./useMailDraftSave";
import type { EmploymentWorkerRecord } from "@/lib/admin/employment-workers";
import type { TenantMailInboxItem } from "@/lib/communication/list-tenant-mail-inbox";
import type { MailDraftListItem } from "@/lib/communication/mail-drafts";
import { staffAuthHeaders } from "@/lib/staff-auth-headers";

import { fetchStaffDetailJson } from "@/lib/admin/staff-detail-fetch-cache";

const EMPTY_INBOX_CANDIDATES: TenantMailInboxItem[] = [];

type CandidateOption = {
  workerId: string;
  name: string;
  email: string | null;
  photoUrl: string | null;
};

type WorkerRow = {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  user_email?: string | null;
  applicant_email?: string | null;
  profile_photo_url?: string | null;
};

function pickFirstNonEmpty(values: Array<string | null | undefined>): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function workerDisplayName(row: WorkerRow): string {
  const name = `${row.first_name || ""} ${row.last_name || ""}`.trim();
  return name || "Applicant";
}

function workerEmail(row: WorkerRow): string | null {
  const email = pickFirstNonEmpty([row.email, row.user_email, row.applicant_email]);
  return email || null;
}

function employmentWorkerDisplayName(row: EmploymentWorkerRecord): string {
  const name = `${row.first_name || ""} ${row.last_name || ""}`.trim();
  return name || "Worker";
}

function employmentWorkerEmail(row: EmploymentWorkerRecord): string | null {
  const email = row.email?.trim();
  return email || null;
}

function toDropdownOption(candidate: CandidateOption): MailComposeDropdownOption | null {
  if (!candidate.email?.trim()) return null;
  return {
    value: candidate.workerId,
    label: candidate.name,
    sublabel: candidate.email,
    avatarUrl: candidate.photoUrl,
  };
}

type MailComposePanelProps = {
  initialWorkerId?: string | null;
  initialDraft?: MailDraftListItem | null;
  inboxCandidates?: TenantMailInboxItem[];
  onBack?: () => void;
  onSent?: () => Promise<void> | void;
  onDraftSaved?: () => Promise<void> | void;
  onDraftDeleted?: () => void;
};

export function MailComposePanel({
  initialWorkerId = null,
  initialDraft = null,
  inboxCandidates = EMPTY_INBOX_CANDIDATES,
  onBack,
  onSent,
  onDraftSaved,
  onDraftDeleted,
}: MailComposePanelProps) {
  const [applicantCandidates, setApplicantCandidates] = useState<CandidateOption[]>([]);
  const [workerCandidates, setWorkerCandidates] = useState<CandidateOption[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState(
    initialDraft?.workerId ?? initialWorkerId ?? ""
  );
  const [subject, setSubject] = useState(initialDraft?.subject ?? "");
  const [body, setBody] = useState(initialDraft?.body ?? "");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [deletingDraft, setDeletingDraft] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState("");
  const hydratedRef = useRef(false);

  const {
    templates,
    loadingTemplates,
    templatesError,
    selectedTemplateKey,
    setSelectedTemplateKey,
    bodyHtml,
    setBodyHtml,
    previewLoading,
    previewError,
    applyTemplate,
    clearTemplate,
    resetComposeTemplateState,
  } = useCandidateEmailTemplates(selectedWorkerId || null);

  const { draftSaving, draftSavedAt, draftError, saveDraft, queueAutoSave, flushAutoSave } =
    useMailDraftSave(selectedWorkerId || null);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    if (initialDraft) {
      setSelectedWorkerId(initialDraft.workerId);
      setSubject(initialDraft.subject);
      setBody(initialDraft.body);
      setBodyHtml(initialDraft.bodyHtml);
      if (initialDraft.templateKey) setSelectedTemplateKey(initialDraft.templateKey);
      return;
    }
    setSelectedWorkerId(initialWorkerId ?? "");
    setSubject("");
    setBody("");
    setBodyHtml(null);
    resetComposeTemplateState();
  }, [
    initialDraft,
    initialWorkerId,
    resetComposeTemplateState,
    setBodyHtml,
    setSelectedTemplateKey,
  ]);

  const loadCandidates = useCallback(async () => {
    setLoadingCandidates(true);
    setLoadError(null);
    try {
      const [applicantsRes, workersRes] = await Promise.all([
        fetchStaffDetailJson<{ workers?: WorkerRow[]; error?: string }>("/api/workers?includePhotoUrls=1&limit=500", { ttlMs: 0, bust: true }),
        fetchStaffDetailJson<{ workers?: EmploymentWorkerRecord[]; error?: string }>("/api/admin/employment-workers?tab=all", { ttlMs: 0, bust: true })
          .catch(() => ({ ok: false, status: 0, payload: { workers: [] as EmploymentWorkerRecord[], error: "Could not load workers list. Please retry." } })),
      ]);
      const applicantsData = applicantsRes.payload;
      const workersData = workersRes.payload;

      if (!applicantsRes.ok) {
        throw new Error(applicantsData.error || `Could not load applicants (${applicantsRes.status})`);
      }

      const applicantRows = Array.isArray(applicantsData.workers) ? applicantsData.workers : [];
      const employmentRows = workersRes.ok && Array.isArray(workersData.workers) ? workersData.workers : [];

      const convertedCandidateIds = new Set(
        employmentRows
          .map((row) => row.candidate_id?.trim())
          .filter((id): id is string => Boolean(id))
      );

      const applicants: CandidateOption[] = applicantRows
        .filter((row) => !convertedCandidateIds.has(String(row.id)))
        .map((row) => ({
          workerId: String(row.id),
          name: workerDisplayName(row),
          email: workerEmail(row),
          photoUrl: row.profile_photo_url?.trim() || null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const workers: CandidateOption[] = employmentRows
        .filter((row) => Boolean(row.candidate_id?.trim()))
        .map((row) => ({
          workerId: String(row.candidate_id),
          name: employmentWorkerDisplayName(row),
          email: employmentWorkerEmail(row),
          photoUrl: row.profile_photo_url?.trim() || null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const uniqueWorkers = Array.from(
        new Map(workers.map((worker) => [worker.workerId, worker])).values()
      );

      setApplicantCandidates(applicants);
      setWorkerCandidates(uniqueWorkers);
      setLoadError(workersRes.ok ? null : workersData.error || "Could not load workers list.");
    } catch (err) {
      const fallback = inboxCandidates.map((item) => ({
        workerId: item.workerId,
        name: item.candidateName,
        email: item.contactEmail,
        photoUrl: null,
      }));
      setApplicantCandidates(fallback);
      setWorkerCandidates([]);
      setLoadError(
        fallback.length === 0
          ? err instanceof Error
            ? err.message
            : "Could not load candidates."
          : null
      );
    } finally {
      setLoadingCandidates(false);
    }
  }, [inboxCandidates]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    if (!selectedWorkerId || initialDraft?.workerId === selectedWorkerId) return;
    let cancelled = false;

    async function loadWorkerDraft() {
      try {
        const res = await fetch("/api/admin/mail/drafts", {
          cache: "no-store",
          headers: await staffAuthHeaders(),
        });
        const json = (await res.json().catch(() => ({}))) as {
          drafts?: MailDraftListItem[];
        };
        if (!res.ok || cancelled) return;
        const draft = (json.drafts ?? []).find((item) => item.workerId === selectedWorkerId);
        if (!draft || cancelled) return;
        setSubject(draft.subject);
        setBody(draft.body);
        setBodyHtml(draft.bodyHtml);
        if (draft.templateKey) setSelectedTemplateKey(draft.templateKey);
      } catch {
        /* ignore */
      }
    }

    void loadWorkerDraft();
    return () => {
      cancelled = true;
    };
  }, [initialDraft?.workerId, selectedWorkerId, setBodyHtml, setSelectedTemplateKey]);

  const allCandidates = useMemo(
    () => [...applicantCandidates, ...workerCandidates],
    [applicantCandidates, workerCandidates]
  );

  const selected = useMemo(
    () => allCandidates.find((candidate) => candidate.workerId === selectedWorkerId) ?? null,
    [allCandidates, selectedWorkerId]
  );

  const applicantOptions = useMemo(
    () =>
      applicantCandidates
        .map(toDropdownOption)
        .filter((option): option is MailComposeDropdownOption => option != null),
    [applicantCandidates]
  );

  const workerOptions = useMemo(
    () =>
      workerCandidates
        .map(toDropdownOption)
        .filter((option): option is MailComposeDropdownOption => option != null),
    [workerCandidates]
  );

  const composeEmail = selected?.email?.trim() ? selected.email.trim() : null;

  useEffect(() => {
    setRecipientEmail(composeEmail ?? "");
  }, [composeEmail, selectedWorkerId]);

  const effectiveRecipientEmail = recipientEmail.trim() || composeEmail;

  const emptyHint = useMemo(() => {
    if (loadingCandidates) return "Loading candidates...";
    return "Pick a candidate to write your email.";
  }, [loadingCandidates]);

  const draftPayload = useMemo(
    () => ({
      workerId: selectedWorkerId,
      subject,
      body,
      bodyHtml: bodyHtml?.trim() || null,
      templateKey: selectedTemplateKey || null,
    }),
    [selectedWorkerId, subject, body, bodyHtml, selectedTemplateKey]
  );

  useEffect(() => {
    if (!selectedWorkerId) return;
    queueAutoSave(draftPayload);
  }, [draftPayload, queueAutoSave, selectedWorkerId]);

  useEffect(() => {
    return () => {
      void flushAutoSave();
    };
  }, [flushAutoSave]);

  async function handleCandidateChange(workerId: string) {
    if (selectedWorkerId && (subject.trim() || body.trim())) {
      await saveDraft(
        {
          workerId: selectedWorkerId,
          subject,
          body,
          bodyHtml: bodyHtml?.trim() || null,
          templateKey: selectedTemplateKey || null,
        },
        { silent: true }
      );
    }

    setSelectedWorkerId(workerId);
    setSubject("");
    setBody("");
    setBodyHtml(null);
    clearTemplate();
    setSendError(null);
    setSendSuccess(null);
    setDraftNotice(null);
  }

  async function handleTemplateChange(templateKey: string) {
    setSelectedTemplateKey(templateKey);
    setSendError(null);
    setSendSuccess(null);

    if (!templateKey) {
      setBodyHtml(null);
      return;
    }

    if (!selectedWorkerId) return;

    const preview = await applyTemplate(templateKey, selectedWorkerId);
    if (preview) {
      setSubject(preview.subject);
      setBody(preview.body_text);
      setBodyHtml(preview.body_html);
    }
  }

  async function handleSaveDraft() {
    if (!selectedWorkerId) {
      setDraftNotice("Pick a candidate first.");
      return;
    }
    const ok = await saveDraft(draftPayload);
    if (ok) {
      setDraftNotice("Draft saved.");
      await onDraftSaved?.();
    }
  }

  async function handleBack() {
    await flushAutoSave();
    await onDraftSaved?.();
    onBack?.();
  }

  const canDeleteDraft = Boolean(selectedWorkerId && (initialDraft?.id || draftSavedAt));

  async function handleDeleteDraft() {
    if (!initialDraft?.id && !selectedWorkerId) return;

    const label = selected?.name?.trim() || initialDraft?.candidateName || "this draft";
    const confirmed = window.confirm(`Delete draft for ${label}? This cannot be undone.`);
    if (!confirmed) return;

    setDeletingDraft(true);
    try {
      const res = await fetch("/api/admin/mail/drafts", {
        method: "DELETE",
        headers: {
          ...(await staffAuthHeaders()),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          initialDraft?.id ? { draftId: initialDraft.id } : { workerId: selectedWorkerId }
        ),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Could not delete draft (${res.status})`);
      }

      toast.success("Draft deleted.");
      onDraftDeleted?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete draft.");
    } finally {
      setDeletingDraft(false);
    }
  }

  async function handleSend() {
    const to = recipientEmail.trim() || composeEmail?.trim() || "";
    if (!selectedWorkerId || !to || !subject.trim() || !body.trim()) return;
    setSending(true);
    setSendError(null);
    setSendSuccess(null);
    try {
      const res = await fetch(
        `/api/admin/candidates/${encodeURIComponent(selectedWorkerId)}/communications/email`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subject: subject.trim(),
            body: body.trim(),
            bodyHtml: bodyHtml?.trim() || null,
            toEmail: to,
          }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        issues?: Array<{ message: string }>;
      };
      if (!res.ok) {
        const detail =
          json.issues?.map((issue) => issue.message).join(" ") ||
          json.error ||
          `Send failed (${res.status})`;
        setSendError(detail);
        return;
      }
      await saveDraft(
        {
          workerId: selectedWorkerId,
          subject: "",
          body: "",
          bodyHtml: null,
          templateKey: null,
        },
        { silent: true }
      );
      setSubject("");
      setBody("");
      setBodyHtml(null);
      clearTemplate();
      setSendSuccess(
        effectiveRecipientEmail ? `Email sent to ${effectiveRecipientEmail}.` : "Email sent."
      );
      await onSent?.();
      await onDraftSaved?.();
    } catch {
      setSendError("Network error. Please try again.");
    } finally {
      setSending(false);
    }
  }

  const candidateSelect = (
    <MailComposeFieldRow label="To">
      <MailComposeCandidateDropdown
        id="mail-compose-candidate"
        value={selectedWorkerId}
        applicantOptions={applicantOptions}
        workerOptions={workerOptions}
        placeholder="Search candidate name or email"
        disabled={sending}
        loading={loadingCandidates}
        loadingLabel="Loading..."
        onChange={(workerId) => void handleCandidateChange(workerId)}
      />
    </MailComposeFieldRow>
  );

  const templateSelect = (
    <MailEmailTemplateSelect
      templates={templates}
      loading={loadingTemplates}
      value={selectedTemplateKey}
      disabled={sending || !selectedWorkerId}
      previewLoading={previewLoading}
      error={templatesError ?? previewError}
      onChange={(templateKey) => void handleTemplateChange(templateKey)}
    />
  );

  const savedLabel = draftSavedAt
    ? `Saved ${new Date(draftSavedAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", 
        hour: "numeric",
        minute: "2-digit",
      })}`
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-[#E5E7EB] px-5 py-3">
        {onBack ? (
          <button
            type="button"
            onClick={() => void handleBack()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] hover:bg-slate-50"
            aria-label="Back"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}
        <div className="inline-flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold leading-5 text-[#1F2937]">
          <Pencil className="h-4 w-4 shrink-0 text-(--brand-primary)" />
          Compose Email
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {savedLabel ? <span className="hidden text-xs text-[#64748B] sm:inline">{savedLabel}</span> : null}
          {canDeleteDraft ? (
            <button
              type="button"
              onClick={() => void handleDeleteDraft()}
              disabled={sending || deletingDraft}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white transition hover:bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] disabled:cursor-not-allowed disabled:opacity-50"
              aria-label="Delete draft"
              title="Delete draft"
            >
              {deletingDraft ? (
                <Loader2 className="h-5 w-5 animate-spin text-(--brand-primary)" />
              ) : (
                <BrandedDeleteIcon className="h-5 w-5" />
              )}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleSaveDraft()}
            disabled={sending || draftSaving || !selectedWorkerId}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-(--brand-primary) bg-white px-3 text-sm font-semibold text-(--brand-primary) transition hover:bg-[color-mix(in_srgb,var(--brand-primary)_8%,white)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {draftSaving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Draft
          </button>
        </div>
      </div>

      {loadError ? (
        <div role="alert" className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] px-5 py-2 text-xs text-red-600"><span>{loadError}</span><button type="button" className="font-semibold underline" onClick={() => void loadCandidates()}>Retry candidates</button></div>
      ) : null}
      {draftNotice ? (
        <p className="border-b border-[#E5E7EB] px-5 py-2 text-xs text-(--brand-primary)">{draftNotice}</p>
      ) : null}
      {draftError ? (
        <p className="border-b border-[#E5E7EB] px-5 py-2 text-xs text-red-600">{draftError}</p>
      ) : null}

      <EmailComposeForm
        toName={selected?.name ?? "Applicant"}
        toEmail={recipientEmail}
        subject={subject}
        body={body}
        sending={sending || previewLoading}
        sendError={sendError}
        sendSuccess={sendSuccess}
        composeReady={Boolean(selectedWorkerId)}
        editableTo
        onToEmailChange={setRecipientEmail}
        onSubjectChange={(value) => {
          setSubject(value);
          setDraftNotice(null);
          if (selectedTemplateKey) {
            setSelectedTemplateKey("");
            setBodyHtml(null);
          }
        }}
        onBodyChange={(value) => {
          setBody(value);
          setDraftNotice(null);
          if (selectedTemplateKey) {
            setSelectedTemplateKey("");
            setBodyHtml(null);
          }
        }}
        onSend={() => void handleSend()}
        leadingRow={candidateSelect}
        templateRow={templateSelect}
        emptyHint={emptyHint}
      />
    </div>
  );
}
