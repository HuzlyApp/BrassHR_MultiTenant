import { NextResponse } from "next/server";
import { z } from "zod";
import { Resend } from "resend";
import { notificationContext } from "@/lib/notifications/staff-context";
import { buildResendFromHeader } from "@/lib/email/from-address";
import { requireStaffingEdition } from "@/lib/tenant/smb-gating";
const messageSchema = z
  .object({
    channel: z.enum(["chat", "email"]),
    body: z.string().trim().min(1).max(5000),
  })
  .strict();
async function clientScope(params: Promise<{ clientId: string }>) {
  const ctx = await notificationContext();
  if (ctx instanceof NextResponse) return ctx;
  const editionDenied = await requireStaffingEdition(ctx.db, ctx.tenantId);
  if (editionDenied) return editionDenied;
  const { clientId } = await params;
  if (!z.string().uuid().safeParse(clientId).success)
    return NextResponse.json({ error: "Invalid client" }, { status: 400 });
  const result = await ctx.db
    .from("clients")
    .select("id,user_id,company_name,archived_at")
    .eq("tenant_id", ctx.tenantId)
    .eq("id", clientId)
    .maybeSingle();
  if (result.error)
    return NextResponse.json(
      { error: "Could not load client" },
      { status: 500 },
    );
  if (!result.data)
    return NextResponse.json({ error: "Client not found" }, { status: 404 });
  return { ...ctx, client: result.data };
}
export async function GET(
  _request: Request,
  context: { params: Promise<{ clientId: string }> },
) {
  const ctx = await clientScope(context.params);
  if (ctx instanceof NextResponse) return ctx;
  const [chat, email] = await Promise.all([
    ctx.db
      .from("applicant_messages")
      .select("id,body,sender_role,created_at")
      .eq("tenant_id", ctx.tenantId)
      .eq("client_id", ctx.client.id)
      .order("created_at", { ascending: false })
      .limit(50),
    ctx.db
      .from("candidate_communications")
      .select("id,body,direction,created_at")
      .eq("tenant_id", ctx.tenantId)
      .eq("client_id", ctx.client.id)
      .eq("channel", "email")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  if (chat.error || email.error)
    return NextResponse.json(
      { error: "Could not load client messages" },
      { status: 500 },
    );
  const messages = [
    ...(chat.data ?? []).map((m) => ({
      ...m,
      channel: "chat",
      direction: m.sender_role === "applicant" ? "inbound" : "outbound",
    })),
    ...(email.data ?? []).map((m) => ({ ...m, channel: "email" })),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at));
  return NextResponse.json(
    { messages },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function POST(
  request: Request,
  context: { params: Promise<{ clientId: string }> },
) {
  const ctx = await clientScope(context.params);
  if (ctx instanceof NextResponse) return ctx;
  const parsed = messageSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success)
    return NextResponse.json(
      { error: "Enter a message of 1–5000 characters." },
      { status: 400 },
    );
  if (ctx.client.archived_at)
    return NextResponse.json(
      { error: "Restore this client before sending messages." },
      { status: 409 },
    );
  const { channel, body } = parsed.data;
  const inbound = ctx.client.user_id === ctx.userId;
  if (channel === "chat") {
    const result = await ctx.db
      .from("applicant_messages")
      .insert({
        tenant_id: ctx.tenantId,
        client_id: ctx.client.id,
        worker_id: null,
        sender_user_id: ctx.userId,
        sender_role: inbound ? "applicant" : "recruiter",
        body,
      })
      .select("id")
      .single();
    if (result.error)
      return NextResponse.json(
        { error: "Could not send chat message" },
        { status: 500 },
      );
    return NextResponse.json({ ok: true, id: result.data.id });
  }
  if (inbound)
    return NextResponse.json(
      {
        error: "Send email replies from your email account, or use chat here.",
      },
      { status: 400 },
    );
  if (!ctx.client.user_id)
    return NextResponse.json(
      { error: "This client has no linked email contact." },
      { status: 400 },
    );
  const contact = await ctx.db
    .from("users")
    .select("email")
    .eq("id", ctx.client.user_id)
    .eq("tenant_id", ctx.tenantId)
    .maybeSingle();
  if (contact.error || !contact.data?.email)
    return NextResponse.json(
      { error: "This client has no valid email contact." },
      { status: 400 },
    );
  if (!process.env.RESEND_API_KEY)
    return NextResponse.json(
      { error: "Email is not configured." },
      { status: 503 },
    );
  const from = buildResendFromHeader({
    from_email_local_part: "notifications",
  });
  const subject = "Message from your BrassHR team";
  const sent = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from,
    to: contact.data.email,
    subject,
    text: body,
  });
  if (sent.error)
    return NextResponse.json(
      { error: "Email delivery failed." },
      { status: 502 },
    );
  const result = await ctx.db
    .from("candidate_communications")
    .insert({
      tenant_id: ctx.tenantId,
      client_id: ctx.client.id,
      worker_id: null,
      sent_by_user_id: ctx.userId,
      channel: "email",
      recipient: contact.data.email,
      subject,
      body,
      provider_message_id: sent.data?.id,
      direction: "outbound",
      status: "sent",
      contact_email: contact.data.email,
      to_email: contact.data.email,
      from_email: from,
    })
    .select("id")
    .single();
  if (result.error)
    return NextResponse.json(
      { error: "Email sent, but history could not be saved. Do not resend." },
      { status: 500 },
    );
  return NextResponse.json({ ok: true, id: result.data.id });
}
