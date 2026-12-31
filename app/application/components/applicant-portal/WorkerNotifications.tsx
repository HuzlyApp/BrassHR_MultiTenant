"use client";

import { WORKER_SCHEDULE_TITLE_STYLE } from "./worker-schedule-typography";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { addEasternDays, easternDateString } from "@/lib/datetime/eastern";
import { Bell, Calendar, Check, Clock, FileText, Plus, Megaphone, MessageSquare } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWorkerPortalData } from "./useWorkerPortalData";
import type { ApplicantNote } from "./types";
import { applicationPath } from "@/lib/tenant/with-tenant";
import { useOptionalApplicantPortalUi } from "./ApplicantPortalUiContext";

type WorkerNotification = {
  id: string;
  title: string | null;
  body: string | null;
  type: string | null;
  link: string | null;
  is_read: boolean | null;
  sent_at: string | null;
};

function formatNotificationTime(value: string | null | undefined, compact = false): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  if (compact) {
    const now = new Date();
    const day = easternDateString(date);
    const timeZone = "America/New_York";
    if (day === easternDateString(now))
      return date.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
    if (day === easternDateString(addEasternDays(now, -1))) return "Yesterday";
    return date.toLocaleDateString("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      year: day.slice(0, 4) === easternDateString(now).slice(0, 4) ? undefined : "numeric",
    });
  }
  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isMessage(item: WorkerNotification) {
  return item.type === "message" || item.type === "direct_message" || item.type === "group_message";
}

