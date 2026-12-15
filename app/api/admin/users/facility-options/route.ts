import { facilityWorkspaceRequest } from "@/lib/facilities/workspace-api";
export const GET = (request: Request) => facilityWorkspaceRequest(request, { accessOptions: true });
