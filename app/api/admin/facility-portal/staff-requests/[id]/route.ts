import { clientStaffingRequest } from "@/lib/facilities/staffing-api";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const GET = async (request: Request, context: Context) => clientStaffingRequest(request, "read", (await context.params).id);
export const PATCH = async (request: Request, context: Context) => clientStaffingRequest(request, "update", (await context.params).id);
