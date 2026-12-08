import { facilityWorkspaceRequest } from "@/lib/facilities/workspace-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handle = (request: Request) => facilityWorkspaceRequest(request, {});
export { handle as GET, handle as POST, handle as DELETE };
