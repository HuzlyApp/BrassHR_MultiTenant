import { NextResponse } from "next/server";
import { notificationContext as context } from "@/lib/notifications/staff-context";
import { createDefaultNotificationSettings } from "@/lib/notifications/settings-catalog";
import { parseNotificationSettings } from "@/lib/notifications/settings-schema";

export async function GET(request: Request) {
  const ctx = await context();
  if (ctx instanceof NextResponse) return ctx;
  const { data, error } = await ctx.db
    .from("notification_preferences")
    .select("settings")
    .eq("tenant_id", ctx.tenantId)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (error)
    return NextResponse.json(
      { error: "Could not load notification preferences" },
      { status: 500 },
    );
  const settings = data
    ? parseNotificationSettings(data.settings)
    : createDefaultNotificationSettings();
  if (!settings)
    return NextResponse.json(
      { error: "Invalid stored notification preferences" },
      { status: 500 },
    );
  const account = await ctx.db
    .from("account_settings")
    .select("timezone")
    .eq("user_id", ctx.userId)
    .maybeSingle();
  if (account.error)
    return NextResponse.json(
      { error: "Could not load account timezone" },
      { status: 500 },
    );
  const timezone = account.data?.timezone || "America/New_York";
  if (new URL(request.url).searchParams.get("alerts") === "1") {
    const alerts = await ctx.db
      .from("notifications")
      .select("id,type,title,body,link,sent_at")
      .eq("tenant_id", ctx.tenantId)
      .eq("user_id", ctx.userId)
      .eq("desktop_enabled", true)
      .eq("is_read", false)
      .order("sent_at", { ascending: false })
      .limit(20);
    if (alerts.error)
      return NextResponse.json(
        { error: "Could not load alerts" },
        { status: 500 },
      );
    return NextResponse.json(
      {
        settings,
        timezone,
        alerts: alerts.data,
        userId: ctx.userId,
        tenantId: ctx.tenantId,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return NextResponse.json(
    { settings, timezone },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function PUT(request: Request) {
  const ctx = await context();
  if (ctx instanceof NextResponse) return ctx;
  const settings = parseNotificationSettings(
    await request.json().catch(() => null),
  );
  if (!settings)
    return NextResponse.json(
      { error: "Invalid notification preferences" },
      { status: 400 },
    );
  const { error } = await ctx.db.from("notification_preferences").upsert(
    {
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      settings,
      digest_frequency: settings.digestFrequency,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "tenant_id,user_id" },
  );
  if (error)
    return NextResponse.json(
      { error: "Could not save notification preferences" },
      { status: 500 },
    );
  return NextResponse.json({ settings });
}
