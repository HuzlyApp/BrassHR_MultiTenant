"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";

type ActivityNotification = {
  id: string;
  title: string | null;
  body: string | null;
  link: string | null;
  is_read: boolean | null;
  sent_at: string | null;
};

export default function AdminRecruiterNotificationsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<ActivityNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/header-data", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as {
        notifications?: ActivityNotification[];
        unreadNotifications?: number;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load activity.");
      }
      setNotifications(Array.isArray(payload.notifications) ? payload.notifications : []);
      setUnreadCount(typeof payload.unreadNotifications === "number" ? payload.unreadNotifications : 0);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load activity.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    await fetch("/api/admin/header-data", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_notification_read", notificationId: id }),
    }).catch(() => null);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] px-4 py-6 md:px-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Notifications & Activity log</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Unread updates from scheduling, credentials, timekeeping, and your team.
          </p>
        </div>
        <Link
          href="/admin_recruiter/account/notifications"
          className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
        >
          Notification settings
        </Link>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#012352]" aria-hidden />
            <h2 className="text-sm font-semibold text-[#0F172A]">Recent activity</h2>
          </div>
          <span className="text-xs font-medium text-[#64748B]">{unreadCount} unread</span>
        </div>

        {loading ? (
          <p className="px-5 py-8 text-sm text-[#64748B]">Loading activity…</p>
        ) : error ? (
          <div className="px-5 py-8">
            <p className="text-sm text-red-600">{error}</p>
            <button
              type="button"
              onClick={() => void load()}
              className="mt-2 text-xs font-semibold text-[#0EA5A4] hover:underline"
            >
              Retry
            </button>
          </div>
        ) : notifications.length === 0 ? (
          <p className="px-5 py-8 text-sm text-[#64748B]">No activity yet.</p>
        ) : (
          <ul>
            {notifications.map((notification) => (
              <li key={notification.id} className="border-b border-[#F1F5F9] last:border-b-0">
                <button
                  type="button"
                  onClick={() => {
                    void markRead(notification.id);
                    if (notification.link) router.push(notification.link);
                  }}
                  className={`block w-full px-5 py-4 text-left transition hover:bg-[#F8FAFC] ${
                    notification.is_read ? "opacity-70" : "bg-[#F8FAFC]"
                  }`}
                >
                  <p className="text-sm font-semibold text-[#0F172A]">
                    {notification.title?.trim() || "Notification"}
                  </p>
                  {notification.body ? (
                    <p className="mt-1 text-sm text-[#64748B]">{notification.body}</p>
                  ) : null}
                  {notification.sent_at ? (
                    <p className="mt-1 text-[11px] text-[#94A3B8]">
                      {new Date(notification.sent_at).toLocaleString()}
                    </p>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
