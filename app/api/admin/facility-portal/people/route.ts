import { clientStaffingRequest } from "@/lib/facilities/staffing-api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = (request: Request) => clientStaffingRequest(request, "people");
