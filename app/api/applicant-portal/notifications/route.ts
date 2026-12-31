import { NextRequest, NextResponse } from "next/server";
import { requireApprovedApplicant } from "@/lib/applicant-portal/request";

export const runtime = "nodejs";

type WorkerNotification = {
  id: string;
  title: string | null;
  body: string | null;
  type: string | null;
  link: string | null;
  is_read: boolean | null;
  sent_at: string | null;
};

export async function GET(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const offset = Number(req.nextUrl.searchParams.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) {
      return NextResponse.json({ error: "Invalid notification offset." }, { status: 400 });
    }
    const pageSize = 20;
    const unread = () =>
      auth.supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", auth.applicant.tenant_id)
        .eq("user_id", auth.user.id)
        .eq("is_read", false);
    const [page, all, messages] = await Promise.all([
      auth.supabase
        .from("notifications")
        .select("id, title, body, type, link, is_read, sent_at")
        .eq("tenant_id", auth.applicant.tenant_id)
        .eq("user_id", auth.user.id)
        .order("sent_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + pageSize),
      unread(),
      unread().in("type", ["message", "direct_message", "group_message"]),
    ]);
    if (page.error || all.error || messages.error) throw page.error ?? all.error ?? messages.error;
    const rows = (page.data ?? []) as WorkerNotification[];
    return NextResponse.json({
      notifications: rows.slice(0, pageSize),
      hasMore: rows.length > pageSize,
      unreadMessages: messages.count ?? 0,
      unreadNotifications: all.count ?? 0,
    });
  } catch (err) {
    console.error("[applicant-portal/notifications:get]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      notificationId?: string;
    };

    if (body.action === "mark_notification_read") {
      const notificationId = body.notificationId?.trim();
      if (!notificationId) {
        return NextResponse.json({ error: "notificationId is required." }, { status: 400 });
      }

      const { data, error } = await auth.supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", notificationId)
        .eq("tenant_id", auth.applicant.tenant_id)
        .eq("user_id", auth.user.id)
        .eq("is_read", false)
        .select("id")
        .maybeSingle();
      if (error) throw error;

      return NextResponse.json({ ok: true, updated: Boolean(data) });
    }

    if (body.action === "delete_notification") {
      const notificationId = body.notificationId?.trim();
      if (!notificationId) {
        return NextResponse.json({ error: "notificationId is required." }, { status: 400 });
      }

      const { error } = await auth.supabase
        .from("notifications")
        .delete()
        .eq("id", notificationId)
        .eq("tenant_id", auth.applicant.tenant_id)
        .eq("user_id", auth.user.id);
      if (error) throw error;

      return NextResponse.json({ ok: true });
    }

    if (body.action === "mark_notifications_read") {
      const { error } = await auth.supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("tenant_id", auth.applicant.tenant_id)
        .eq("user_id", auth.user.id)
        .eq("is_read", false);
      if (error) throw error;

      return NextResponse.json({ ok: true });
    }

    if (body.action === "clear_notifications" || body.action === "clear_all_notifications") {
      const { error } = await auth.supabase
        .from("notifications")
        .delete()
        .eq("tenant_id", auth.applicant.tenant_id)
        .eq("user_id", auth.user.id);
      if (error) throw error;

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    console.error("[applicant-portal/notifications:patch]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireApprovedApplicant(req);
    if (auth instanceof NextResponse) return auth;

    const { error } = await auth.supabase
      .from("notifications")
      .delete()
      .eq("tenant_id", auth.applicant.tenant_id)
      .eq("user_id", auth.user.id);
    if (error) throw error;

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[applicant-portal/notifications:delete]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
