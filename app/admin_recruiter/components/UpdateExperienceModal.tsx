"use client";

import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Plus, Trash2, X } from "lucide-react";
import {
  workerProfileExperienceTitle,
  type WorkerProfileExperienceItem,
} from "@/lib/admin/worker-profile-experience";

type ExperienceDraft = {
  company: string;
  position: string;
  start_date: string;
  end_date: string;
  location: string;
  description: string;
};

type UpdateExperienceModalProps = {
  open: boolean;
  workerId: string;
  applicationId?: string | null;
  initialItems?: Array<Partial<WorkerProfileExperienceItem> | Record<string, unknown>>;
  onClose: () => void;
  onSaved?: () => void | Promise<void>;
};

function emptyDraft(): ExperienceDraft {
  return {
    company: "",
    position: "",
    start_date: "",
    end_date: "",
    location: "",
    description: "",
  };
}

function toDraft(
  item: Partial<WorkerProfileExperienceItem> | Record<string, unknown>
): ExperienceDraft {
  return {
    company: typeof item.company === "string" ? item.company : "",
    position: typeof item.position === "string" ? item.position : "",
    start_date: typeof item.start_date === "string" ? item.start_date : "",
    end_date: typeof item.end_date === "string" ? item.end_date : "",
    location: typeof item.location === "string" ? item.location : "",
    description: typeof item.description === "string" ? item.description : "",
  };
}

function fromDraft(draft: ExperienceDraft): WorkerProfileExperienceItem {
  return {
    company: draft.company.trim(),
    position: draft.position.trim(),
    start_date: draft.start_date.trim() || null,
    end_date: draft.end_date.trim() || null,
    location: draft.location.trim() || null,
    description: draft.description.trim() || null,
  };
}

const FIELD_CLASS =
  "mt-1.5 w-full rounded-lg border border-[#D1D5DB] px-3 py-2.5 text-sm text-[#111827] outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[color:color-mix(in_srgb,var(--brand-primary)_20%,transparent)]";

export default function UpdateExperienceModal({
  open,
  workerId,
  applicationId,
  initialItems,
  onClose,
  onSaved,
}: UpdateExperienceModalProps) {
  const [rows, setRows] = useState<ExperienceDraft[]>([emptyDraft()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      setSaving(false);
      return;
    }
    const seeded =
      Array.isArray(initialItems) && initialItems.length > 0
        ? initialItems.map(toDraft)
        : [emptyDraft()];
    setRows(seeded);
  }, [open, initialItems]);

  function updateRow(index: number, patch: Partial<ExperienceDraft>) {
    setRows((current) =>
      current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row))
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const items = rows
      .map(fromDraft)
      .filter((item) => item.company || item.position || item.description);
    for (const [index, item] of items.entries()) {
      if (!item.company || !item.position) {
        toast.error(`Experience entry ${index + 1} needs both company and position.`);
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/admin/worker-profile-experience", {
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
        throw new Error(json.error || "Could not update experience");
      }
      toast.success("Experience updated");
      await onSaved?.();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not update experience";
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
          <h2 className="text-xl font-semibold text-[#1F2937]">Update Experience</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-black text-white"
            aria-label="Close update experience modal"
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
              const heading = workerProfileExperienceTitle(
                { position: row.position, company: row.company },
                `Experience ${index + 1}`
              );
              return (
                <div
                  key={`experience-row-${index}`}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4"
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="text-sm font-semibold text-[#111827]">{heading}</div>
                    {rows.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setRows((current) =>
                            current.filter((_, rowIndex) => rowIndex !== index)
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C]"
                        aria-label={`Remove experience entry ${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-medium text-[#374151]">
                      Position / Job title
                      <input
                        type="text"
                        value={row.position}
                        onChange={(event) => updateRow(index, { position: event.target.value })}
                        placeholder="e.g. Warehouse Staff"
                        className={FIELD_CLASS}
                        maxLength={160}
                        required
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#374151]">
                      Company
                      <input
                        type="text"
                        value={row.company}
                        onChange={(event) => updateRow(index, { company: event.target.value })}
                        placeholder="e.g. Acme Logistics"
                        className={FIELD_CLASS}
                        maxLength={200}
                        required
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#374151]">
                      Start date
                      <input
                        type="text"
                        value={row.start_date}
                        onChange={(event) => updateRow(index, { start_date: event.target.value })}
                        placeholder="e.g. Jan 2022"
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
                        placeholder="e.g. Present"
                        className={FIELD_CLASS}
                        maxLength={40}
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#374151] sm:col-span-2">
                      Location
                      <input
                        type="text"
                        value={row.location}
                        onChange={(event) => updateRow(index, { location: event.target.value })}
                        className={FIELD_CLASS}
                        maxLength={120}
                      />
                    </label>
                    <label className="block text-xs font-medium text-[#374151] sm:col-span-2">
                      Description
                      <textarea
                        value={row.description}
                        onChange={(event) => updateRow(index, { description: event.target.value })}
                        placeholder="One bullet per line"
                        rows={5}
                        className={`${FIELD_CLASS} resize-y`}
                        maxLength={4000}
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
              Add experience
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
              {saving ? "Saving..." : "Save experience"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
