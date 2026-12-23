"use client";

import { withScreenCache } from "@/lib/caching/screen-cache";

import WorkflowsHubClient from "@/app/admin_recruiter/dashboard/workflows/WorkflowsHubClient";

  function AdminRecruiterOnboardingFlowsPage() {
  return <WorkflowsHubClient />;
}

export default withScreenCache("workflows", AdminRecruiterOnboardingFlowsPage, null);
