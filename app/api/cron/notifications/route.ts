import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { dispatchNotifications } from "@/lib/notifications/dispatch";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = createServiceRoleClient();
  if (!db)
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  try {
    return NextResponse.json({
      ok: true,
      ...(await dispatchNotifications(db)),
    });
  } catch (error) {
    console.error("[notifications:cron]", error);
    return NextResponse.json(
      { error: "Notification delivery failed" },
      { status: 500 },
    );
  }
}
