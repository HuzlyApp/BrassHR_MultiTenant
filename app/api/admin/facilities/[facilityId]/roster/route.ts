import { facilityWorkspaceRequest } from "@/lib/facilities/workspace-api";

export const runtime = "nodejs";
type Context = { params: Promise<{ facilityId: string }> };
async function handle(request: Request, context: Context) {
  return facilityWorkspaceRequest(request, await context.params);
}
export { handle as GET, handle as POST, handle as DELETE };
