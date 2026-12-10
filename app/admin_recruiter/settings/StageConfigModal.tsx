"use client";

import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, ChevronUp, History, Pencil, Trash2, X } from "lucide-react";
import type {
  ApplicationStatusUsage,
  ApplicationStatusVersionRecord,
} from "@/lib/jobs/application-statuses/types";
import {
  parseReasonCodeList,
  preferredReasonCodeLane,
  type ReasonCodeLane,
} from "@/lib/jobs/application-statuses/stage-reason-codes";
import {
  STAGE_STATUS_LANES,
  type StageStatusLane,
} from "@/lib/jobs/application-statuses/stage-status-lanes";
import { PRE_HIRE_STAGE_SUMMARIES, type StageConfigDraft } from "./pre-hire-stage-draft";
import SettingsSelect from "./SettingsSelect";

const LANE_LABEL: Record<StageStatusLane, string> = {
  happy_path: "Primary",
  alternate: "Alternate",
  closed: "Closing",
};

const SECTION_COPY: Record<StageStatusLane, { title: string; empty: string }> = {
  happy_path: {
    title: "Recommended (Primary)",
    empty: "No recommended statuses yet.",
  },
  alternate: {
    title: "Alternate",
    empty: "No alternate statuses. This category is optional.",
  },
  closed: {
    title: "Closing",
    empty: "No closing statuses. This category is optional.",
  },
};

const fieldClass =
  "h-10 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8] transition focus:border-[#012352] focus:ring-2 focus:ring-[color:color-mix(in_srgb,#012352_16%,transparent)] disabled:bg-[#F8FAFC]";

const iconBtnClass =
  "inline-flex size-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-40 max-[449px]:size-7";

const secondaryBtnClass =
  "inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-sm font-semibold text-[#012352] transition hover:bg-[#F8FAFC] disabled:opacity-50";

function cloneDraft(draft: StageConfigDraft): StageConfigDraft {
  return {
    lanes: {
      happy_path: draft.lanes.happy_path.map((status) => ({ ...status })),
      alternate: draft.lanes.alternate.map((status) => ({ ...status })),
      closed: draft.lanes.closed.map((status) => ({ ...status })),
    },
    reasonCodes: {
      alternate: [...draft.reasonCodes.alternate],
      closed: [...draft.reasonCodes.closed],
    },
  };
}

function draftSignature(draft: StageConfigDraft): string {
  return JSON.stringify({
    lanes: {
      happy_path: draft.lanes.happy_path.map((status) => ({ id: status.id, name: status.name })),
      alternate: draft.lanes.alternate.map((status) => ({ id: status.id, name: status.name })),
      closed: draft.lanes.closed.map((status) => ({ id: status.id, name: status.name })),
    },
    reasonCodes: draft.reasonCodes,
  });
}

function placedIds(draft: StageConfigDraft): Set<string> {
  return new Set(
    STAGE_STATUS_LANES.flatMap((lane) => draft.lanes[lane].map((status) => status.id))
  );
}

export function StatusCountPills({
  counts,
}: {
  counts: Record<StageStatusLane, number>;
}) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {STAGE_STATUS_LANES.map((lane) => (
        <span
          key={lane}
          className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] px-2.5 py-1 text-xs leading-4 text-[#64748B]"
        >
          <span className="font-semibold tabular-nums text-[#0F172A]">{counts[lane]}</span>
          {LANE_LABEL[lane]}
        </span>
      ))}
    </span>
  );
}

