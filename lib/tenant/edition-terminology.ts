import type { Edition } from "@/lib/tenant/edition-features";

/**
 * Edition terminology map (SMB FSD §3.4). Staffing labels are the defaults, so a
 * Staffing tenant, or a tenant whose edition is still loading, sees today's wording.
 * Labels only: stored values, routes and API field names never change.
 */
const STAFFING_TERMS = {
  workers: "Workers",
  activeWorkers: "Active Workers",
  inactiveWorkers: "Inactive Workers",
  onboardingWorkers: "Onboarding Workers",
  workersDirectorySubtitle:
    "Employment workers directory. Promote someone to Manager to move them to the Managers list.",
  approveAsWorker: "Approve as Worker",
  facility: "Facility",
  facilities: "Facilities",
} as const;

export type EditionTermKey = keyof typeof STAFFING_TERMS;
export type EditionTerms = Readonly<Record<EditionTermKey, string>>;

const SMB_TERMS: EditionTerms = {
  // Product decision (Q2): SMB keeps "Worker" wording, same as Staffing.
  workers: STAFFING_TERMS.workers,
  activeWorkers: STAFFING_TERMS.activeWorkers,
  inactiveWorkers: STAFFING_TERMS.inactiveWorkers,
  onboardingWorkers: STAFFING_TERMS.onboardingWorkers,
  workersDirectorySubtitle: STAFFING_TERMS.workersDirectorySubtitle,
  // FSD P11: final hire gate. Product decision: "Approve as Worker".
  approveAsWorker: STAFFING_TERMS.approveAsWorker,
  // FSD T4: SMB work sites are the employer's own locations.
  facility: "Location",
  facilities: "Locations",
};

/** Labels for the tenant's edition. Anything other than SMB gets the Staffing labels. */
export function editionTerms(edition: Edition | null | undefined): EditionTerms {
  return edition === "smb" ? SMB_TERMS : STAFFING_TERMS;
}
