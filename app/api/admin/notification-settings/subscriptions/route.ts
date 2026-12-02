import { NextResponse } from "next/server";
import { z } from "zod";
import { notificationContext } from "@/lib/notifications/staff-context";
const endpoint = z
  .string()
  .url()
  .max(4096)
  .refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === "443") &&
      (url.hostname === "fcm.googleapis.com" ||
        url.hostname.endsWith(".push.services.mozilla.com") ||
        url.hostname === "push.services.mozilla.com" ||
        url.hostname.endsWith(".push.apple.com") ||
        url.hostname.endsWith(".notify.windows.com"))
    );
  }, "Unsupported push provider");
const subscriptionSchema = z
  .object({
    endpoint,
    expirationTime: z.number().nullable().optional(),
    keys: z
      .object({
        auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
        p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
      })
      .strict(),
  })
  .strict();
export async function GET() {
  const ctx = await notificationContext();
  if (ctx instanceof NextResponse) return ctx;
  return NextResponse.json(
    { publicKey: process.env.VAPID_PUBLIC_KEY || null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function POST(request: Request) {
  const ctx = await notificationContext();
  if (ctx instanceof NextResponse) return ctx;
  const parsed = subscriptionSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: "Invalid push subscription" },
      { status: 400 },
    );
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY)
    return NextResponse.json(
      { error: "Push is not configured" },
      { status: 503 },
    );
  const { error } = await ctx.db.from("notification_push_subscriptions").upsert(
    {
      tenant_id: ctx.tenantId,
      user_id: ctx.userId,
      endpoint: parsed.data.endpoint,
      keys: parsed.data.keys,
    },
    { onConflict: "tenant_id,user_id,endpoint" },
  );
  if (error)
    return NextResponse.json(
      { error: "Could not save push subscription" },
      { status: 500 },
    );
  return NextResponse.json({ ok: true });
}
export async function DELETE(request: Request) {
  const ctx = await notificationContext();
  if (ctx instanceof NextResponse) return ctx;
  const parsed = z
    .object({ endpoint })
    .strict()
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json(
      { error: "Invalid push subscription" },
      { status: 400 },
    );
  const { error } = await ctx.db
    .from("notification_push_subscriptions")
    .delete()
    .eq("tenant_id", ctx.tenantId)
    .eq("user_id", ctx.userId)
    .eq("endpoint", parsed.data.endpoint);
  if (error)
    return NextResponse.json(
      { error: "Could not remove subscription" },
      { status: 500 },
    );
  return NextResponse.json({ ok: true });
}
