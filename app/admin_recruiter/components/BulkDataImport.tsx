"use client";

import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent } from "react";
import toast from "react-hot-toast";
import { parseImportCsv } from "@/lib/import/csv";
import { putResumeToSignedUrl } from "@/lib/resume/put-signed-resume";
import { validateResumeUploadFile } from "@/lib/resume/validate-resume-upload";
import { staffAuthHeaders } from "@/lib/staff-auth-headers";

type ImportItem = {
  label: string;
  row?: Record<string, string>;
  file?: File;
  status: string;
  jobId?: string;
};

const JOB_HEADER_ALIASES: Record<string, string> = {
  publictitle: "publicTitle",
  public_title: "publicTitle",
  jobtitle: "publicTitle",
  job_title: "publicTitle",
  title: "publicTitle",
  profession: "profession",
  professionname: "profession",
  profession_name: "profession",
  employmenttype: "employmentType",
  employment_type: "employmentType",
  w2_1099: "employmentType",
  payrolltype: "employmentType",
  payroll_type: "employmentType",
  location: "location",
  worklocation: "location",
  work_location: "location",
  description: "description",
  publicdescription: "description",
  public_description: "description",
  jobdescription: "description",
  job_description: "description",
};

const CANDIDATE_HEADER_ALIASES: Record<string, string> = {
  firstname: "firstName",
  first_name: "firstName",
  lastname: "lastName",
  last_name: "lastName",
  email: "email",
  phone: "phone",
  resumetext: "resumeText",
  resume_text: "resumeText",
  jobid: "jobId",
  job_id: "jobId",
  workcity: "workCity",
  work_city: "workCity",
  workstate: "workState",
  work_state: "workState",
};

function normalizeRowKeys(
  rawRow: Record<string, string>,
  kind: "jobs" | "candidates"
): Record<string, string> {
  const aliases = kind === "jobs" ? JOB_HEADER_ALIASES : CANDIDATE_HEADER_ALIASES;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawRow)) {
    const compact = key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const canonical = aliases[compact] ?? aliases[compact.replace(/_/g, "")];
    if (!canonical) {
      if (kind === "jobs") continue;
      throw new Error(`Unsupported column "${key}". Use the CSV column template.`);
    }
    if (!out[canonical] && value) out[canonical] = value;
  }
  if (kind === "jobs" && !("publicTitle" in out)) {
    const hasTitleHeader = Object.keys(rawRow).some((key) => {
      const compact = key.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      return (aliases[compact] ?? aliases[compact.replace(/_/g, "")]) === "publicTitle";
    });
    if (!hasTitleHeader) {
      throw new Error('Missing required "publicTitle" (or "Job Title") column. Use the CSV column template.');
    }
  }
  return out;
}

function normalizeJobEmploymentType(raw: string | undefined): "W2" | "1099" | "Contract" {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (!normalized) return "W2";
  if (normalized === "w2" || normalized === "w-2") return "W2";
  if (normalized === "1099") return "1099";
  if (
    normalized === "contract" ||
    normalized === "c2c" ||
    normalized === "corp-to-corp" ||
    normalized === "corp to corp" ||
    normalized === "travel contract" ||
    normalized === "local contract"
  ) {
    return "Contract";
  }
  if (
    normalized === "full-time" ||
    normalized === "full time" ||
    normalized === "part-time" ||
    normalized === "part time" ||
    normalized === "permanent"
  ) {
    return "W2";
  }
  throw new Error(
    `Invalid employmentType "${raw}". Use W2, 1099, or Contract.`
  );
}

async function safeStaffHeaders(extra?: HeadersInit): Promise<HeadersInit> {
  try {
    return { ...(await staffAuthHeaders()), ...extra };
  } catch {
    return extra ?? {};
  }
}

