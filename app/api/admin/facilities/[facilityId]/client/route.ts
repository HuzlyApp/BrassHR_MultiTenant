import { facilityWorkspaceRequest } from "@/lib/facilities/workspace-api";
export const runtime = "nodejs";
export async function PUT(request: Request, context: { params: Promise<{ facilityId: string }> }) {
  return facilityWorkspaceRequest(request, { ...(await context.params), linkClient: true });
}
