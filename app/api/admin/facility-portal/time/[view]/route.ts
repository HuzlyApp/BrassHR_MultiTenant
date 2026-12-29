import { clientTimeRequest } from "@/lib/facilities/client-time-api";
import { isClientTimeView } from "@/lib/facilities/client-time-contract";
import { NextResponse } from "next/server";
export const runtime = "nodejs";
export async function GET(request: Request, context: { params: Promise<{ view: string }> }) {
  const { view } = await context.params;
  return isClientTimeView(view) ? clientTimeRequest(request, view) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
