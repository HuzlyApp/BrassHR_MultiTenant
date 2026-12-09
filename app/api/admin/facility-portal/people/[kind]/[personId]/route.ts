import { facilityWorkspaceRequest } from "@/lib/facilities/workspace-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ kind: string; personId: string }> }) {
  return facilityWorkspaceRequest(request, { person: await context.params });
}
