"use client";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronDown, Clock } from "lucide-react";
import {
  collapseRepeatedProfileViews,
  humanizeActivityAction,
  formatActivityDetailSummary,
} from "@/lib/admin/humanize-activity-action";
import {
  DEFAULT_PROFILE_ACTIVITY_RANGE,
  PROFILE_ACTIVITY_RANGE_PRESETS,
  filterProfileActivityByRange,
  formatProfileActivityRelativeTime,
  isProfileActivityRangeId,
  profileActivityInitial,
  type ProfileActivityRangeId,
} from "@/app/admin_recruiter/candidates/[workerId]/candidate-profile-ui";

export type WorkerActivityLogRow = {
  id: string | null;
  action: string | null;
  created_at: string | null;
  details: Record<string, unknown> | null;
  actor_name?: string | null;
};

type ActivityItem = {
  id: string;
  at: string;
  title: string;
  detail: string;
  actor: string | null;
};

const CARD_CLASS = "overflow-hidden rounded-xl border border-[#E5E7EB] bg-white";
const FILTER_SELECT_CLASS =
  "h-11 w-full min-w-0 cursor-pointer appearance-none rounded-lg border border-[#E5E7EB] bg-white py-2 pl-3 pr-9 text-sm font-medium text-[#374151] outline-none transition hover:bg-[#F9FAFB] focus:border-[color:var(--brand-primary)] sm:h-10 sm:w-auto sm:min-w-[148px]";
const ACTIVITY_DATE_INPUT_CLASS =
  "h-11 w-full min-w-0 cursor-pointer rounded-lg border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#374151] outline-none transition hover:bg-[#F9FAFB] focus:border-[color:var(--brand-primary)] sm:h-10 sm:w-44 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:rounded-sm";

const GENERIC_DETAILS = new Set(["worker", "candidate", "job_application", "candidate activity"]);

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function activityDetail(details: Record<string, unknown> | null): string {
  if (!details) return "";
  return (
    asText(details.page) ||
    asText(details.path) ||
    asText(details.title) ||
    asText(details.message) ||
    asText(details.note) ||
    asText(details.summary) ||
    ""
  );
}

function formatActivityDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const day = date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${day} · ${time}`;
}

function mapActivityLogs(logs: WorkerActivityLogRow[]): ActivityItem[] {
  const collapsed = collapseRepeatedProfileViews(logs);
  return collapsed
    .filter((row) => Boolean(row.created_at))
    .map((row) => {
      const title = humanizeActivityAction(row.action);
      const detail = formatActivityDetailSummary(row.action, row.details) || activityDetail(row.details);
      const showDetail =
        Boolean(detail) &&
        !GENERIC_DETAILS.has(detail.toLowerCase()) &&
        detail.toLowerCase() !== title.toLowerCase();
      return {
        id: String(row.id ?? `${row.created_at}-${row.action}`),
        at: String(row.created_at),
        title,
        detail: showDetail ? detail : "",
        actor: row.actor_name?.trim() || null,
      };
    });
}

function ActivityAvatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  const [imageFailed, setImageFailed] = useState(false);
  const initial = profileActivityInitial(name);
  const showPhoto = Boolean(photoUrl?.trim()) && !imageFailed;

  return (
    <span
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color:var(--brand-primary)] text-sm font-semibold text-white"
      aria-hidden={!showPhoto}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl ?? ""}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        initial
      )}
    </span>
  );
}

export function WorkerProfileActivityPanel({
  logs,
  workerName,
  photoUrl,
}: {
  logs: WorkerActivityLogRow[];
  workerName: string;
  photoUrl: string | null;
}) {
  const [rangeId, setRangeId] = useState<ProfileActivityRangeId>(DEFAULT_PROFILE_ACTIVITY_RANGE);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const items = useMemo(() => mapActivityLogs(logs), [logs]);
  const filtered = useMemo(
    () => filterProfileActivityByRange(items, rangeId, new Date(), customFrom, customTo),
    [items, rangeId, customFrom, customTo]
  );
  const customIncomplete = rangeId === "custom" && (!customFrom || !customTo);

  return (
    <section className={`${CARD_CLASS} mt-5`}>
      <div className="flex flex-col gap-4 border-b border-[#E5E7EB] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <h2 className="text-sm font-semibold text-[#111827] sm:text-base">Activity</h2>
        <label className="relative block w-full min-w-0 cursor-pointer sm:w-auto">
          <span className="sr-only">Filter activity by date range</span>
          <select
            className={`${FILTER_SELECT_CLASS} w-full min-w-[180px]`}
            value={rangeId}
            onChange={(event) => {
              const next = event.target.value;
              if (isProfileActivityRangeId(next)) setRangeId(next);
            }}
          >
            {PROFILE_ACTIVITY_RANGE_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
        </label>
      </div>

      {rangeId === "custom" ? (
        <div className="grid grid-cols-1 items-end gap-3 border-b border-[#E5E7EB] px-4 py-4 sm:flex sm:flex-wrap sm:px-5">
          <label className="w-full min-w-0 cursor-pointer sm:w-44">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              From
            </span>
            <input
              type="date"
              value={customFrom}
              max={customTo || undefined}
              onChange={(event) => setCustomFrom(event.target.value)}
              className={ACTIVITY_DATE_INPUT_CLASS}
            />
          </label>
          <label className="w-full min-w-0 cursor-pointer sm:w-44">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              To
            </span>
            <input
              type="date"
              value={customTo}
              min={customFrom || undefined}
              onChange={(event) => setCustomTo(event.target.value)}
              className={ACTIVITY_DATE_INPUT_CLASS}
            />
          </label>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <Clock className="mx-auto h-8 w-8 text-[#CBD5E1]" aria-hidden />
          <p className="mt-3 text-sm font-medium text-[#334155]">No activity yet</p>
          <p className="mt-1 text-sm text-[#64748B]">
            Page views and profile actions for this worker will show up here with date and time.
          </p>
        </div>
      ) : customIncomplete ? (
        <div className="px-5 py-12 text-center">
          <CalendarDays className="mx-auto h-8 w-8 text-[#CBD5E1]" aria-hidden />
          <p className="mt-3 text-sm font-medium text-[#334155]">Pick a date range</p>
          <p className="mt-1 text-sm text-[#64748B]">
            Select both dates to see activity between those days.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <CalendarDays className="mx-auto h-8 w-8 text-[#CBD5E1]" aria-hidden />
          <p className="mt-3 text-sm font-medium text-[#334155]">No activity in this range</p>
          <p className="mt-1 text-sm text-[#64748B]">Try a wider window, or choose specific dates.</p>
        </div>
      ) : (
        <ul>
          {filtered.map((item) => {
            const description = item.detail ? `${item.title} · ${item.detail}` : item.title;
            return (
              <li
                key={item.id}
                className="flex items-center gap-3 border-b border-[#EEF2F6] px-4 py-3.5 last:border-b-0 sm:gap-4 sm:px-5"
              >
                <ActivityAvatar name={workerName} photoUrl={photoUrl} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold leading-5 text-[#111827]">
                    {item.actor || (item.title.includes("document") ? "Actor unavailable" : workerName)}
                  </p>
                  <p className="mt-0.5 truncate text-sm leading-5 text-[#64748B]" title={description}>
                    {description}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <time
                    dateTime={item.at}
                    className="block text-xs font-medium text-[#64748B] sm:text-sm"
                  >
                    {formatActivityDateTime(item.at)}
                  </time>
                  <span className="mt-0.5 block text-[11px] text-[#94A3B8]">
                    {formatProfileActivityRelativeTime(item.at)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