export function BulkDataImport({
  kind,
  jobId,
  onSuccess,
  onBusyChange,
  variant = "panel",
}: {
  kind: "jobs" | "candidates";
  jobId?: string;
  onSuccess?: () => void;
  onBusyChange?: (busy: boolean) => void;
  variant?: "panel" | "modal";
}) {
  const [items, setItems] = useState<ImportItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(variant === "modal");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stop = useRef(false);

  useEffect(() => () => { stop.current = true; }, []);

  const template =
    kind === "jobs"
      ? 'publicTitle,profession,employmentType,location,description\n"Registered Nurse","Nursing","W2","Charlotte, NC","Provide direct patient care and coordinate treatment plans."\n'
      : "firstName,lastName,email,phone,resumeText,jobId,workCity,workState\n";

  const successStatus = kind === "jobs" ? "Draft created" : "Candidate added";
  const succeededCount = items.filter((item) => item.status === successStatus).length;
  const readyCount = items.filter((item) => item.status === "Ready").length;
  const failedCount = items.filter(
    (item) =>
      item.status !== "Ready" &&
      item.status !== "Importing…" &&
      item.status !== successStatus
  ).length;
  const progressPercent = items.length
    ? Math.round(((succeededCount + failedCount) / items.length) * 100)
    : 0;

  async function selectFiles(files: FileList | null) {
    setError("");
    setItems([]);
    try {
      const selected = Array.from(files || []);
      if (!selected.length || selected.length > 300) {
        throw new Error("Select 1–300 resumes, or one CSV file.");
      }
      if (selected.length === 1 && /\.csv$/i.test(selected[0].name)) {
        const rawRows = parseImportCsv(await selected[0].text());
        const rows = rawRows.map((raw) => normalizeRowKeys(raw, kind));
        for (const [index, row] of rows.entries()) {
          if (kind === "jobs") {
            if (!row.publicTitle?.trim()) {
              throw new Error(`Row ${index + 2}: publicTitle is required.`);
            }
            row.employmentType = normalizeJobEmploymentType(row.employmentType);
          }
          if (kind === "candidates") {
            if (!row.resumeText || row.resumeText.length < 80) {
              throw new Error(
                `Row ${index + 2}: resumeText must contain at least 80 characters of the candidate's resume.`
              );
            }
            if (!(row.jobId || jobId)) {
              throw new Error(`Row ${index + 2}: choose a job or supply jobId.`);
            }
          }
        }
        setItems(
          rows.map((row, i) => ({
            row,
            label: `Row ${i + 2}: ${
              row.publicTitle ||
              [row.firstName, row.lastName].filter(Boolean).join(" ") ||
              "Candidate"
            }`,
            status: "Ready",
          }))
        );
      } else {
        if (kind !== "candidates") throw new Error("Job imports require a CSV file.");
        if (!jobId) throw new Error("Choose a job before importing resumes.");
        for (const file of selected) {
          const invalid = validateResumeUploadFile({
            name: file.name,
            type: file.type,
            size: file.size,
          });
          if (invalid) throw new Error(`${file.name}: ${invalid}`);
        }
        setItems(selected.map((file) => ({ file, label: file.name, status: "Ready" })));
      }
      setOpen(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not read import.");
      setOpen(true);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function run(overrideItems?: ImportItem[]) {
    const sourceItems = overrideItems ?? items;
    if (busy || !sourceItems.length) return;
    stop.current = false;
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    let next = 0;
    let succeeded = 0;
    const update = (index: number, status: string, extra?: Partial<ImportItem>) =>
      setItems((current) =>
        current.map((item, i) => (i === index ? { ...item, ...extra, status } : item))
      );

    async function worker() {
      while (!stop.current && next < sourceItems.length) {
        const index = next++;
        const item = sourceItems[index];
        if (item.status !== "Ready") continue;
        update(index, "Importing…");
        try {
          let response: Response;
          if (kind === "jobs") {
            const row = item.row!;
            const headers = await safeStaffHeaders({ "Content-Type": "application/json" });
            response = await fetch("/api/admin/jobs", {
              method: "POST",
              credentials: "include",
              headers,
              body: JSON.stringify({
                action: "save_draft",
                job: {
                  sourceType: "Internal",
                  employmentType: normalizeJobEmploymentType(row.employmentType),
                  publicTitle: row.publicTitle,
                  profession: row.profession || null,
                  location: row.location || null,
                  publicDescription: row.description || null,
                },
              }),
            });
          } else {
            const body = new FormData();
            const row = item.row || {};
            body.set("jobId", row.jobId || jobId || "");
            if (item.file) {
              const startHeaders = await safeStaffHeaders({ "Content-Type": "application/json" });
              const start = await fetch("/api/admin/add-candidate-from-resume/upload", {
                method: "POST",
                credentials: "include",
                headers: startHeaders,
                body: JSON.stringify({
                  fileName: item.file.name,
                  fileSizeBytes: item.file.size,
                  contentType: item.file.type,
                }),
              });
              const upload = await start.json();
              if (!start.ok || !upload.uploadUrl || !upload.objectPath) {
                throw new Error(upload.error || "Could not start upload.");
              }
              await putResumeToSignedUrl(upload.uploadUrl, item.file);
              body.set("resumeObjectPath", upload.objectPath);
            } else {
              for (const field of [
                "resumeText",
                "firstName",
                "lastName",
                "email",
                "phone",
                "workCity",
                "workState",
              ]) {
                if (row[field]) body.set(field, row[field]);
              }
            }
            const headers = await safeStaffHeaders();
            response = await fetch("/api/admin/add-candidate-from-resume", {
              method: "POST",
              credentials: "include",
              headers,
              body,
            });
          }
          const result = (await response.json().catch(() => ({}))) as {
            error?: string;
            job?: { id?: string };
          };
          if (!response.ok) throw new Error(result.error || `Import failed (${response.status}).`);
          succeeded++;
          update(index, successStatus, {
            jobId: typeof result.job?.id === "string" ? result.job.id : undefined,
          });
        } catch (failure) {
          update(
            index,
            failure instanceof Error
              ? failure.message
              : "Import failed. Check the list before retrying."
          );
        }
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(3, sourceItems.length) }, worker));
    } finally {
      setBusy(false);
      onBusyChange?.(false);
      if (succeeded > 0 && kind === "jobs") {
        toast.success(
          `${succeeded} draft ${succeeded === 1 ? "job" : "jobs"} imported from CSV.`
        );
        onSuccess?.();
      }
    }
  }

  function retryFailed() {
    if (busy) return;
    const reset = items.map((item) =>
      item.status !== successStatus && item.status !== "Ready" && item.status !== "Importing…"
        ? { ...item, status: "Ready" }
        : item
    );
    setItems(reset);
    void run(reset);
  }

  function clearImport() {
    if (busy) return;
    setItems([]);
    setError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragActive(false);
    if (busy) return;
    void selectFiles(event.dataTransfer.files);
  }

  const content = (
    <div className="space-y-4 text-sm">
      <div className="flex flex-col gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#334155]">
            {kind === "jobs"
              ? "Imports Internal jobs as unpublished drafts. Review each draft before publishing."
              : "Select several PDF or DOCX resumes for the selected job, or import candidate rows from CSV."}
          </p>
          {kind === "jobs" ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
              <span>Columns:</span>
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[#0F172A] ring-1 ring-[#E2E8F0]">
                publicTitle*
              </code>
              {["profession", "employmentType", "location", "description"].map((col) => (
                <code
                  key={col}
                  className="rounded bg-white px-1.5 py-0.5 font-mono text-[#475569] ring-1 ring-[#E2E8F0]"
                >
                  {col}
                </code>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-[#64748B]">
              CSV requires resumeText (min 80 chars); jobId may override the selected job.
            </p>
          )}
        </div>

        <a
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[color:var(--brand-primary)] bg-white px-3 text-xs font-semibold text-[color:var(--brand-primary)] no-underline transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)]"
          download={`${kind}-import-template.csv`}
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Download CSV column template
        </a>
      </div>

      <label
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
          dragActive
            ? "border-[color:var(--brand-primary)] bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)]"
            : "border-[#CBD5E1] bg-white hover:border-[color:var(--brand-primary)] hover:bg-[#F8FAFC]"
        } ${busy ? "cursor-not-allowed opacity-60" : ""}`}
      >
        <div
          className="flex h-10 w-10 items-center justify-center rounded-full"
          style={{
            backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, white)",
            color: "var(--brand-primary)",
          }}
        >
          <UploadCloud className="h-5 w-5" aria-hidden />
        </div>
        <div>
          <span className="text-sm font-semibold text-[#0F172A]">
            Choose {kind === "jobs" ? "CSV" : "resumes or CSV"}
          </span>
          <p className="mt-0.5 text-xs text-[#64748B]">
            {kind === "jobs"
              ? "Click to browse or drag and drop a .csv file (up to 300 rows)"
              : "Click to browse or drag and drop .pdf, .docx, or .csv files"}
          </p>
        </div>
        <input
          ref={fileInputRef}
          aria-label={`Choose ${kind === "jobs" ? "CSV" : "resumes or CSV"}`}
          className="sr-only"
          type="file"
          accept={kind === "jobs" ? ".csv" : ".csv,.pdf,.docx"}
          multiple={kind === "candidates"}
          disabled={busy}
          onChange={(event) => void selectFiles(event.target.files)}
        />
      </label>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      {items.length > 0 ? (
        <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-xs font-medium text-[#334155]">
              {succeededCount} of {items.length} imported. Keep this panel open until complete.
            </p>
            <div className="flex items-center gap-2 text-[11px] font-medium">
              {readyCount > 0 ? (
                <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[#475569]">
                  {readyCount} ready
                </span>
              ) : null}
              {succeededCount > 0 ? (
                <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[#166534]">
                  {succeededCount} imported
                </span>
              ) : null}
              {failedCount > 0 ? (
                <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[#B91C1C]">
                  {failedCount} failed
                </span>
              ) : null}
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${progressPercent}%`,
                backgroundColor: "var(--brand-primary)",
              }}
            />
          </div>

          <ul className="job-form-scroll max-h-56 divide-y divide-[#F1F5F9] overflow-y-auto rounded-lg border border-[#E2E8F0]">
            {items.map((item, i) => {
              const isSuccess = item.status === successStatus;
              const isImporting = item.status === "Importing…";
              const isReady = item.status === "Ready";
              const isFailure = !isSuccess && !isImporting && !isReady;
              return (
                <li
                  key={i}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isSuccess ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" aria-hidden />
                    ) : isImporting ? (
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin text-[color:var(--brand-primary)]"
                        aria-hidden
                      />
                    ) : isFailure ? (
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden />
                    ) : (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[#94A3B8]"
                        aria-hidden
                      />
                    )}
                    <span
                      className={`min-w-0 break-words ${
                        isFailure
                          ? "text-rose-700"
                          : isSuccess
                            ? "font-medium text-[#166534]"
                            : "text-[#334155]"
                      }`}
                    >
                      {item.label} — {item.status}
                    </span>
                  </div>
                  {isSuccess && item.jobId ? (
                    <Link
                      href={`/admin_recruiter/jobs/${encodeURIComponent(item.jobId)}/edit`}
                      className="shrink-0 font-semibold text-[color:var(--brand-primary)] hover:underline"
                    >
                      Edit draft
                    </Link>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
              style={{ backgroundColor: "var(--brand-primary)" }}
              type="button"
              disabled={busy || readyCount === 0}
              onClick={() => void run()}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Import ready items
            </button>

            {!busy && failedCount > 0 ? (
              <button
                type="button"
                onClick={retryFailed}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] transition hover:bg-[#F8FAFC]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                Retry failed
              </button>
            ) : null}

            {!busy ? (
              <button
                type="button"
                onClick={clearImport}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#64748B] transition hover:bg-[#F8FAFC] hover:text-[#334155]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Clear
              </button>
            ) : null}

            {busy ? (
              <button
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#334155] transition hover:bg-[#F8FAFC]"
                type="button"
                onClick={() => {
                  stop.current = true;
                }}
              >
                Stop after current items
              </button>
            ) : null}

            {!busy && kind === "candidates" && succeededCount > 0 ? (
              <button
                type="button"
                className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border border-[color:var(--brand-primary)] bg-white px-3 text-xs font-semibold text-[color:var(--brand-primary)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)]"
                onClick={onSuccess}
              >
                Done and refresh candidate list
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );

  if (variant === "modal") {
    return content;
  }

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xs">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#F8FAFC]"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, white)",
              color: "var(--brand-primary)",
            }}
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden />
          </span>
          <span className="min-w-0 truncate text-sm font-semibold text-[#0F172A]">
            Bulk import{" "}
            {kind === "jobs" ? "jobs from CSV" : "candidates from resumes or CSV"}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#64748B] transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden
        />
      </button>
      <div className={open ? "border-t border-[#E5E7EB] p-4" : "hidden"} aria-hidden={!open}>
        {content}
      </div>
    </div>
  );
}

export function BulkImportJobsModal({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}) {
  const [busy, setBusy] = useState(false);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (busy && !next) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[200] bg-black/40" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[201] flex max-h-[90dvh] w-[min(680px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl outline-none">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{
                  backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, white)",
                  color: "var(--brand-primary)",
                }}
              >
                <FileSpreadsheet className="h-5 w-5" aria-hidden />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="text-base font-semibold text-[#0F172A]">
                  Bulk import jobs from CSV
                </Dialog.Title>
                <Dialog.Description className="text-xs text-[#64748B]">
                  Upload a CSV file to create draft job requisitions in bulk.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              type="button"
              disabled={busy}
              aria-label="Close"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#1D2739] text-white transition hover:opacity-90 disabled:opacity-50"
            >
              <X className="h-4 w-4" strokeWidth={2.5} />
            </Dialog.Close>
          </div>
          <div className="job-form-scroll min-h-0 flex-1 overflow-y-auto p-5">
            <BulkDataImport
              kind="jobs"
              variant="modal"
              onSuccess={onSuccess}
              onBusyChange={setBusy}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
