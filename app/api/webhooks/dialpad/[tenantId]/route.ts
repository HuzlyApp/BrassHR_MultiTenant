import { after, NextRequest, NextResponse } from "next/server";
import { dialpadConfig } from "@/lib/dialpad/config";
import { dialpadEvent, saveDialpadEvent, verifyDialpadEvent } from "@/lib/dialpad/events";
import { getDialpadTranscript } from "@/lib/dialpad/client";

export const runtime = "nodejs";

export async function POST(req: NextRequest, context: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await context.params;
  const config = dialpadConfig(tenantId);
  if (!config?.webhookSecret) return NextResponse.json({ error: "Not configured" }, { status: 404 });
  const body = await req.text();
  if (Buffer.byteLength(body) > 1_000_000) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  let event;
  try {
    event = dialpadEvent(verifyDialpadEvent(body.trim(), config.webhookSecret));
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  if (!event) return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  try {
    await saveDialpadEvent(tenantId.toLowerCase(), event);
  } catch {
    return NextResponse.json({ error: "Could not save event" }, { status: 503 });
  }
  if (event.kind === "call" && event.payload.state === "call_transcription") {
    const callId = event.external_id;
    // Acknowledge the durable event before fetching AI data: Dialpad times out after 5s.
    after(async () => {
      try {
        const transcript = await getDialpadTranscript(config.apiKey, callId);
        await saveDialpadEvent(tenantId.toLowerCase(), { kind: "transcript", external_id: callId, payload: transcript });
      } catch {
        // The retained call_transcription event allows the AI-log view to retry retrieval.
        console.error("[dialpad] Transcript capture pending");
      }
    });
  }
  return NextResponse.json({ ok: true });
}
