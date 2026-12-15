import { NextResponse } from "next/server";
import LaunchPadClient, { type LaunchPadInitialData } from "./LaunchPadClient";
import { requireLaunchPadContext, loadLaunchPadProgress, loadLaunchPadInterests } from "@/lib/launch-pad/server";

export default async function LaunchPadPage() {
  let initialData: LaunchPadInitialData | null = null;
  try {
    const ctx = await requireLaunchPadContext();
    if (!(ctx instanceof NextResponse)) {
      const [progress, interests] = await Promise.all([loadLaunchPadProgress(ctx), loadLaunchPadInterests(ctx)]);
      initialData = { tenantId: ctx.tenantId, progress, interests };
    }
  } catch (error) {
    console.warn("[launch-pad] setup seed unavailable", error);
  }
  return <LaunchPadClient initialData={initialData} />;
}
