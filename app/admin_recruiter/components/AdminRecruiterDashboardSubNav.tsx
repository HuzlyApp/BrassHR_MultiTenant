"use client";

import { useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useWorkflowBuilderHeaderChrome } from "@/app/admin_recruiter/components/WorkflowBuilderHeaderBar";

const DASHBOARD_BASE = "/admin_recruiter/dashboard";
const BUILDER_ROUTE = `${DASHBOARD_BASE}/onboarding-builder`;
const TEMPLATES_ROUTE = `${DASHBOARD_BASE}/templates`;
const FLOWS_ROUTE = `${DASHBOARD_BASE}/onboarding-flows`;
const WORKFLOWS_ROUTE = `${DASHBOARD_BASE}/workflows`;

function isBuilderRoute(pathname: string): boolean {
  return pathname.startsWith(BUILDER_ROUTE);
}

export function AdminRecruiterDashboardSubNav() {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { center, right } = useWorkflowBuilderHeaderChrome();

  const handleBack = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get("template")) {
      router.push(TEMPLATES_ROUTE);
      return;
    }
    if (params.get("flow")) {
      router.push(FLOWS_ROUTE);
      return;
    }
    router.push(WORKFLOWS_ROUTE);
  }, [router]);

  if (!isBuilderRoute(pathname)) {
    return null;
  }

  return (
    <nav
      className="sticky top-[var(--admin-recruiter-header-height,67px)] z-30 w-full shrink-0 border-b border-[#E4E7EC] bg-white"
      aria-label="Workflow builder toolbar"
    >
      <div className="flex min-h-[var(--admin-recruiter-subnav-height,56px)] items-center gap-2 px-3 py-1.5 max-[999px]:flex-wrap min-[1000px]:gap-3 min-[1000px]:px-4 min-[1000px]:py-2 sm:min-[1000px]:px-5 lg:min-[1000px]:px-8">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-2.5 text-sm font-medium text-[#344054] transition hover:bg-[#F9FAFB] max-[999px]:h-6 max-[999px]:gap-1 max-[999px]:rounded-md max-[999px]:px-1.5 max-[999px]:text-[11px]"
          aria-label="Back to previous screen"
          title="Back"
        >
          <ArrowLeft className="h-4 w-4 max-[999px]:h-[9px] max-[999px]:w-[9px]" aria-hidden />
          <span className="max-[999px]:hidden">Back</span>
        </button>
        <div className="min-w-0 flex-1 overflow-hidden">{center ?? null}</div>
        <div className="flex shrink-0 flex-nowrap items-center justify-end gap-1 overflow-x-auto overscroll-x-contain max-[999px]:min-w-0 max-[999px]:max-w-full max-[999px]:basis-full max-[999px]:justify-start min-[1000px]:gap-2">
          {right ?? null}
        </div>
      </div>
    </nav>
  );
}
