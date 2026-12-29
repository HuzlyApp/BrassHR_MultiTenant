import { clientStaffingRequest } from "@/lib/facilities/staffing-api";
export const runtime = "nodejs";
export const POST = async (request: Request, context: { params: Promise<{ id: string }> }) =>
  clientStaffingRequest(request, "cancel", (await context.params).id);
