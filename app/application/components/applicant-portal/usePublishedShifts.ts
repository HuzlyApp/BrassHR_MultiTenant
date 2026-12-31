import { useEffect, useState } from "react";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import { applicantPortalApiPath } from "@/lib/applicant-portal/client-tenant";
import type { WorkerScheduleEvent } from "@/lib/applicant-portal/load-worker-month-schedule";
import { addEasternDays, easternDateString } from "@/lib/datetime/eastern";
import { getCurrentWeekBounds } from "./worker-dashboard-utils";

export function usePublishedShifts(enabled = true) {
  const { session, authHeaders } = useApplicantPortal();
  const [events, setEvents] = useState<WorkerScheduleEvent[]>([]);
  const [failed, setFailed] = useState(false);
  const worker = session?.applicant.id;
  const tenant = session?.applicant.tenantId;
  useEffect(() => {
    setEvents([]);
    setFailed(false);
    if (!worker || !tenant || !enabled) return;
    const controller = new AbortController();
    async function load() {
      const headers = await authHeaders();
      if (!headers || controller.signal.aborted) return;
      const { start } = getCurrentWeekBounds();
      const range = new URLSearchParams({
        start: easternDateString(start), end: easternDateString(addEasternDays(start, 34)),
      });
      const res = await fetch(applicantPortalApiPath("/api/applicant-portal/schedule?" + range), {
        headers, signal: controller.signal, cache: "no-store",
      });
      if (!res.ok) throw new Error("Schedule unavailable");
      const data: { events: WorkerScheduleEvent[] } = await res.json();
      if (!controller.signal.aborted) setEvents(data.events.filter(event =>
        event.kind === "work" && !("status" in event && ["callout", "cancelled"].includes(String(event.status)))
      ));
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [authHeaders, worker, tenant, enabled]);
  return { events, failed };
}
