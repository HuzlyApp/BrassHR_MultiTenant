"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Trash2, X } from "lucide-react";
import {
  workerProfileEducationTitle,
  type WorkerProfileEducationItem,
} from "@/lib/admin/worker-profile-education";

type EducationDraft = {
  title: string;
  institution: string;
  degree: string;
  field: string;
  start_date: string;
  end_date: string;
  gpa: string;
};

type UpdateEducationModalProps = {
  open: boolean;
  workerId: string;
  applicationId?: string | null;
  initialItems?: Array<Partial<WorkerProfileEducationItem> | Record<string, unknown>>;
  onClose: () => void;
  onSaved?: () => void | Promise<void>;
};

function emptyDraft(): EducationDraft {
  return {
    title: "",
    institution: "",
    degree: "",
    field: "",
    start_date: "",
    end_date: "",
    gpa: "",
  };
}

function toDraft(
  item: Partial<WorkerProfileEducationItem> | Record<string, unknown>
): EducationDraft {
  return {
    title: typeof item.title === "string" ? item.title : "",
    institution: typeof item.institution === "string" ? item.institution : "",
    degree: typeof item.degree === "string" ? item.degree : "",
    field: typeof item.field === "string" ? item.field : "",
    start_date: typeof item.start_date === "string" ? item.start_date : "",
    end_date: typeof item.end_date === "string" ? item.end_date : "",
    gpa: typeof item.gpa === "string" ? item.gpa : "",
  };
}

function fromDraft(draft: EducationDraft): WorkerProfileEducationItem {
  return {
    title: draft.title.trim() || null,
    institution: draft.institution.trim(),
    degree: draft.degree.trim(),
    field: draft.field.trim() || null,
    start_date: draft.start_date.trim() || null,
    end_date: draft.end_date.trim() || null,
    gpa: draft.gpa.trim() || null,
  };
}

const FIELD_CLASS =
  "mt-1.5 w-full rounded-lg border border-[#D1D5DB] px-3 py-2.5 text-sm text-[#111827] outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_20%,transparent)]";

export default function UpdateEducationModal({
  open,
  workerId,
  applicationId,
  initialItems,
  onClose,
  onSaved,
}: UpdateEducationModalProps) {
  const [rows, setRows] = useState<EducationDraft[]>([emptyDraft()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setSaving(false);
      return;
    }
    const seeded = Array.isArray(initialItems) && initialItems.length > 0
      ? initialItems.map(toDraft)
      : [emptyDraft()];
    setRows(seeded);
  }, [open, initialItems]);

  function updateRow(index: number, patch: Partial<EducationDraft>) {
    setRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row))
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const items = rows
      .map(fromDraft)
      .filter((item) => item.title || item.institution || item.degree || item.field);
    for (const [index, item] of items.entries()) {
      if (!item.institution || !item.degree) {
        toast.error(`Education entry ${index + 1} needs both institution and degree.`);
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/worker-profile-education", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workerId,
          applicationId: applicationId || undefined,
          items,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not update education");
      }
      toast.success("Education updated");
      await onSaved?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not update education";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-70 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-[0_18px_38px_rgba(2,8,23,0.2)]">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <h2 className="text-xl font-semibold text-[#1F2937]">Update Education</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-white"
            aria-label="Close update education modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {rows.map((row, index) => {
              const heading = workerProfileEducationTitle(
                { title: row.title, degree: row.degree },
                `Education ${index + 1}`
              );
              return (
              <div
                key={`education-row-${index}`}
                className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4"
              >
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="text-sm font-semibold text-[#111827]">{heading}</div>
                  {rows.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C]"
                      aria-label={`Remove education entry ${index + 1}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-medium text-[#374151] sm:col-span-2">
                    Title
                    <input
                      type="text"
                      value={row.title}
                      onChange={(event) => updateRow(index, { title: event.target.value })}
                      placeholder="e.g. M.S. Computer Science"
                      className={FIELD_CLASS}
                      maxLength={160}
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#374151] sm:col-span-2">
                    Institution
                    <input
                      type="text"
                      value={row.institution}
                      onChange={(event) => updateRow(index, { institution: event.target.value })}
                      className={FIELD_CLASS}
                      maxLength={200}
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#374151]">
                    Degree
                    <input
                      type="text"
                      value={row.degree}
                      onChange={(event) => updateRow(index, { degree: event.target.value })}
                      className={FIELD_CLASS}
                      maxLength={120}
                      required
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#374151]">
                    Field of study
                    <input
                      type="text"
                      value={row.field}
                      onChange={(event) => updateRow(index, { field: event.target.value })}
                      className={FIELD_CLASS}
                      maxLength={120}
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#374151]">
                    Start date
                    <input
                      type="text"
                      value={row.start_date}
                      onChange={(event) => updateRow(index, { start_date: event.target.value })}
                      placeholder="e.g. 2018"
                      className={FIELD_CLASS}
                      maxLength={40}
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#374151]">
                    End date
                    <input
                      type="text"
                      value={row.end_date}
                      onChange={(event) => updateRow(index, { end_date: event.target.value })}
                      placeholder="e.g. 2022"
                      className={FIELD_CLASS}
                      maxLength={40}
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#374151] sm:col-span-2">
                    GPA
                    <input
                      type="text"
                      value={row.gpa}
                      onChange={(event) => updateRow(index, { gpa: event.target.value })}
                      className={FIELD_CLASS}
                      maxLength={20}
                    />
                  </label>
                </div>
              </div>
              );
            })}

            <button
              type="button"
              onClick={() => setRows((current) => [...current, emptyDraft()])}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[color:var(--brand-primary)]"
            >
              <Plus className="h-4 w-4" />
              Add education
            </button>
          </div>

          <div className="flex justify-end gap-3 border-t border-[#E5E7EB] px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-[#D1D5DB] px-4 text-sm font-semibold text-[#374151]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center justify-center rounded-lg bg-[var(--brand-primary)] px-5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save education"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
