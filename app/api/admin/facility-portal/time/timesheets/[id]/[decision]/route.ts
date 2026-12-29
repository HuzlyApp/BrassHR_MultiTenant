import { clientTimeRequest } from "@/lib/facilities/client-time-api";
import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ id: string; decision: string }> }) {
  const { id, decision } = await context.params;
  return decision === "approve" || decision === "reject" ? clientTimeRequest(request, decision, id) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
