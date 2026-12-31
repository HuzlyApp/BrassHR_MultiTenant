"use client";

import { WorkerNotificationList } from "@/app/application/components/applicant-portal/WorkerNotifications";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";

export default function WorkerNotificationsPage() {
  const { companyName } = useTenantBranding();
  return (
    <div className="min-w-0 px-3 py-5 sm:px-5 lg:px-8 lg:py-[26px]">
      <WorkerNotificationList companyName={companyName} />
    </div>
  );
}
