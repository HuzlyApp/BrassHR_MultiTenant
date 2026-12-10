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
  workers: "Employees",
  activeWorkers: "Active Employees",
  inactiveWorkers: "Inactive Employees",
  onboardingWorkers: "Onboarding Employees",
  workersDirectorySubtitle:
    "Employees directory. Promote someone to Manager to move them to the Managers list.",
  // FSD P11: final hire gate.
  approveAsWorker: "Approve as Employee",
  // FSD T4: SMB work sites are the employer's own locations.
  facility: "Location",
  facilities: "Locations",
};

/** Labels for the tenant's edition. Anything other than SMB gets the Staffing labels. */
export function editionTerms(edition: Edition | null | undefined): EditionTerms {
  return edition === "smb" ? SMB_TERMS : STAFFING_TERMS;
}
