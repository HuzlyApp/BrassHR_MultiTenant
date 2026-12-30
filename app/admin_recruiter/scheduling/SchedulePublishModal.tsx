"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Phone, Plus, Send, Trash2, Undo2 } from "lucide-react";
import { ListTableCheckbox } from "@/app/admin_recruiter/components/ListTableCheckbox";
import SettingsSelect from "@/app/admin_recruiter/settings/SettingsSelect";
import {
  changeMatchesScope,
  tallyPublishChanges,
  type PublishChangeReview,
  type PublishReviewPayload,
  type PublishScope,
} from "@/lib/scheduling/schedule-publish-shared";

type ChannelState = { push: boolean; sms: boolean; email: boolean };

const EMPTY_REVIEW: PublishReviewPayload = { changes: [], locations: [], departments: [], days: [] };

function changeIcon(changeType: string) {
  if (changeType === "assigned") return { Icon: Check, className: "bg-[#ECFDF5] text-[#047857]" };
  if (changeType === "added" || changeType === "posted" || changeType === "copied") {
    return { Icon: Plus, className: "bg-[#EFF6FF] text-[#1D4ED8]" };
  }
  if (changeType === "call_out") return { Icon: Phone, className: "bg-[#FEF2F2] text-[#B91C1C]" };
  if (changeType === "unassigned" || changeType === "removed" || changeType === "cleared") {
    return { Icon: changeType === "removed" ? Trash2 : Undo2, className: "bg-[#FEF2F2] text-[#B91C1C]" };
  }
  return { Icon: Send, className: "bg-[#F8FAFC] text-[#475569]" };
}

function scopeKey(scope: PublishScope, value: string | null) {
  return scope === "all" || !value ? "all" : `${scope}:${value}`;
}