type AuthHeaders = () => Promise<{ Authorization: string } | null>;
function useFeed(authHeaders: AuthHeaders, enabled: boolean) {
  const [notifications, setNotifications] = useState<WorkerNotification[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const loadedHistory = useRef(false);
  const load = useCallback(
    async (offset = 0) => {
      setLoadingMore(offset > 0);
      const current = ++generation.current;
      try {
        const headers = await authHeaders();
        if (!headers) throw new Error();
        const res = await fetch("/api/applicant-portal/notifications" + (offset ? "?offset=" + offset : ""), {
          headers,
          cache: "no-store",
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (current !== generation.current) return;
        const rows: WorkerNotification[] = data.notifications ?? [];
        setNotifications((current) => {
          const merged = offset
            ? [...current, ...rows]
            : [
                ...rows,
                ...(data.hasMore && loadedHistory.current
                  ? current.filter((old) => !rows.some((row) => row.id === old.id))
                  : []),
              ];
          return [...new Map(merged.map((item) => [item.id, item])).values()];
        });
        if (offset || !data.hasMore || !loadedHistory.current) setHasMore(!!data.hasMore);
        if (offset) loadedHistory.current = true;
        else if (!data.hasMore) loadedHistory.current = false;
        setUnreadMessages(
          data.unreadMessages ?? rows.filter((item) => !item.is_read && isMessage(item)).length,
        );
        setUnreadNotifications(data.unreadNotifications ?? 0);
        setError("");
      } catch {
        if (current === generation.current) setError("Could not load notifications.");
      } finally {
        if (current === generation.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [authHeaders],
  );
  useEffect(() => {
    if (!enabled) return;
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      window.clearInterval(timer);
    };
  }, [enabled, load]);

  async function update(
    action: "clear_notifications" | "mark_notifications_read" | "mark_notification_read",
    notificationId?: string,
  ) {
    if (busy || loadingMore) return;
    setBusy(true);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error();
      const res = await fetch("/api/applicant-portal/notifications", {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action, notificationId }),
      });
      if (!res.ok) throw new Error();
      generation.current++;
      setNotifications((current) =>
        action === "clear_notifications"
          ? []
          : current.map((item) =>
              !notificationId || item.id === notificationId ? { ...item, is_read: true } : item,
            ),
      );
      if (!notificationId) setUnreadMessages(0);
      else if (notifications.some((item) => item.id === notificationId && isMessage(item)))
        setUnreadMessages((count) => Math.max(0, count - 1));
      if (action === "clear_notifications") {
        loadedHistory.current = false;
        setHasMore(false);
      }
      setUnreadNotifications((count) => (notificationId ? Math.max(count - 1, 0) : 0));
      setError("");
    } catch {
      setError("Could not update notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return {
    notifications,
    unreadNotifications,
    unreadMessages,
    loading,
    error,
    busy,
    update,
    load,
    hasMore,
    loadingMore,
  };
}
const Context = createContext<ReturnType<typeof useFeed> | null>(null);
export function WorkerNotificationsProvider({
  authHeaders,
  enabled,
  children,
}: {
  authHeaders: AuthHeaders;
  enabled: boolean;
  children: ReactNode;
}) {
  const feed = useFeed(authHeaders, enabled);
  return <Context.Provider value={feed}>{children}</Context.Provider>;
}
export function useWorkerNotifications() {
  const feed = useContext(Context);
  if (!feed) throw new Error("Missing worker notifications provider");
  return feed;
}
export function WorkerNotificationList({
  close,
  companyName,
}: {
  close?: () => void;
  companyName?: string | null;
}) {
  const { notifications, unreadNotifications, loading, error, busy, update, load, hasMore, loadingMore } =
    useWorkerNotifications();
  const search = useSearchParams();
  const [expandedId, setExpandedId] = useState<WorkerNotification["id"] | null>(null);
  const [filter, setFilter] = useState(
    !close && search?.get("filter") === "announcements" ? "Announcements" : "All",
  );
  const notes = useWorkerPortalData<{ notes: ApplicantNote[] }>("notes", filter !== "Alerts");
  const router = useRouter();
  const tenant = search?.get("tenant");
  const ui = useOptionalApplicantPortalUi();
  const announcements: WorkerNotification[] = (notes.data?.notes ?? []).map((note) => ({
    id: "note-" + note.id,
    type: "announcement",
    title: "Company announcement",
    body: note.body,
    sent_at: note.created_at,
    link: null,
    is_read: true,
  }));
  const unreadNews = notifications.filter(
    (item) => item.type?.includes("announcement") && !item.is_read,
  ).length;
  const counts: Record<string, number> = {
    All: unreadNotifications,
    Alerts: Math.max(0, unreadNotifications - unreadNews),
    Announcements: unreadNews,
  };
  const visible = [...(close ? notifications.slice(0, 20) : notifications), ...announcements]
    .sort((a, b) => (b.sent_at ?? "").localeCompare(a.sent_at ?? ""))
    .filter((item) => {
      const announcement = item.type?.includes("announcement");
      return filter === "All" || (filter === "Announcements" ? announcement : !announcement);
    });
  const go = (path: string) => {
    close?.();
    router.push(applicationPath(path, tenant));
  };
  if (!close && filter === "All")
    visible.sort(
      (a, b) => Number(!!a.type?.includes("announcement")) - Number(!!b.type?.includes("announcement")),
    );
  return (
    <section
      className={
        close
          ? "min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900"
          : "min-w-0 text-[#101e40]"
      }
    >
      <div
        className={
          "flex flex-wrap justify-between gap-2 " + (close ? "items-center px-4 py-3" : "items-start mb-4")
        }
      >
        {close ? (
          <h2 className="text-sm font-semibold">Notifications</h2>
        ) : (
          <div>
            <h1 className="font-bold tracking-[-0.3px] leading-tight" style={WORKER_SCHEDULE_TITLE_STYLE}>
              Notifications &amp; Announcements
            </h1>
            <p className="mt-1 [font-size:14px] leading-5 text-[#617397]">
              Alerts about your shifts, time and timesheets, plus{" "}
              {companyName ? "news from " + companyName : "company news"}.
            </p>
          </div>
        )}
        <div className={`flex flex-wrap gap-3 text-xs font-semibold text-[color:var(--brand-primary)] ${close ? "" : "max-sm:w-full max-sm:[&>button]:w-full max-sm:[&>button]:min-h-11"}`}>
          {(!close || unreadNotifications > 0) && (
            <button
              type="button"
              disabled={busy || loadingMore || !unreadNotifications}
              className={
                close
                  ? ""
                  : "h-[38px] rounded-md border border-slate-200 bg-white px-4 [font-size:14px] font-medium text-[#101e40] hover:bg-slate-50 disabled:opacity-50"
              }
              onClick={() => void update("mark_notifications_read")}
            >
              {close ? "Mark all as read" : "Mark all read"}
            </button>
          )}
          {close && notifications.length > 0 && (
            <button
              type="button"
              disabled={busy || loadingMore}
              onClick={() => {
                if (window.confirm("Clear all notifications? Company announcements will still be available."))
                  void update("clear_notifications");
              }}
            >
              Clear all
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {["All", "Alerts", "Announcements"].map((name) => (
          <button
            type="button"
            key={name}
            aria-pressed={filter === name}
            onClick={() => setFilter(name)}
            className={
              close
                ? "flex items-center gap-1.5 border-b-2 border-transparent px-1.5 py-3 [font-size:12px] sm:px-3 font-semibold text-slate-500 aria-pressed:border-[color:var(--brand-primary)] aria-pressed:text-[color:var(--brand-primary)]"
                : "flex shrink-0 items-center gap-[7px] border-b-2 border-transparent font-semibold text-[#617397] px-2 py-2.5 [font-size:13px] sm:[font-size:14px] sm:px-4 leading-5 aria-pressed:border-[color:var(--brand-secondary)] aria-pressed:text-[color:var(--brand-secondary)]"
            }
          >
            {name}
            {!close && counts[name] > 0 && (
              <span className="inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-amber-600 px-[5px] [font-size:10.5px] font-bold leading-none text-white">
                {counts[name]}
              </span>
            )}
          </button>
        ))}
      </div>
      <div
        className={
          close
            ? "max-h-[min(46dvh,360px)] overflow-y-auto overscroll-contain"
            : "mt-4 overflow-hidden rounded-[10px] border border-slate-200 bg-white"
        }
      >
        {filter !== "Alerts" && notes.isError && (
          <p role="alert" className="p-4 text-sm text-red-700">
            Could not load announcements.{" "}
            <button type="button" className="underline" onClick={() => void notes.refetch()}>
              Retry
            </button>
          </p>
        )}
        {error && (
          <p role="alert" className="p-4 text-sm text-red-700">
            {error}{" "}
            <button type="button" className="underline" onClick={() => void load()}>
              Retry
            </button>
          </p>
        )}
        {!error &&
          !(filter !== "Alerts" && notes.isError) &&
          (loading || (!visible.length && !(filter !== "Alerts" && notes.isPending))) && (
            <p role="status" className="p-5 text-sm text-slate-500">
              {loading ? "Loading notifications…" : "Nothing new here."}
            </p>
          )}
        {visible.map((item, index) => {
          const news = !!item.type?.includes("announcement");
          const heading =
            !close &&
            filter === "All" &&
            (index === 0 || news !== !!visible[index - 1].type?.includes("announcement"));
          const kind = (item.type + " " + item.title).toLowerCase();
          const expandable = !close && ((item.title?.length ?? 0) > 36 || (item.body?.length ?? 0) > 48 || item.body?.includes("\n"));
          const expanded = expandedId === item.id;
          const compact = expandable && !expanded;
          const positive = /approved|clock[ _-]?in/.test(kind);
          const timestamp = formatNotificationTime(item.sent_at, true);
          const file = /document|credential|timesheet|expir|verification|e-sign|ready for|authorization/.test(
            kind,
          );
          const Icon = news
            ? Megaphone
            : isMessage(item)
              ? MessageSquare
              : positive
                ? kind.includes("approved")
                  ? Check
                  : Clock
                : file
                  ? FileText
                  : /call[ _-]?out/.test(kind)
                    ? Calendar
                    : kind.includes("offer")
                      ? Plus
                      : Bell;
          const tone = news
            ? "bg-rose-50 text-rose-600"
            : positive && !/shift|assignment/.test(kind)
              ? "bg-emerald-50 text-emerald-700"
              : file
                ? "bg-amber-50 text-amber-700"
                : "bg-blue-50 text-blue-600";
          return (
            <div key={item.id}>
              {heading && (
                <h2 className="px-5 pt-3 pb-1.5 [font-size:11px] leading-[18px] font-bold uppercase tracking-[0.6px] text-[#8191b1]">
                  {news ? "Announcements" : "Alerts"}
                </h2>
              )}
              <div
                className={
                  "flex items-center border-t border-[#eef2f8] " +
                  (close ? "px-4 " : "px-3 sm:px-5 sm:gap-3 sm:min-h-16 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] ") +
                  (!item.is_read ? "bg-[#f6f9ff]" : "bg-white hover:bg-slate-50")
                }
              >
                <button
                  type="button"
                  disabled={busy || loadingMore}
                  onClick={() => {
                    if (!item.is_read) void update("mark_notification_read", item.id);
                    if (isMessage(item) && !item.link?.startsWith("/application/")) {
                      close?.();
                      ui?.openRecruiterMessages();
                    } else if (item.link?.startsWith("/application/")) go(item.link);
                  }}
                  className={
                    "flex min-w-0 flex-1 items-start gap-[11px] text-left hover:brightness-90 " +
                    (close ? "py-[11px]" : "pt-3 pb-1 sm:pb-3 max-sm:col-span-full")
                  }
                >
                  <span className={"grid shrink-0 place-items-center rounded-full " + "size-8 " + tone}>
                    <Icon size={close ? 15 : 14} />
                  </span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span
                      title={close ? (item.title ?? undefined) : undefined}
                      className={
                        "block [font-size:13.5px] font-semibold leading-[18px]" + (close ? " truncate" : compact ? " max-sm:line-clamp-2" : "")
                      }
                    >
                      {item.title?.trim() || "Notification"}
                    </span>
                    {item.body && (
                      <span
                        title={close ? item.body : undefined}
                        className={
                          "mt-px block [font-size:12.5px] leading-[1.35] text-[#617397] " +
                          (close ? "truncate" : compact ? "whitespace-pre-wrap max-sm:line-clamp-2" : "whitespace-pre-wrap")
                        }
                      >
                        {item.body}
                      </span>
                    )}
                  </span>
                  {timestamp && (
                    <span
                      className={
                        "shrink-0 whitespace-nowrap [font-size:11.5px] leading-4 text-[#7485a6] " +
                        (close ? "" : "hidden sm:block")
                      }
                    >
                      {timestamp}
                    </span>
                  )}
                </button>
                {!close && (
                  <div className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-3 text-xs sm:hidden">
                    <span className="text-slate-500">{timestamp}</span>
                    {expandable && (
                      <button
                        type="button"
                        aria-expanded={expanded}
                        className="min-h-11 font-medium text-[color:var(--brand-secondary)]"
                        onClick={() => setExpandedId(expanded ? null : item.id)}
                      >
                        {expanded ? "Show less" : "Show more"}
                      </button>
                    )}
                  </div>
                )}
                {!close &&
                  (item.is_read ? (
                    <span className="w-[62px] shrink-0 text-right [font-size:12px] text-[#7485a6]">Read</span>
                  ) : (
                    <button
                      disabled={busy || loadingMore}
                      className="w-[62px] shrink-0 py-3 text-right [font-size:12px] font-medium text-[color:var(--brand-secondary)] hover:underline"
                      onClick={() => void update("mark_notification_read", item.id)}
                    >
                      Mark read
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </div>
      {!close && hasMore && (
        <button
          type="button"
          disabled={busy || loadingMore}
          onClick={() => void load(notifications.length)}
          className="w-full p-3 text-sm font-semibold text-[color:var(--brand-primary)]"
        >
          {loadingMore ? "Loading…" : "Load older notifications"}
        </button>
      )}
      {close && (
        <button
          type="button"
          className="w-full border-t border-slate-100 p-3 text-sm font-semibold text-[color:var(--brand-primary)]"
          onClick={() => go("/application/applicant-dashboard/notifications")}
        >
          View all notifications
        </button>
      )}
    </section>
  );
}
