import "server-only";
import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { parseDialpadBody } from "@/lib/dialpad/client";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export type DialpadEvent = {
  kind: "call" | "sms" | "transcript";
  external_id: string;
  payload: Record<string, unknown>;
  received_at?: string;
  person_ids?: string[];
};

export function verifyDialpadEvent(token: string, secret: string): Record<string, unknown> {
  jwt.verify(token, secret, { algorithms: ["HS256"] });
  // Verify first, then decode IDs without rounding Dialpad's int64 identifiers.
  const payload = parseDialpadBody(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Invalid payload");
  return payload as Record<string, unknown>;
}

export function dialpadEvent(payload: Record<string, unknown>): DialpadEvent | null {
  const kind = payload.call_id != null ? "call" : payload.id != null ? "sms" : null;
  const id = kind === "call" ? payload.call_id : payload.id;
  if (!kind || typeof id !== "string" || !/^\d{1,20}$/.test(id)) return null;
  if (kind === "call" && typeof payload.state !== "string") return null;
  if (kind === "sms" && !["inbound", "outbound"].includes(String(payload.direction))) return null;
  return { kind, external_id: id, payload };
}

export async function saveDialpadEvent(tenantId: string, event: DialpadEvent) {
  const sb = createServiceRoleClient();
  if (!sb) throw new Error("Dialpad storage unavailable");
  const eventHash = createHash("sha256").update(JSON.stringify(event)).digest("hex");
  const { error } = await sb.from("dialpad_events").upsert(
    { tenant_id: tenantId, event_hash: eventHash, ...event },
    { onConflict: "tenant_id,event_hash", ignoreDuplicates: true },
  );
  if (error) throw new Error("Could not save Dialpad event");
}

export async function listDialpadEvents(tenantId: string, callId?: string): Promise<DialpadEvent[]> {
  const sb = createServiceRoleClient();
  if (!sb) throw new Error("Dialpad storage unavailable");
  let query = sb.from("dialpad_events").select("kind,external_id,payload,received_at")
    .eq("tenant_id", tenantId);
  if (callId) query = query.eq("external_id", callId).in("kind", ["call", "transcript"]);
  const { data, error } = await query.order("received_at", { ascending: false }).limit(200);
  if (error) throw new Error("Could not load captured Dialpad events");
  return (data ?? []) as DialpadEvent[];
}