export function SchedulePublishModal({
  start,
  end,
  isSmb = false,
  onClose,
  onPublished,
}: {
  start: string;
  end: string;
  unpublishedCount?: number;
  isSmb?: boolean;
  onClose: () => void;
  onPublished: (message: string) => void;
}) {
  const [review, setReview] = useState<PublishReviewPayload>(EMPTY_REVIEW);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [scope, setScope] = useState<PublishScope>("all");
  const [scopeValue, setScopeValue] = useState<string | null>(null);
  const [channels, setChannels] = useState<ChannelState>({ push: true, sms: false, email: true });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetch(`/api/admin/scheduling/changes?start=${start}&end=${end}`)
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as PublishReviewPayload & { error?: string };
        if (!response.ok) throw new Error(data.error || "Failed to load changes.");
        if (cancelled) return;
        const next = {
          changes: data.changes ?? [],
          locations: data.locations ?? [],
          departments: data.departments ?? [],
          days: data.days ?? [],
        };
        setReview(next);
        setSelected({});
        setScope("all");
        setScopeValue(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load changes.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [start, end]);

  const selectedChanges = useMemo(
    () => review.changes.filter((change) => Boolean(selected[change.id])),
    [review.changes, selected]
  );
  const scopedChanges = useMemo(
    () =>
      scope === "all" || !scopeValue
        ? review.changes
        : review.changes.filter((change) => changeMatchesScope(change, scope, scopeValue)),
    [review.changes, scope, scopeValue]
  );
  const allSelected =
    scopedChanges.length > 0 && scopedChanges.every((change) => Boolean(selected[change.id]));
  const notifyCount = useMemo(() => {
    if (!channels.push && !channels.sms && !channels.email) return 0;
    return new Set(selectedChanges.flatMap((change) => change.notifyWorkerIds)).size;
  }, [channels.email, channels.push, channels.sms, selectedChanges]);
  const tally = useMemo(() => tallyPublishChanges(selectedChanges), [selectedChanges]);
  const groups = useMemo(() => {
    const map = new Map<string, PublishChangeReview[]>();
    for (const change of review.changes) {
      const key = change.facilityName || "Other changes";
      map.set(key, [...(map.get(key) ?? []), change]);
    }
    return [...map.entries()];
  }, [review.changes]);

  const scopeOptions = useMemo(() => {
    const options = [{ value: "all", label: `Everything (${review.changes.length})` }];
    for (const location of review.locations) {
      options.push({ value: `location:${location.id}`, label: `Location: ${location.name} (${location.count})` });
    }
    for (const department of review.departments) {
      options.push({ value: `department:${department.id}`, label: `Department: ${department.name} (${department.count})` });
    }
    for (const day of review.days) {
      options.push({ value: `day:${day.date}`, label: `Day: ${day.label} (${day.count})` });
    }
    return options;
  }, [review]);

  const scopeMenuMinWidth = Math.max(
    180,
    (Math.max(16, ...scopeOptions.map((option) => option.label.length)) + 4) * 8
  );

  const scopeLabel =
    scope === "all"
      ? ""
      : scopeOptions.find((option) => option.value === scopeKey(scope, scopeValue))?.label.replace(/ \(\d+\)$/, "") ?? "";

  const applyScope = (value: string) => {
    if (value === "all") {
      setScope("all");
      setScopeValue(null);
      setSelected({});
      return;
    }
    const [nextScope, nextValue] = value.split(":") as [PublishScope, string];
    setScope(nextScope);
    setScopeValue(nextValue);
    setSelected(
      Object.fromEntries(review.changes.map((change) => [change.id, changeMatchesScope(change, nextScope, nextValue)]))
    );
  };

  const toggleSelectAll = () => {
    if (scopedChanges.length === 0) return;
    if (allSelected) {
      setSelected({});
      return;
    }
    setSelected(Object.fromEntries(scopedChanges.map((change) => [change.id, true])));
  };

  const publishLabel = selectedChanges.length
    ? `Publish ${selectedChanges.length}${scopeLabel ? ` · ${scopeLabel.replace(/^(Location|Department|Day): /, "")}` : ""}${
        notifyCount && (channels.push || channels.sms || channels.email) ? ` & notify ${notifyCount}` : ""
      }`
    : "Publish";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="schedule-publish-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[min(88vh,780px)] w-full max-w-[660px] flex-col overflow-hidden rounded-[16px] bg-white shadow-2xl"
      >
        <div className="border-b border-[#F1F5F9] px-6 pb-4 pt-6">
          <h2 id="schedule-publish-title" className="text-[20px] font-bold tracking-[-0.02em] text-[#0F172A]">
            Review & publish
          </h2>
          <p className="mt-1.5 text-sm leading-6 text-[#64748B]">
            {review.changes.length} unpublished change{review.changes.length === 1 ? "" : "s"}. Publish everything, or just one
            location, department or day.
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="text-sm font-semibold text-[#0F172A]">
              <span className="block">Publish</span>
              <div className="mt-1.5 inline-block max-w-full [&_button]:!h-10 [&_button]:!w-max [&_button]:max-w-full [&_button]:!justify-start [&_button]:!gap-2 [&_button>span]:!flex-none">
                <SettingsSelect
                  aria-label="Publish scope"
                  value={scopeKey(scope, scopeValue)}
                  onChange={applyScope}
                  options={scopeOptions}
                  menuMinWidth={scopeMenuMinWidth}
                  menuClassName="[&_button]:whitespace-nowrap"
                  triggerClassName="rounded-[10px] px-3 font-medium"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pb-0.5">
              <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 text-xs font-semibold text-[#047857]">+{tally.add} added/posted</span>
              <span className="rounded-full bg-[#EFF6FF] px-2.5 py-1 text-xs font-semibold text-[#1D4ED8]">{tally.assign} assigned</span>
              <span className="rounded-full bg-[#FEF2F2] px-2.5 py-1 text-xs font-semibold text-[#B91C1C]">−{tally.remove} removed/unassigned</span>
              {tally.other ? (
                <span className="rounded-full bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#475569]">{tally.other} other</span>
              ) : null}
            </div>
            <button
              type="button"
              disabled={loading || scopedChanges.length === 0}
              aria-pressed={allSelected}
              onClick={toggleSelectAll}
              className={`ml-auto inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                allSelected
                  ? "border-[color:var(--brand-secondary,#012352)] bg-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_8%,white)] text-[color:var(--brand-secondary,#012352)]"
                  : "border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
              }`}
            >
              {allSelected ? "Deselect all" : "Select all"}
            </button>
          </div>

          <div className="mt-5 space-y-5">
            {loading ? <p className="text-sm text-[#64748B]">Loading unpublished changes…</p> : null}
            {!loading && review.changes.length === 0 ? (
              <p className="rounded-[12px] border border-dashed border-[#E2E8F0] px-4 py-6 text-sm text-[#64748B]">
                No unpublished changes in this range.
              </p>
            ) : null}
            {groups.map(([groupName, items]) => {
              const selectedInGroup = items.filter((item) => Boolean(selected[item.id])).length;
              return (
                <section key={groupName}>
                  <div className="mb-2.5 flex items-baseline justify-between gap-3">
                    <h3 className="text-sm font-bold text-[#0F172A]">{groupName}</h3>
                    <span className="text-xs font-medium text-[#64748B]">
                      {selectedInGroup} of {items.length} selected
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {items.map((change) => {
                      const checked = Boolean(selected[change.id]);
                      const { Icon, className } = changeIcon(change.changeType);
                      return (
                        <label
                          key={change.id}
                          className={`flex cursor-pointer items-center gap-3 rounded-[12px] border px-3.5 py-3 transition ${
                            checked
                              ? "border-[color:var(--brand-secondary,#012352)] bg-[color:color-mix(in_srgb,var(--brand-secondary,#012352)_6%,white)]"
                              : "border-[#E2E8F0] bg-[#F8FAFC] opacity-55"
                          }`}
                        >
                          <ListTableCheckbox
                            aria-label={`Select ${change.title}`}
                            checked={checked}
                            onChange={(event) =>
                              setSelected((current) => ({ ...current, [change.id]: event.target.checked }))
                            }
                          />
                          <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${className}`}>
                            <Icon className="h-4 w-4" aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">
                            <b className="block text-sm font-semibold leading-5 text-[#0F172A]">{change.title}</b>
                            <small className="mt-1 block text-xs leading-5 text-[#64748B]">{change.subtitle}</small>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-[#64748B]">
                            {change.notifyCount ? `Notifies ${change.notifyCount}` : "No notification"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <b className="mr-1 text-sm text-[#0F172A]">Notify by</b>
            {(
              [
                ["push", "Push"],
                ["sms", "SMS"],
                ["email", "Email"],
              ] as const
            ).map(([key, label]) => {
              const on = channels[key];
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setChannels((current) => ({ ...current, [key]: !current[key] }))}
                  className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${
                    on ? "border-[#012352] bg-[#012352] text-white" : "border-[#E2E8F0] bg-white text-[#334155]"
                  }`}
                >
                  {on ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}
                  {label}
                </button>
              );
            })}
          </div>
          {error ? <p className="mt-3 text-sm text-[#B91C1C]">{error}</p> : null}
        </div>

        <div className="flex flex-col gap-3 border-t border-[#F1F5F9] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-[13px] text-[#64748B]">
            {selectedChanges.length} of {review.changes.length} selected · {notifyCount}{" "}
            {isSmb ? (notifyCount === 1 ? "employee" : "employees") : notifyCount === 1 ? "worker" : "workers"} will be
            notified
          </p>
          <div className="flex shrink-0 items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[10px] border border-[#E2E8F0] bg-white px-4 text-sm font-semibold text-[#0F172A] transition hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || loading || selectedChanges.length === 0}
              onClick={() => {
                setBusy(true);
                setError(null);
                void fetch("/api/admin/scheduling/publish", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    start,
                    end,
                    scope,
                    scopeValue,
                    changeIds: selectedChanges.map((change) => change.id),
                    notifyPush: channels.push,
                    notifySms: channels.sms,
                    notifyEmail: channels.email,
                  }),
                })
                  .then(async (response) => {
                    const data = (await response.json().catch(() => ({}))) as {
                      error?: string;
                      changeCount?: number;
                      peopleNotified?: number;
                      delivery?: {
                        email?: { sent?: number; failed?: number };
                        sms?: { sent?: number; failed?: number };
                        push?: { sent?: number; failed?: number };
                      };
                    };
                    if (!response.ok) throw new Error(data.error || "Publish failed.");
                    const parts = [`Published ${data.changeCount ?? selectedChanges.length} change${(data.changeCount ?? selectedChanges.length) === 1 ? "" : "s"}`];
                    if (data.peopleNotified) parts.push(`notified ${data.peopleNotified}`);
                    const failed =
                      (data.delivery?.email?.failed ?? 0) + (data.delivery?.sms?.failed ?? 0) + (data.delivery?.push?.failed ?? 0);
                    if (failed) parts.push(`${failed} notification${failed === 1 ? "" : "s"} failed`);
                    onPublished(parts.join(" · "));
                  })
                  .catch((err: unknown) => setError(err instanceof Error ? err.message : "Publish failed."))
                  .finally(() => setBusy(false));
              }}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-[color:var(--brand-secondary,#012352)] px-4 text-sm font-semibold text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4 shrink-0" aria-hidden />
              <span>{busy ? "Publishing…" : publishLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
