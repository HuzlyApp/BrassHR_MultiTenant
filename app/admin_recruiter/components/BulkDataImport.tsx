"use client";
import { useEffect, useRef, useState } from "react";
import { parseImportCsv } from "@/lib/import/csv";
import { validateResumeUploadFile } from "@/lib/resume/validate-resume-upload";
import { putResumeToSignedUrl } from "@/lib/resume/put-signed-resume";

type ImportItem = { label: string; row?: Record<string, string>; file?: File; status: string };
export function BulkDataImport({ kind, jobId, onSuccess, onBusyChange }: { kind: "jobs" | "candidates"; jobId?: string; onSuccess?: () => void; onBusyChange?: (busy: boolean) => void }) {
  const [items, setItems] = useState<ImportItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const template = kind === "jobs" ? 'publicTitle,profession,employmentType,location,description\n' : 'firstName,lastName,email,phone,resumeText,jobId,workCity,workState\n';
  async function selectFiles(files: FileList | null) {
    setError(""); setItems([]);
    try {
      const selected = Array.from(files || []);
      if (!selected.length || selected.length > 300) throw new Error("Select 1–300 resumes, or one CSV file.");
      if (selected.length === 1 && /\.csv$/i.test(selected[0].name)) {
        const rows = parseImportCsv(await selected[0].text());
        const allowed = kind === "jobs" ? ["publicTitle", "profession", "employmentType", "location", "description"] : ["firstName", "lastName", "email", "phone", "resumeText", "jobId", "workCity", "workState"];
        const unsupported = Object.keys(rows[0]).filter(key => !allowed.includes(key));
        if (unsupported.length) throw new Error(`Unsupported columns: ${unsupported.join(", ")}. Use the CSV column template.`);
        for (const [index, row] of rows.entries()) {
          if (kind === "jobs" && !row.publicTitle) throw new Error(`Row ${index + 2}: publicTitle is required.`);
          if (kind === "candidates" && (!row.resumeText || row.resumeText.length < 80)) throw new Error(`Row ${index + 2}: resumeText must contain at least 80 characters of the candidate's resume.`);
          if (kind === "candidates" && !(row.jobId || jobId)) throw new Error(`Row ${index + 2}: choose a job or supply jobId.`);
        }
        setItems(rows.map((row, i) => ({ row, label: `Row ${i + 2}: ${row.publicTitle || [row.firstName, row.lastName].filter(Boolean).join(" ") || "Candidate"}`, status: "Ready" })));
      } else {
        if (kind !== "candidates") throw new Error("Job imports require a CSV file.");
        if (!jobId) throw new Error("Choose a job before importing resumes.");
        for (const file of selected) {
          const invalid = validateResumeUploadFile({ name: file.name, type: file.type, size: file.size });
          if (invalid) throw new Error(`${file.name}: ${invalid}`);
        }
        setItems(selected.map(file => ({ file, label: file.name, status: "Ready" })));
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not read import."); }
  }
  async function run() {
    if (busy || !items.length) return;
    stop.current = false; setBusy(true); onBusyChange?.(true); setError("");
    let next = 0, succeeded = 0;
    const update = (index: number, status: string) => setItems(current => current.map((item, i) => i === index ? { ...item, status } : item));
    async function worker() {
      while (!stop.current && next < items.length) {
        const index = next++, item = items[index];
        if (item.status !== "Ready") continue;
        update(index, "Importing…");
        try {
          let response: Response;
          if (kind === "jobs") {
            const row = item.row!;
            response = await fetch("/api/admin/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save_draft", job: {
              sourceType: "Internal", employmentType: row.employmentType || "W2", publicTitle: row.publicTitle,
              profession: row.profession || null, location: row.location || null, publicDescription: row.description || null,
            } }) });
          } else {
            const body = new FormData();
            const row = item.row || {};
            body.set("jobId", row.jobId || jobId || "");
            if (item.file) {
              const start = await fetch("/api/admin/add-candidate-from-resume/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileName: item.file.name, fileSizeBytes: item.file.size, contentType: item.file.type }) });
              const upload = await start.json();
              if (!start.ok || !upload.uploadUrl || !upload.objectPath) throw new Error(upload.error || "Could not start upload.");
              await putResumeToSignedUrl(upload.uploadUrl, item.file);
              body.set("resumeObjectPath", upload.objectPath);
            } else for (const field of ["resumeText", "firstName", "lastName", "email", "phone", "workCity", "workState"]) if (row[field]) body.set(field, row[field]);
            response = await fetch("/api/admin/add-candidate-from-resume", { method: "POST", body });
          }
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || `Import failed (${response.status}).`);
          succeeded++; update(index, kind === "jobs" ? "Draft created" : "Candidate added");
        } catch (failure) { update(index, failure instanceof Error ? failure.message : "Import failed. Check the list before retrying."); }
      }
    }
    try { await Promise.all(Array.from({ length: Math.min(3, items.length) }, worker)); }
    finally { setBusy(false); onBusyChange?.(false); if (succeeded && kind === "jobs") onSuccess?.(); }
  }
  return <details className="my-3 rounded-lg border border-[#CBD5E1] bg-white p-3" open={busy || items.length > 0 || undefined}>
    <summary className="cursor-pointer text-sm font-medium">Bulk import {kind === "jobs" ? "jobs from CSV" : "candidates from resumes or CSV"}</summary>
    <div className="mt-3 space-y-3 text-sm">
      <p>{kind === "jobs" ? "Imports Internal jobs as unpublished drafts. Review each draft before publishing." : "Select several PDF or DOCX resumes for the selected job, or import candidate rows from CSV. CSV requires the candidate's resumeText; jobId may override the selected job."}</p>
      <a className="underline" download={`${kind}-import-template.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>Download CSV column template</a>
      <label className="block">Choose {kind === "jobs" ? "CSV" : "resumes or CSV"}<input className="mt-1 block max-w-full" type="file" accept={kind === "jobs" ? ".csv" : ".csv,.pdf,.docx"} multiple={kind === "candidates"} disabled={busy} onChange={event => void selectFiles(event.target.files)} /></label>
      {error ? <p role="alert" className="text-red-700">{error}</p> : null}
      {items.length ? <>
        <p role="status">{items.filter(item => ["Candidate added", "Draft created"].includes(item.status)).length} of {items.length} imported. Keep this panel open until complete.</p>
        <ul className="max-h-48 overflow-y-auto">{items.map((item, i) => <li key={i} className="break-words border-b py-1">{item.label} — {item.status}</li>)}</ul>
        <button className="rounded border px-3 py-2 disabled:opacity-50" type="button" disabled={busy || !items.some(item => item.status === "Ready")} onClick={() => void run()}>Import ready items</button>
        {busy ? <button className="ml-2 underline" type="button" onClick={() => { stop.current = true; }}>Stop after current items</button> : null}
        {!busy && kind === "candidates" && items.some(item => item.status === "Candidate added") ? <button type="button" className="ml-2 underline" onClick={onSuccess}>Done and refresh candidate list</button> : null}
      </> : null}
    </div>
  </details>;
}
