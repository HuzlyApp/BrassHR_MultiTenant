export type WorkerAccountTab =
  | "overview"
  | "personal"
  | "applications"
  | "employment"
  | "documents"
  | "skills"
  | "emergency"
  | "account";

export type WorkerAccountHiredJob = {
  id: string;
  jobTitle: string;
  hireDateLabel: string;
  employmentType: string;
  isLatest: boolean;
};

export type WorkerAccountProfile = {
  id: string;
  tenantId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  zip: string;
  jobRole: string;
  statusLabel: string;
  displayName: string;
  fullAddress: string;
  employeeId: string;
  hireDateLabel: string;
  employmentType: string;
  department: string;
  supervisorName: string | null;
  hourlyRate: string | null;
  positions: string[];
  yearsExperience: number | null;
  /** Personal details / documents / skills — not hire workflow steps. */
  profileCompletionPercent: number;
  /**
   * Hire/workflow step progress (same source as admin Onboarding %).
   * Null when no assigned workflow or progress could not be loaded.
   */
  onboardingCompletionPercent: number | null;
  onboardingCompletedSteps: number | null;
  onboardingTotalSteps: number | null;
  profilePhotoUrl: string | null;
  hiredJobs: WorkerAccountHiredJob[];
};

export type WorkerAccountOverviewPayload = {
  scheduledShifts?: Array<{ id: string; title: string; workDate: string; startTime: string; endTime: string }>;
  profile: WorkerAccountProfile;
  aboutMe: string;
  skills: string[];
  certifications: Array<{
    id: string;
    title: string;
    licenseType: string;
    expiresLabel: string | null;
    statusLabel: string;
  }>;
  recentDocuments: Array<{
    id: string;
    source: "portal" | "required";
    title: string;
    fileName: string;
    uploadedAt: string;
    uploadedLabel: string;
    statusLabel: string;
  }>;
  workSummary: {
    totalShifts: number;
    hoursWorked: number;
    earnings: number | null;
    rating: number | null;
  };
};

export const WORKER_ACCOUNT_TABS: Array<{ id: WorkerAccountTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "personal", label: "Personal Information" },
  { id: "applications", label: "Applications" },
  // { id: "employment", label: "Employment Details" },
  { id: "documents", label: "Documents" },
  { id: "skills", label: "Skills & Certifications" },
  // { id: "emergency", label: "Emergency Contact" },
  // { id: "account", label: "Account" },
];

export const WORKER_ACCOUNT_PROFILE_HREF = "/application/applicant-dashboard/profile";
export const WORKER_ACCOUNT_DOCUMENTS_HREF = "/application/applicant-dashboard/documents";
export const WORKER_ACCOUNT_LICENSES_HREF = "/application/applicant-dashboard/licenses";

export function workerAccountTabHref(tab: WorkerAccountTab): string {
  if (tab === "overview") return WORKER_ACCOUNT_PROFILE_HREF;
  if (tab === "documents") return WORKER_ACCOUNT_DOCUMENTS_HREF;
  if (tab === "skills") return WORKER_ACCOUNT_LICENSES_HREF;
  return `${WORKER_ACCOUNT_PROFILE_HREF}?tab=${tab}`;
}

export function parseWorkerAccountTab(value: string | null | undefined): WorkerAccountTab {
  const match = WORKER_ACCOUNT_TABS.find((tab) => tab.id === value);
  return match?.id ?? "overview";
}
