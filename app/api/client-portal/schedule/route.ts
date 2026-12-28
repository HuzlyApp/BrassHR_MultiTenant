import { NextResponse } from "next/server";
import { currentClientScheduleRange } from "@/lib/facilities/client-portal-data";
import {
  loadClientScheduleBundle,
  resolveClientPortalContext,
} from "@/lib/facilities/client-portal-scheduling";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const ctx = await resolveClientPortalContext(request);
    if (ctx instanceof NextResponse) return ctx;

    const url = new URL(request.url);
    const startParam = url.searchParams.get("start")?.trim() ?? "";
    const endParam = url.searchParams.get("end")?.trim() ?? "";
    let range = currentClientScheduleRange();

    if (startParam || endParam) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startParam) || !/^\d{4}-\d{2}-\d{2}$/.test(endParam) || startParam > endParam) {
        return NextResponse.json({ error: "Invalid schedule range" }, { status: 400 });
      }
      range = { start: startParam, end: endParam };
    }

    const bundle = await loadClientScheduleBundle({
      sb: ctx.sb,
      tenantId: ctx.tenantId,
      clientId: ctx.clientId,
      workspace: ctx.workspace,
      permissions: ctx.permissions,
      allowedDepartmentIds: ctx.scope.departmentIds,
      start: range.start,
      end: range.end,
    });

    return NextResponse.json(
      {
        ...ctx.workspace,
        portalRole: ctx.scope.portalRole,
        allowedDepartmentIds: ctx.scope.departmentIds,
        clientPermissions: ctx.permissions,
        departments: bundle.departments,
        scheduleShifts: bundle.shifts,
        attendanceLogs: bundle.attendanceLogs,
        pendingApprovalsCount: bundle.pendingApprovalsCount,
        notifications: bundle.notifications,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("[client-portal/schedule GET]", error);
    return NextResponse.json({ error: "Could not load client schedule." }, { status: 500 });
  }
}
