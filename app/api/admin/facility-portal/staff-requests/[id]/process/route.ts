import { clientStaffingRequest } from "@/lib/facilities/staffing-api";
export const runtime = "nodejs";
export const PATCH = async (request: Request, context: { params: Promise<{ id: string }> }) =>
  clientStaffingRequest(request, "process", (await context.params).id);
