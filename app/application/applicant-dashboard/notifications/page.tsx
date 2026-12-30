"use client";

import { WorkerNotificationList } from "@/app/application/components/applicant-portal/WorkerNotifications";
import { WORKER_PORTAL_PAGE_PAD_CLASS } from "@/app/application/components/applicant-portal/worker-schedule-typography";

export default function WorkerNotificationsPage() {
  return (
    <div className={WORKER_PORTAL_PAGE_PAD_CLASS}>
      <WorkerNotificationList />
    </div>
  );
}
