import { clientStaffingRequest } from "@/lib/facilities/staffing-api";
export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export const POST = async (request: Request, context: Context) => clientStaffingRequest(request, "submit_candidate", (await context.params).id);
export const DELETE = async (request: Request, context: Context) => clientStaffingRequest(request, "remove_candidate", (await context.params).id);