export function StageConfigModal({
  stage,
  stageLabel,
  summary,
  initial,
  catalog,
  reasonSuggestions,
  canManage,
  saving,
  saveError,
  inheritsDefault,
  workflowName,
  onClose,
  onSave,
  onInspectStatus,
  onDeleteStatus,
}: {
  stage: string;
  /** Display name when it differs from the stored stage key (SMB wording). */
  stageLabel?: string;
  summary: string;
  initial: StageConfigDraft;
  catalog: Array<{ id: string; name: string }>;
  reasonSuggestions: Record<ReasonCodeLane, string[]>;
  canManage: boolean;
  saving: boolean;
  saveError: string | null;
  inheritsDefault: boolean;
  workflowName: string | null;
  onClose: () => void;
  onSave: (draft: StageConfigDraft) => void;
  onInspectStatus?: (statusId: string) => Promise<{
    versions: ApplicationStatusVersionRecord[];
    usage: ApplicationStatusUsage;
  }>;
  onDeleteStatus?: (statusId: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => cloneDraft(initial));
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [statusDrafts, setStatusDrafts] = useState<Record<StageStatusLane, string>>({
    happy_path: "",
    alternate: "",
    closed: "",
  });
  const [statusErrors, setStatusErrors] = useState<Partial<Record<StageStatusLane, string>>>({});
  const [pendingReasons, setPendingReasons] = useState<Record<ReasonCodeLane, boolean>>({
    alternate: false,
    closed: false,
  });
  const [saveHint, setSaveHint] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [historyVersions, setHistoryVersions] = useState<ApplicationStatusVersionRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteUsage, setDeleteUsage] = useState<ApplicationStatusUsage | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const baseline = useMemo(() => draftSignature(initial), [initial]);
  const dirty = draftSignature(draft) !== baseline;

  function requestClose() {
    if (saving) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }

  function move(lane: StageStatusLane, index: number, delta: number) {
    setDraft((current) => {
      const next = cloneDraft(current);
      const target = index + delta;
      const rows = next.lanes[lane];
      if (target < 0 || target >= rows.length) return current;
      const [row] = rows.splice(index, 1);
      rows.splice(target, 0, row);
      return next;
    });
  }

  function changeLane(statusId: string, from: StageStatusLane, to: StageStatusLane) {
    if (from === to) return;
    setDraft((current) => {
      const row = current.lanes[from].find((status) => status.id === statusId);
      if (!row) return current;
      const next = cloneDraft(current);
      next.lanes[from] = next.lanes[from].filter((status) => status.id !== statusId);
      next.lanes[to] = [...next.lanes[to], row];
      return next;
    });
  }

  function removeStatus(lane: StageStatusLane, statusId: string) {
    setDraft((current) => {
      const next = cloneDraft(current);
      next.lanes[lane] = next.lanes[lane].filter((status) => status.id !== statusId);
      return next;
    });
  }

  function beginRename(statusId: string, name: string) {
    setRenamingId(statusId);
    setRenameValue(name);
    setRenameError(null);
  }

  function commitRename(statusId: string) {
    const name = renameValue.trim().replace(/\s+/g, " ");
    if (!name) {
      setRenameError("Enter a status name.");
      return;
    }
    if (name.length > 80) {
      setRenameError("Status names must be 80 characters or fewer.");
      return;
    }
    const duplicateInDraft = STAGE_STATUS_LANES.some((lane) =>
      draft.lanes[lane].some(
        (status) => status.id !== statusId && status.name.toLowerCase() === name.toLowerCase()
      )
    );
    const duplicateInCatalog = catalog.some(
      (status) => status.id !== statusId && status.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicateInDraft || duplicateInCatalog) {
      setRenameError("A status with this name already exists.");
      return;
    }
    setDraft((current) => {
      const next = cloneDraft(current);
      for (const lane of STAGE_STATUS_LANES) {
        next.lanes[lane] = next.lanes[lane].map((status) =>
          status.id === statusId ? { ...status, name } : status
        );
      }
      return next;
    });
    setRenamingId(null);
    setRenameError(null);
  }

  async function openHistory(statusId: string) {
    if (historyFor === statusId) {
      setHistoryFor(null);
      return;
    }
    setHistoryFor(statusId);
    setHistoryVersions([]);
    setHistoryError(null);
    if (!onInspectStatus) {
      setHistoryError("Status history is unavailable.");
      return;
    }
    setHistoryLoading(true);
    try {
      const detail = await onInspectStatus(statusId);
      setHistoryVersions(detail.versions);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not load versions.");
    } finally {
      setHistoryLoading(false);
    }
  }

  function closeDeleteWarning() {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteUsage(null);
    setDeleteError(null);
  }

  async function openDeleteWarning(status: { id: string; name: string }) {
    setDeleteTarget(status);
    setDeleteUsage(null);
    setDeleteError(null);
    if (!onInspectStatus) {
      setDeleteError("Could not check candidates and jobs for this status.");
      return;
    }
    setDeleteLoading(true);
    try {
      const detail = await onInspectStatus(status.id);
      setDeleteUsage(detail.usage);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not check this status.");
    } finally {
      setDeleteLoading(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || !onDeleteStatus || (deleteUsage?.total ?? 1) > 0) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteStatus(deleteTarget.id);
      const removedId = deleteTarget.id;
      setDraft((current) => {
        const next = cloneDraft(current);
        for (const lane of STAGE_STATUS_LANES) {
          next.lanes[lane] = next.lanes[lane].filter((status) => status.id !== removedId);
        }
        return next;
      });
      setDeleteTarget(null);
      setDeleteUsage(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete this status.");
    } finally {
      setDeleting(false);
    }
  }

  function addExisting(lane: StageStatusLane, statusId: string) {
    if (!statusId) return;
    const status = catalog.find((item) => item.id === statusId);
    if (!status) return;
    if (placedIds(draft).has(status.id)) {
      setStatusErrors((current) => ({ ...current, [lane]: `${status.name} is already on this stage.` }));
      return;
    }
    setDraft((current) => {
      const next = cloneDraft(current);
      next.lanes[lane] = [
        ...next.lanes[lane],
        { id: status.id, name: status.name, noteId: null, note: null },
      ];
      return next;
    });
    setStatusErrors((current) => ({ ...current, [lane]: undefined }));
  }

  function addNew(lane: StageStatusLane) {
    const name = statusDrafts[lane].trim().replace(/\s+/g, " ");
    if (!name) {
      setStatusErrors((current) => ({ ...current, [lane]: "Enter a status name." }));
      return;
    }
    if (name.length > 80) {
      setStatusErrors((current) => ({ ...current, [lane]: "Status names must be 80 characters or fewer." }));
      return;
    }
    const existing = catalog.find((status) => status.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      addExisting(lane, existing.id);
      if (!placedIds(draft).has(existing.id)) {
        setStatusDrafts((current) => ({ ...current, [lane]: "" }));
      }
      return;
    }
    const alreadyNamed = STAGE_STATUS_LANES.some((item) =>
      draft.lanes[item].some((status) => status.name.toLowerCase() === name.toLowerCase())
    );
    if (alreadyNamed) {
      setStatusErrors((current) => ({ ...current, [lane]: `${name} is already on this stage.` }));
      return;
    }
    setDraft((current) => {
      const next = cloneDraft(current);
      next.lanes[lane] = [
        ...next.lanes[lane],
        { id: `new-${crypto.randomUUID()}`, name, noteId: null, note: null, isNew: true },
      ];
      return next;
    });
    setStatusDrafts((current) => ({ ...current, [lane]: "" }));
    setStatusErrors((current) => ({ ...current, [lane]: undefined }));
  }

  const sortedCatalog = useMemo(
    () => [...catalog].sort((a, b) => a.name.localeCompare(b.name)),
    [catalog]
  );
  const taken = placedIds(draft);

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[220] bg-[#0F172A]/40" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-[221] flex max-h-[min(860px,calc(100vh-2rem))] w-[min(94vw,40rem)] max-w-[calc(100vw-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-2xl outline-none"
          onEscapeKeyDown={(event) => {
            if (deleteTarget) {
              event.preventDefault();
              closeDeleteWarning();
              return;
            }
            if (!dirty && !saving) return;
            event.preventDefault();
            if (!saving) setConfirmDiscard(true);
          }}
          onPointerDownOutside={(event) => {
            if (deleteTarget) {
              event.preventDefault();
              closeDeleteWarning();
              return;
            }
            if (!dirty && !saving) return;
            event.preventDefault();
            if (!saving) setConfirmDiscard(true);
          }}
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const content = event.currentTarget;
            if (content instanceof HTMLElement) content.focus();
          }}
        >
          <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 max-[449px]:px-4">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#94A3B8]">
                Pre-Hire stage
              </p>
              <Dialog.Title className="mt-1 text-xl font-semibold tracking-tight text-[#0F172A] max-[449px]:text-lg">
                {stageLabel ?? stage}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm leading-5 text-[#64748B]">
                {summary}
                {workflowName ? ` - ${workflowName}` : ""}
              </Dialog.Description>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[#F1F5F9] text-[#64748B] transition hover:bg-[#E2E8F0] hover:text-[#0F172A] disabled:opacity-50"
              aria-label={`Close ${stageLabel ?? stage}`}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-2 max-[449px]:px-4">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm leading-5 text-[#64748B] max-[449px]:px-3">
              Renaming keeps the same status. Candidates and jobs stay on it, and each rename is saved with
              who made the change.
            </div>
            {inheritsDefault ? (
              <p className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm text-[#64748B]">
                This workflow is using the organization default. Saving stores a list for this workflow only.
              </p>
            ) : null}

            <div className="mt-5 space-y-6">
              {STAGE_STATUS_LANES.map((lane) => (
                <section key={lane} className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[#0F172A]">{SECTION_COPY[lane].title}</h3>
                    <span className="inline-flex size-6 items-center justify-center rounded-full bg-[#F1F5F9] text-xs font-semibold tabular-nums text-[#475569]">
                      {draft.lanes[lane].length}
                    </span>
                  </div>
                  {draft.lanes[lane].length === 0 ? (
                    <p className="text-sm text-[#94A3B8]">{SECTION_COPY[lane].empty}</p>
                  ) : (
                    <ol className="space-y-2">
                      {draft.lanes[lane].map((status, index) => (
                        <li
                          key={status.id}
                          className="min-w-0 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5 max-[449px]:px-2.5"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="w-4 shrink-0 text-center text-xs font-medium tabular-nums text-[#94A3B8]">
                              {index + 1}
                            </span>
                            {renamingId === status.id ? (
                              <div className="min-w-0 flex-1">
                                <label className="sr-only" htmlFor={`${lane}-${status.id}-name`}>
                                  New name for {status.name}
                                </label>
                                <input
                                  id={`${lane}-${status.id}-name`}
                                  value={renameValue}
                                  disabled={saving}
                                  maxLength={80}
                                  onChange={(event) => {
                                    setRenameValue(event.target.value);
                                    setRenameError(null);
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                      event.preventDefault();
                                      commitRename(status.id);
                                    }
                                    if (event.key === "Escape") {
                                      event.preventDefault();
                                      setRenamingId(null);
                                      setRenameError(null);
                                    }
                                  }}
                                  className={fieldClass}
                                />
                              </div>
                            ) : (
                              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#0F172A]">
                                {status.name}
                              </span>
                            )}
                            {canManage ? (
                              <span className="flex w-full min-w-0 flex-wrap items-center gap-1 max-[449px]:gap-0.5 sm:ml-0 sm:w-auto sm:shrink-0 sm:gap-1.5">
                                {renamingId === status.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => commitRename(status.id)}
                                      className="inline-flex h-8 items-center rounded-lg bg-[#012352] px-3 text-xs font-semibold text-white disabled:opacity-40"
                                    >
                                      Apply status name
                                    </button>
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => {
                                        setRenamingId(null);
                                        setRenameError(null);
                                      }}
                                      className="inline-flex h-8 items-center rounded-lg border border-[#E2E8F0] px-3 text-xs font-medium text-[#334155]"
                                    >
                                      Cancel rename
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <SettingsSelect
                                      id={`${lane}-${status.id}-category`}
                                      aria-label={`Category for ${status.name}`}
                                      value={lane}
                                      disabled={saving}
                                      size="sm"
                                      className="w-[5.5rem] shrink-0 sm:w-[7rem]"
                                      triggerClassName="gap-1 px-2 pr-1.5"
                                      dropUp
                                      onChange={(next) =>
                                        changeLane(status.id, lane, next as StageStatusLane)
                                      }
                                      options={[
                                        { value: "happy_path", label: "Primary" },
                                        { value: "alternate", label: "Alternate" },
                                        { value: "closed", label: "Closing" },
                                      ]}
                                    />
                                    <button
                                      type="button"
                                      aria-label={`Rename ${status.name}`}
                                      disabled={saving}
                                      onClick={() => beginRename(status.id, status.name)}
                                      className={iconBtnClass}
                                    >
                                      <Pencil className="size-3.5" aria-hidden />
                                    </button>
                                    {status.isNew ? null : (
                                      <button
                                        type="button"
                                        aria-label={`Version history for ${status.name}`}
                                        disabled={saving}
                                        onClick={() => void openHistory(status.id)}
                                        className={iconBtnClass}
                                      >
                                        <History className="size-3.5" aria-hidden />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Move ${status.name} up`}
                                      disabled={saving || index === 0}
                                      onClick={() => move(lane, index, -1)}
                                      className={iconBtnClass}
                                    >
                                      <ChevronUp className="size-3.5" aria-hidden />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Move ${status.name} down`}
                                      disabled={saving || index === draft.lanes[lane].length - 1}
                                      onClick={() => move(lane, index, 1)}
                                      className={iconBtnClass}
                                    >
                                      <ChevronDown className="size-3.5" aria-hidden />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Remove ${status.name} from this stage`}
                                      disabled={saving}
                                      onClick={() => removeStatus(lane, status.id)}
                                      className={iconBtnClass}
                                    >
                                      <X className="size-3.5" aria-hidden />
                                    </button>
                                    {status.isNew ? null : (
                                      <button
                                        type="button"
                                        aria-label={`Delete ${status.name}`}
                                        disabled={saving}
                                        onClick={() => void openDeleteWarning(status)}
                                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#FECACA] bg-white text-[#B91C1C] transition hover:bg-[#FEF2F2] disabled:opacity-40 max-[449px]:size-7"
                                      >
                                        <Trash2 className="size-3.5" aria-hidden />
                                      </button>
                                    )}
                                  </>
                                )}
                              </span>
                            ) : null}
                          </div>
                          {renamingId === status.id ? (
                            <p className="mt-2 pl-6 text-xs text-[#64748B]">
                              Saving renames this status. Candidates and jobs keep the same status.
                              {renameError ? (
                                <span className="mt-1 block text-[#B42318]" role="alert">
                                  {renameError}
                                </span>
                              ) : null}
                            </p>
                          ) : null}
                          {historyFor === status.id ? (
                            <StatusVersionList
                              loading={historyLoading}
                              error={historyError}
                              versions={historyVersions}
                              pendingName={
                                catalog.find((item) => item.id === status.id)?.name === status.name
                                  ? null
                                  : status.name
                              }
                            />
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  )}
                  {canManage ? (
                    <div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <label className="sr-only" htmlFor={`${lane}-new-status`}>
                          New {LANE_LABEL[lane].toLowerCase()} status
                        </label>
                        <input
                          id={`${lane}-new-status`}
                          value={statusDrafts[lane]}
                          disabled={saving}
                          maxLength={80}
                          placeholder="New Status"
                          onChange={(event) => {
                            const value = event.target.value;
                            setStatusDrafts((current) => ({ ...current, [lane]: value }));
                            setStatusErrors((current) => ({ ...current, [lane]: undefined }));
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              addNew(lane);
                            }
                          }}
                          className={fieldClass}
                        />
                        <button
                          type="button"
                          disabled={saving || !statusDrafts[lane].trim()}
                          onClick={() => addNew(lane)}
                          className={secondaryBtnClass}
                        >
                          Add
                        </button>
                        <SettingsSelect
                          id={`${lane}-existing-status`}
                          aria-label={`Add an existing status to ${LANE_LABEL[lane]}`}
                          value=""
                          disabled={saving || sortedCatalog.length === 0}
                          className="sm:w-44"
                          dropUp
                          displayLabel={
                            sortedCatalog.length === 0 ? "No existing statuses" : "Add Existing"
                          }
                          onChange={(next) => {
                            if (next) addExisting(lane, next);
                          }}
                          options={sortedCatalog.map((status) => ({
                            value: status.id,
                            label: taken.has(status.id)
                              ? `${status.name} · on this stage`
                              : status.name,
                            disabled: taken.has(status.id),
                          }))}
                        />
                      </div>
                      {statusErrors[lane] ? (
                        <p className="mt-1.5 text-xs text-[#B42318]" role="alert">
                          {statusErrors[lane]}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {lane === "happy_path" ? null : (
                    <ReasonCodeSection
                      lane={lane}
                      codes={draft.reasonCodes[lane]}
                      otherCodes={draft.reasonCodes[lane === "alternate" ? "closed" : "alternate"]}
                      suggestions={reasonSuggestions[lane]}
                      canManage={canManage}
                      saving={saving}
                      onChange={(codes) =>
                        setDraft((current) => ({
                          ...current,
                          reasonCodes: { ...current.reasonCodes, [lane]: codes },
                        }))
                      }
                      onPendingChange={(pending) =>
                        setPendingReasons((current) =>
                          current[lane] === pending ? current : { ...current, [lane]: pending }
                        )
                      }
                    />
                  )}
                </section>
              ))}
            </div>
          </div>

          <div className="border-t border-[#E5E7EB] bg-white px-6 py-4 max-[449px]:px-4">
            {saveError || saveHint ? (
              <p className="mb-3 text-sm text-[#B42318]" role="alert">
                {saveError || saveHint}
              </p>
            ) : null}
            {confirmDiscard ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-[#0F172A]">Discard unsaved changes?</p>
                <span className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="inline-flex h-10 items-center rounded-xl border border-[#E2E8F0] bg-white px-4 text-sm font-semibold text-[#334155]"
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-10 items-center rounded-xl bg-[#012352] px-4 text-sm font-semibold text-white"
                  >
                    Discard
                  </button>
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={requestClose}
                  className="inline-flex h-10 items-center rounded-xl border border-[#E2E8F0] bg-white px-4 text-sm font-semibold text-[#0F172A] disabled:opacity-50"
                >
                  Cancel
                </button>
                {canManage ? (
                  <button
                    type="button"
                    disabled={saving || !dirty}
                    onClick={() => {
                      const pendingStatus = STAGE_STATUS_LANES.some((lane) => statusDrafts[lane].trim());
                      if (renamingId || pendingStatus || pendingReasons.alternate || pendingReasons.closed) {
                        setSaveHint("Add or clear the open field before saving.");
                        return;
                      }
                      setSaveHint(null);
                      onSave(draft);
                    }}
                    className="inline-flex h-10 min-w-[140px] items-center justify-center rounded-xl bg-[#012352] px-5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save Changes"}
                  </button>
                ) : (
                  <p className="text-xs text-[#64748B]">Only administrators can edit this stage.</p>
                )}
              </div>
            )}
          </div>
          {deleteTarget ? (
            <StatusDeleteWarning
              name={deleteTarget.name}
              loading={deleteLoading}
              deleting={deleting}
              error={deleteError}
              usage={deleteUsage}
              onClose={closeDeleteWarning}
              onConfirm={() => void confirmDelete()}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function versionAction(version: ApplicationStatusVersionRecord): string {
  if (version.previousName && version.previousName !== version.name) {
    return `Renamed from ${version.previousName}`;
  }
  return version.versionNumber === 1 ? "Created" : "Edited";
}

function formatEditedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function StatusVersionList({
  loading,
  error,
  versions,
  pendingName,
}: {
  loading: boolean;
  error: string | null;
  versions: ApplicationStatusVersionRecord[];
  pendingName: string | null;
}) {
  return (
    <div className="mt-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Versions</p>
      {pendingName ? (
        <p className="mt-1 text-xs text-[#334155]">
          {pendingName} is saved as the next version when you save this stage.
        </p>
      ) : null}
      {loading ? <p className="mt-1 text-xs text-[#64748B]">Loading versions…</p> : null}
      {error ? (
        <p className="mt-1 text-xs text-[#B42318]" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && !error && versions.length === 0 ? (
        <p className="mt-1 text-xs text-[#64748B]">No saved versions yet.</p>
      ) : null}
      {!loading && !error && versions.length > 0 ? (
        <ol className="mt-1 space-y-1.5">
          {versions.map((version) => (
            <li key={version.id} className="text-xs leading-5 text-[#334155]">
              <span className="font-semibold text-[#0F172A]">v{version.versionNumber}</span>
              {" · "}
              {version.name}
              {" · "}
              {versionAction(version)}
              {" · "}
              {version.editedByName ?? "System"}
              {" · "}
              {formatEditedAt(version.editedAt)}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function StatusDeleteWarning({
  name,
  loading,
  deleting,
  error,
  usage,
  onClose,
  onConfirm,
}: {
  name: string;
  loading: boolean;
  deleting: boolean;
  error: string | null;
  usage: ApplicationStatusUsage | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const blocked = (usage?.total ?? 0) > 0;
  const hiddenCount = usage ? Math.max(0, usage.total - usage.records.length) : 0;
  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-white">
      <div className="border-b border-[#FECACA] bg-[#FEF2F2] px-5 py-4">
        <h3 className="text-base font-semibold text-[#991B1B]">
          {blocked ? `${name} will not be deleted` : `Delete ${name}?`}
        </h3>
        <p className="mt-1 text-sm leading-5 text-[#7F1D1D]">
          {loading
            ? "Checking candidates and jobs tied to this status…"
            : blocked
              ? `This status stays so these candidate and job records are not lost. Rename it if the label should change.`
              : "No candidates or jobs use this status. Deleting removes it from the catalog."}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {error ? (
          <p className="text-sm text-[#B42318]" role="alert">
            {error}
          </p>
        ) : null}
        {usage && usage.records.length > 0 ? (
          <ul className="divide-y divide-[#FECACA] rounded-lg border border-[#FECACA]">
            {usage.records.map((record) => (
              <li key={record.applicationId} className="px-3 py-2 text-sm text-[#0F172A]">
                {record.workerId ? (
                  <a
                    href={`/admin_recruiter/new/profile/${record.workerId}`}
                    className="font-medium text-[#012352] underline"
                  >
                    {record.candidateName}
                  </a>
                ) : (
                  <span className="font-medium">{record.candidateName}</span>
                )}
                <span className="text-[#64748B]"> · </span>
                <a href={`/admin_recruiter/jobs/${record.jobId}`} className="text-[#012352] underline">
                  {record.jobTitle}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {hiddenCount > 0 ? (
          <p className="mt-2 text-xs text-[#64748B]">
            And {hiddenCount} more {hiddenCount === 1 ? "application" : "applications"} on this status.
          </p>
        ) : null}
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-[#E5E7EB] px-6 py-4">
        <button
          type="button"
          disabled={deleting}
          onClick={onClose}
          className="inline-flex h-10 items-center rounded-xl border border-[#E2E8F0] bg-white px-4 text-sm font-semibold text-[#0F172A] disabled:opacity-50"
        >
          {blocked ? "Keep status" : "Cancel"}
        </button>
        {blocked || loading || error ? null : (
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className="inline-flex h-10 items-center rounded-xl bg-[#991B1B] px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {deleting ? "Deleting…" : "Delete status"}
          </button>
        )}
      </div>
    </div>
  );
}

function ReasonCodeSection({
  lane,
  codes,
  otherCodes,
  suggestions,
  canManage,
  saving,
  onChange,
  onPendingChange,
}: {
  lane: ReasonCodeLane;
  codes: string[];
  otherCodes: string[];
  suggestions: string[];
  canManage: boolean;
  saving: boolean;
  onChange: (codes: string[]) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const otherLabel = lane === "alternate" ? "Closing" : "Alternate";
  const typed = query.trim().replace(/\s+/g, " ");
  const matches = suggestions.filter((code) => {
    if (codes.some((item) => item.toLowerCase() === code.toLowerCase())) return false;
    if (!typed) return false;
    return code.toLowerCase().includes(typed.toLowerCase());
  });

  function add(value: string) {
    const next = value.trim().replace(/\s+/g, " ");
    if (!next) return;
    if (next.length > 80) {
      setError("Reason codes must be 80 characters or fewer.");
      return;
    }
    if (codes.length >= 30) {
      setError("This section can have 30 reason codes.");
      return;
    }
    if (codes.some((item) => item.toLowerCase() === next.toLowerCase())) {
      setError("Already in this section.");
      return;
    }
    if (otherCodes.some((item) => item.toLowerCase() === next.toLowerCase())) {
      setError(`Already listed under ${otherLabel}.`);
      return;
    }
    const preferred = preferredReasonCodeLane(next);
    if (preferred && preferred !== lane) {
      setError(`${next} belongs with ${preferred === "alternate" ? "Alternate" : "Closing"}.`);
      return;
    }
    const known =
      suggestions.find((item) => item.toLowerCase() === next.toLowerCase()) ??
      codes.find((item) => item.toLowerCase() === next.toLowerCase());
    onChange(parseReasonCodeList([...codes, known ?? next]));
    setQuery("");
    setError(null);
    onPendingChange?.(false);
  }

  return (
    <div className="space-y-3 border-t border-[#EEF2F6] pt-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-[#0F172A]">Reason codes</h4>
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-[#F1F5F9] text-xs font-semibold tabular-nums text-[#475569]">
          {codes.length}
        </span>
      </div>
      {codes.length === 0 ? (
        <p className="text-sm text-[#94A3B8]">No reason codes.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {codes.map((code) => (
            <li
              key={code}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#F1F5F9] py-1 pl-3 pr-1.5 text-xs font-medium text-[#0F172A]"
            >
              <span className="truncate">{code}</span>
              {canManage ? (
                <button
                  type="button"
                  aria-label={`Remove ${code}`}
                  disabled={saving}
                  onClick={() => onChange(codes.filter((item) => item !== code))}
                  className="inline-flex size-5 items-center justify-center rounded-full text-[#64748B] hover:bg-white hover:text-[#0F172A] disabled:opacity-40"
                >
                  <X className="size-3" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <div>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor={`${lane}-reason-search`}>
              Search or add {lane === "alternate" ? "an alternate" : "a closing"} reason code
            </label>
            <input
              id={`${lane}-reason-search`}
              value={query}
              disabled={saving}
              maxLength={80}
              placeholder="Search or add a reason code"
              onChange={(event) => {
                const value = event.target.value;
                setQuery(value);
                setError(null);
                onPendingChange?.(Boolean(value.trim()));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  add(typed);
                }
              }}
              className={fieldClass}
            />
            <button
              type="button"
              disabled={saving || !typed}
              onClick={() => add(typed)}
              className={secondaryBtnClass}
            >
              Add
            </button>
          </div>
          {typed && matches.length > 0 ? (
            <ul className="mt-2 max-h-28 overflow-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
              {matches.slice(0, 6).map((code) => (
                <li key={code}>
                  <button
                    type="button"
                    onClick={() => add(code)}
                    className="block w-full px-3 py-2 text-left text-sm text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    {code}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {error ? (
            <p className="mt-1.5 text-xs text-[#B42318]" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function stageSummary(stage: string): string {
  if (Object.prototype.hasOwnProperty.call(PRE_HIRE_STAGE_SUMMARIES, stage)) {
    return PRE_HIRE_STAGE_SUMMARIES[stage as keyof typeof PRE_HIRE_STAGE_SUMMARIES];
  }
  return "Pre-Hire stage";
}
