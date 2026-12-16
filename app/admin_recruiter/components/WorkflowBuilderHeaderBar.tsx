"use client";

import { useEffect, useMemo, useState } from "react";
import { History, Loader2, Pencil, Redo2, Save } from "lucide-react";
import { useOptionalWorkflowDashboardHeader } from "@/app/admin_recruiter/components/WorkflowDashboardHeaderContext";
import { useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";

const TEXT_PRIMARY = "#101828";
const CARD_BORDER = "#D0D5DD";

const HEADER_ICON = "h-4 w-4 max-[999px]:h-[9px] max-[999px]:w-[9px]";
const HEADER_BTN_ICON =
  "inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-white transition hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:opacity-40 max-[999px]:h-6 max-[999px]:w-6 max-[999px]:rounded-md";
const HEADER_ACTION_BTN =
  "inline-flex h-9 items-center rounded-lg border bg-white px-3 text-sm font-medium transition hover:bg-[#fafafa] disabled:cursor-not-allowed disabled:opacity-70 max-[999px]:h-6 max-[999px]:gap-1 max-[999px]:rounded-md max-[999px]:px-2 max-[999px]:text-[11px] leading-none";

function SaveTemplateHeaderButton({
  saving,
  disabled,
  onClick,
}: {
  saving: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={saving || disabled}
      className={HEADER_ACTION_BTN}
      style={{ borderColor: CARD_BORDER, color: TEXT_PRIMARY }}
      aria-busy={saving}
      aria-label={saving ? "Saving template" : "Save as template"}
    >
      {saving ? (
        <Loader2 className={`${HEADER_ICON} animate-spin`} style={{ color: "var(--brand-primary)" }} />
      ) : (
        <Save className={HEADER_ICON} />
      )}
      <span className="hidden min-[1000px]:inline">{saving ? "Saving…" : "Save as template"}</span>
    </button>
  );
}

export function DraftPublishToggle({
  isDraft,
  savingPublish,
  disabled,
  onPublish,
}: {
  isDraft: boolean;
  savingPublish?: boolean;
  disabled?: boolean;
  onPublish: () => void;
}) {
  if (!isDraft) {
    return (
      <span
        className="inline-flex h-9 items-center rounded-full px-3 text-xs font-semibold text-white max-[999px]:h-6 max-[999px]:px-2 max-[999px]:text-[10px] max-[999px]:leading-none"
        style={{
          background:
            "linear-gradient(90deg, var(--brand-primary) 0%, color-mix(in srgb, var(--brand-primary) 70%, white) 100%)",
        }}
        aria-label="Published workflow"
      >
        Published
      </span>
    );
  }

  return (
    <div
      className="inline-flex h-9 items-center rounded-full border p-0.5 max-[999px]:h-6 max-[999px]:p-0.5"
      style={{ borderColor: CARD_BORDER, backgroundColor: "#F9FAFB" }}
      role="group"
      aria-label="Workflow status"
    >
      <span
        className="rounded-full px-3 py-1 text-xs font-semibold text-white transition-colors max-[999px]:px-2 max-[999px]:py-0.5 max-[999px]:text-[10px] max-[999px]:leading-none"
        style={{
          background:
            "linear-gradient(90deg, var(--brand-primary) 0%, color-mix(in srgb, var(--brand-primary) 70%, white) 100%)",
        }}
      >
        Draft
      </span>
      <button
        type="button"
        onClick={onPublish}
        disabled={disabled || savingPublish || !isDraft}
        className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 max-[999px]:px-2 max-[999px]:py-0.5 max-[999px]:text-[10px] max-[999px]:leading-none ${
          !isDraft ? "text-white" : "text-[#667085] hover:text-(--brand-primary)"
        }`}
        style={
          !isDraft
            ? {
                background:
                  "linear-gradient(90deg, var(--brand-primary) 0%, color-mix(in srgb, var(--brand-primary) 70%, white) 100%)",
              }
            : undefined
        }
      >
        {savingPublish ? (
          <span className="inline-flex items-center gap-1.5 max-[999px]:gap-0.5">
            <Loader2 className={`${HEADER_ICON} animate-spin`} />
            <span className="max-[999px]:hidden">Publish</span>
          </span>
        ) : (
          "Publish"
        )}
      </button>
    </div>
  );
}

export function useWorkflowBuilderHeaderChrome() {
  const ctx = useOptionalWorkflowDashboardHeader();
  const config = ctx?.headerConfig;
  const isSmbEdition = useSeededTenantEdition() === "smb";
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(config?.title ?? "");

  useEffect(() => {
    if (!editingTitle && config?.title) {
      setTitleDraft(config.title);
    }
  }, [config?.title, editingTitle]);

  return useMemo(() => {
    if (!config || !ctx) {
      return { center: null, right: null };
    }

    const center = (
      <div className="flex min-w-0 max-w-full items-center justify-start gap-1.5 min-[1000px]:gap-2">
        {config.editableTitle && editingTitle ? (
          <input
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              const next = titleDraft.trim();
              setEditingTitle(false);
              if (!next || next === config.title) return;
              void Promise.resolve(ctx.onTitleChange?.(next));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                setTitleDraft(config.title);
                setEditingTitle(false);
              }
            }}
            autoFocus
            className="max-w-[min(420px,50vw)] rounded-md border px-2 py-1 text-center text-base font-semibold leading-6 outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--brand-primary)_25%,transparent)] max-[999px]:max-w-[38vw] max-[999px]:px-1.5 max-[999px]:py-0.5 max-[999px]:text-xs max-[999px]:leading-4"
            style={{ borderColor: CARD_BORDER, color: TEXT_PRIMARY }}
            aria-label="Workflow name"
          />
        ) : (
          <>
            <h1
              className="truncate text-base font-semibold leading-6 min-[1000px]:text-lg min-[1000px]:leading-7 max-[999px]:text-xs max-[999px]:leading-4"
              style={{ color: TEXT_PRIMARY }}
            >
              {config.title}
            </h1>
            {config.editableTitle ? (
              <button
                type="button"
                onClick={() => setEditingTitle(true)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#98A2B3] transition hover:bg-[#F9FAFB] hover:text-(--brand-primary) max-[999px]:h-[18px] max-[999px]:w-[18px]"
                aria-label="Edit workflow name"
              >
                <Pencil className={HEADER_ICON} />
              </button>
            ) : null}
          </>
        )}
        {config.onEmploymentTypeChange && !config.viewOnly ? (
          <div className="inline-flex shrink-0 items-center gap-1">
            <span className="sr-only">Employment type</span>
            <select
              value={config.employmentType === "W2" || config.employmentType === "1099" || config.employmentType === "RNR" ? config.employmentType : ""}
              onChange={(event) => {
                const next = event.target.value;
                if (next === "W2" || next === "1099" || next === "RNR") {
                  config.onEmploymentTypeChange?.(next);
                }
              }}
              className="max-w-[min(160px,28vw)] truncate rounded-full px-2.5 py-0.5 text-xs font-semibold outline-none max-[999px]:max-w-[24vw] max-[999px]:px-1.5 max-[999px]:text-[10px]"
              style={{
                backgroundColor: "color-mix(in srgb, var(--brand-primary) 14%, white)",
                color: "var(--brand-primary)",
                border: "1px solid color-mix(in srgb, var(--brand-primary) 28%, white)",
              }}
              aria-label="Workflow employment type"
              title={config.metaLabel || "Employment type"}
            >
              <option value="" disabled>
                Type
              </option>
              <option value="W2">W2</option>
              <option value="1099">1099</option>
              {/* FSD J9 / BUG-536: Recruit and Release is Staffing-only. Keep a legacy RNR value visible so it is not silently blanked. */}
              {!isSmbEdition || config.employmentType === "RNR" ? <option value="RNR">RNR</option> : null}
            </select>
            <details className="relative">
              <summary aria-label="Employment type help" className="cursor-pointer rounded-full px-1.5 text-xs text-[#475467]">?</summary>
              <p role="note" className="absolute right-0 top-full z-50 mt-2 w-64 max-w-[70vw] rounded-lg border border-[#D0D5DD] bg-white p-3 text-xs font-normal text-[#344054] shadow-lg">
                {isSmbEdition
                  ? "Choose W2 for employees or 1099 for contractors, and use that same type in the workflow mapping."
                  : <>For EOR placements, choose the worker&apos;s W2 or 1099 payroll type here and use that same type in the workflow mapping. EOR is selected as the job&apos;s placement model. Choose RNR for Recruit and Release jobs.</>}
              </p>
            </details>
          </div>
        ) : config.metaLabel ? (
          <span
            className="inline-flex max-w-[min(280px,32vw)] shrink-0 truncate rounded-full px-2.5 py-0.5 text-xs font-semibold max-[999px]:max-w-[24vw] max-[999px]:px-1.5 max-[999px]:text-[10px]"
            style={{
              backgroundColor: "color-mix(in srgb, var(--brand-primary) 14%, white)",
              color: "var(--brand-primary)",
              border: "1px solid color-mix(in srgb, var(--brand-primary) 28%, white)",
            }}
            title={config.metaLabel}
          >
            {config.metaLabel}
          </span>
        ) : null}
      </div>
    );

    const right = (
      <div className="flex shrink-0 flex-nowrap items-center justify-end gap-1 min-[1000px]:gap-2">
        <button
          type="button"
          onClick={ctx.undo}
          disabled={!ctx.canUndo || config.savingTemplate || config.savingPublish || config.viewOnly}
          className={HEADER_BTN_ICON}
          style={{ borderColor: CARD_BORDER, color: TEXT_PRIMARY }}
          aria-label="Undo"
          title="Undo"
        >
          <History className={HEADER_ICON} />
        </button>
        <button
          type="button"
          onClick={ctx.redo}
          disabled={!ctx.canRedo || config.savingTemplate || config.savingPublish || config.viewOnly}
          className={HEADER_BTN_ICON}
          style={{ borderColor: CARD_BORDER, color: TEXT_PRIMARY }}
          aria-label="Redo"
          title="Redo"
        >
          <Redo2 className={HEADER_ICON} />
        </button>
        {!config.viewOnly ? (
          <button
            type="button"
            onClick={() => ctx.onPreview?.()}
            disabled={config.savingTemplate || config.savingPublish}
            className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-semibold transition hover:brightness-[0.97] disabled:cursor-not-allowed disabled:opacity-60 max-[999px]:h-6 max-[999px]:rounded-md max-[999px]:px-2 max-[999px]:text-[11px] max-[999px]:leading-none"
            style={{
              backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, white)",
              color: "var(--brand-primary)",
            }}
          >
            <span className="max-[999px]:hidden">Preview workflow</span>
            <span className="hidden max-[999px]:inline">Preview</span>
          </button>
        ) : null}
        {!config.viewOnly ? (
          <SaveTemplateHeaderButton
            saving={config.savingTemplate === true}
            disabled={config.savingPublish}
            onClick={() => ctx.onSaveTemplate?.()}
          />
        ) : (
          <span
            className="inline-flex h-9 items-center rounded-lg border px-3 text-xs font-semibold max-[999px]:h-6 max-[999px]:rounded-md max-[999px]:px-2 max-[999px]:text-[10px] max-[999px]:leading-none"
            style={{ borderColor: CARD_BORDER, color: TEXT_PRIMARY }}
          >
            View only
          </span>
        )}
        <DraftPublishToggle
          isDraft={config.isDraft}
          savingPublish={config.savingPublish}
          disabled={config.savingTemplate || config.viewOnly}
          onPublish={() => ctx.onPublish?.()}
        />
      </div>
    );

    return { center, right };
  }, [
    config,
    isSmbEdition,
    ctx?.canUndo,
    ctx?.canRedo,
    ctx?.onPreview,
    ctx?.onPublish,
    ctx?.onSaveTemplate,
    ctx?.onTitleChange,
    ctx?.redo,
    ctx?.undo,
    editingTitle,
    titleDraft,
  ]);
}
