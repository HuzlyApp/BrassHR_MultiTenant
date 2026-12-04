import { getStateCodeFromName, getStateNameFromCode } from "@/lib/us-state-names";
import { US_ZIP_PREFIX_RANGES, zipPrefixBelongsToState } from "@/lib/us-zip-by-state";

const CLIENT_ZIP_PATTERN = /^\d{5}(?:-\d{4})?$/;
export const CLIENT_COMPANY_NAME_CONFLICT_MESSAGE =
  "A client with this company name already exists. Open the existing client or choose a different name.";

export type ClientLocationFieldErrors = Partial<Record<"city" | "state" | "zipCode", string>>;

/** Optional client ZIP — when provided, mirror facility ZIP rules (5-digit or ZIP+4). */
export function validateClientZipCode(raw: string | null | undefined): string | null {
  const zip = raw?.trim() ?? "";
  if (!zip) return null;
  if (!CLIENT_ZIP_PATTERN.test(zip)) {
    return "Enter a valid 5-digit ZIP code or ZIP+4.";
  }
  return null;
}

/**
 * Optional city/state/ZIP consistency for Add Client.
 * Empty location is allowed; when ZIP + state (and optionally city) are set, mismatches are rejected.
 */
export function validateClientLocationFields(
  _city?: string | null,
  state?: string | null,
  zipCode?: string | null
): ClientLocationFieldErrors {
  const errors: ClientLocationFieldErrors = {};
  const rawState = state?.trim() ?? "";
  const zipRaw = zipCode?.trim() ?? "";

  let stateCode: string | undefined;
  if (rawState) {
    stateCode = getStateCodeFromName(rawState);
    if (!stateCode) errors.state = "Select a valid US state.";
  }

  if (zipRaw) {
    if (!CLIENT_ZIP_PATTERN.test(zipRaw)) {
      errors.zipCode = "Enter a valid 5-digit ZIP code or ZIP+4.";
    } else if (stateCode && US_ZIP_PREFIX_RANGES[stateCode]) {
      const zip5 = zipRaw.slice(0, 5);
      if (!zipPrefixBelongsToState(zip5, stateCode)) {
        const stateLabel = getStateNameFromCode(stateCode) ?? rawState;
        errors.zipCode = `ZIP code ${zip5} does not match ${stateLabel}.`;
      }
    }
  }

  // City is optional here; same-state city/ZIP checks run on the API via Mapbox when all three are present.
  return errors;
}

export function firstClientLocationError(errors: ClientLocationFieldErrors): string | null {
  return errors.zipCode ?? errors.state ?? errors.city ?? null;
}

/** Shared create/edit validation for staff-managed client organizations. */
export function validateClientCompanyName(raw: string, label = "Company name"): string | null {
  const name = raw.trim();
  if (!name) return `${label} is required.`;
  if (name.length < 2) return `${label} must be at least 2 characters.`;
  if (name.length > 120) return `${label} must be 120 characters or fewer.`;
  if (/<\/?[a-z][^>]*>/i.test(name)) return `${label} must be plain text without HTML tags.`;
  return null;
}
