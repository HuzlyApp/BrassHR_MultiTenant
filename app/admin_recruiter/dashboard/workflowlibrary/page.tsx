"use client";

import { withScreenCache } from "@/lib/caching/screen-cache";

import { WorkflowLibraryPage } from "@/app/braas-hr/dashboard/workflowlibrary/WorkflowLibraryPage";

  function AdminRecruiterWorkflowLibraryPage() {
  return <WorkflowLibraryPage dashboardBasePath="/admin_recruiter/dashboard" embeddedInAdminShell />;
}

export default withScreenCache("workflows", AdminRecruiterWorkflowLibraryPage, null);
