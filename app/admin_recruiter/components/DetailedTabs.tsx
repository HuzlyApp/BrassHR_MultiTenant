"use client";
import Link from "next/link";
import type { CandidatePipelineChecklistPayload } from "@/lib/admin/candidate-pipeline-stepper";
import type { CandidateWorkflowPhaseView } from "@/lib/onboarding/candidate-workflow-phase-view";
import { appendNavContextParams, type RecruiterNavContext } from "@/lib/admin/recruiter-navigation-context";
import { candidateDetailTabLabel, candidateDetailTabs, type CandidateDetailTab } from "@/lib/onboarding/candidate-detail-tabs";
type TabName = CandidateDetailTab;

type DetailedTabsProps = {
  applicantId?: string;
  activeTab?: TabName;
  /** When the parent page already loaded worker status, skip the extra profile fetch delay. */
  workerStatus?: string | null;
  /** Live checklist payload from the Checklist tab — keeps the stepper in sync without a second fetch. */
  checklistPayload?: CandidatePipelineChecklistPayload | null;
  workflowView?: CandidateWorkflowPhaseView | null;
  /** Shell-owned chrome; page-level copies are hidden when shell chrome is active. */
  persistent?: boolean;
  navContext?: RecruiterNavContext;
};

function tabHref(tab: TabName, applicantId?: string) {
  const id = applicantId ?? "";
  switch (tab) {
    case "Checklist":
      return `/admin_recruiter/new/checklist/${id}`;
    case "Profile":
      return `/admin_recruiter/new/profile/${id}`;
    case "Resume":
      return `/admin_recruiter/new/profile/resume/${id}`;
    case "AI Analysis":
      return `/admin_recruiter/new/ai-analysis/${id}`;
    case "Pre-Hire":
      return `/admin_recruiter/new/pre-hire/${id}`;
    case "Post-Hire":
      return `/admin_recruiter/new/post-hire/${id}`;
    case "Attachments":
      return `/admin_recruiter/new/attachments/${id}`;
    case "Skill Assessments":
      return `/admin_recruiter/new/skill-assessments/${id}`;
    case "Authorization":
      return `/admin_recruiter/new/authorization/${id}`;
    case "Activities":
      return `/admin_recruiter/new/activities/${id}`;
    case "Facility Assignments":
      return `/admin_recruiter/new/facility-assignments/${id}`;
    case "Agreement":
      return `/admin_recruiter/new/agreement/${id}`;
    case "History":
      return `/admin_recruiter/new/history/${id}`;
    case "Onboarded Applicant":
      return `/admin_recruiter/new/onboard-applicant/${id}`;
    case "Applications":
      return `/admin_recruiter/new/applications/${id}`;
    case "Licenses & Certifications":
      return `/admin_recruiter/new/licenses/${id}`;
  }
}

export default function DetailedTabs({ applicantId, activeTab, persistent = false, navContext }: DetailedTabsProps) {
  // Visible navigation is static; pipeline and phase widgets are disabled.
  const tabs = candidateDetailTabs({ postHireVisible: false, showOnboarded: false });
  return (
    <div
      className="mb-6 w-full min-w-0"
      {...(persistent ? { "data-candidate-detail-chrome": "tabs" } : { "data-candidate-page-tabs": "" })}
    >

      <nav className="w-full min-w-0" aria-label="Applicant sections">
        <p className="mb-1 text-xs text-[#64748B] lg:hidden">Scroll horizontally for more applicant sections.</p>
        <div className="candidate-detail-tabs-scroll overflow-x-auto" role="region" aria-label="Scrollable applicant sections" tabIndex={0}>
          <div className="flex w-max min-w-full flex-nowrap items-end gap-1">
            {tabs.map((tab) => {
              const isActive = activeTab != null && tab === activeTab;
              return (
                <Link
                  key={tab}
                  href={appendNavContextParams(tabHref(tab, applicantId), navContext)}
                  className={`inline-flex min-h-9 shrink-0 flex-col items-center justify-center px-3 pb-2 pt-1 text-sm font-medium leading-none whitespace-nowrap transition-colors ${
                    isActive
                      ? "text-[color:var(--brand-primary)]"
                      : "text-[#2B3D51] hover:text-[color:var(--brand-primary)]"
                  }`}
                >
                  <span>{candidateDetailTabLabel(tab)}</span>
                  <span
                    className={`mt-2 block h-0.5 w-full rounded-full ${
                      isActive ? "bg-[color:var(--brand-primary)]" : "bg-transparent"
                    }`}
                    aria-hidden
                  />
                </Link>
              );
            })}
          </div>
        </div>
      </nav>
    </div>
  );
}
