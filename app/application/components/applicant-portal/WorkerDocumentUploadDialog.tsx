"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X, FileText } from "lucide-react";
import { WORKER_BTN_PRIMARY } from "./worker-portal-buttons";

export function WorkerDocumentUploadDialog({
  credential,
  children,
  onClose,
  onUpload,
  subtitle,
}: {
  credential?: string;
  children?: ReactNode;
  subtitle?: string;
  onClose: () => void;
  onUpload: (file: File) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const title = credential ? "Upload a replacement" : "Upload a document";
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="m-auto max-h-[90dvh] w-[min(94vw,35rem)] rounded-2xl shadow-2xl backdrop:bg-slate-900/10"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          if (!file) return setError("Choose a file first.");
          if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) return setError("Choose a PDF, JPG or PNG file.");
          if (file.size > 524288) return setError("The file exceeds the 0.5 MB limit.");
          setBusy(true);
          setError("");
          try {
            await onUpload(file);
            onClose();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Upload failed.");
            setBusy(false);
          }
        }}
      >
        <header className="flex items-start justify-between border-b border-slate-100 px-5 pt-4 pb-2">
          <div>
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="text-xs text-slate-500">{credential || subtitle || "Added to My documents"}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            className="p-2 text-slate-500"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>
        <fieldset disabled={busy} className="min-w-0 space-y-5 px-5 pt-3 pb-5 text-xs text-slate-600">
          <label className="block font-medium">
            File (PDF, JPG or PNG)
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm file:mr-2 file:rounded file:border file:bg-slate-50 file:px-2"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
              }}
            />
          </label>
          {file && (
            <p className="break-words">
              <FileText className="mr-1 inline" size={15} />
              {file.name} · {Math.max(1, Math.round(file.size / 1024))} KB
            </p>
          )}
          <p>Limit: 0.5 MB per file.</p>
          {children}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
        </fieldset>
        <footer className="flex justify-end gap-2 border-t border-slate-200 px-5 py-4 text-sm">
          <button
            type="button"
            disabled={busy}
            className="rounded-md border border-slate-200 px-4 py-2"
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" disabled={busy} className={WORKER_BTN_PRIMARY}>
            {busy ? "Uploading…" : "Upload"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
