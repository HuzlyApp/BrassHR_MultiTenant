import { cityValidationMessage } from "@/lib/tenant/business-info-validation";
import { getStateCodeFromName, getStateNameFromCode } from "@/lib/us-state-names";
import { US_ZIP_PREFIX_RANGES, zipPrefixBelongsToState } from "@/lib/us-zip-by-state";
import type { FacilityFormInput } from "./types";

export type FacilityLocationFieldErrors = Partial<Record<"city" | "state" | "zipCode", string>>;

/** Validates city, US state, and 5-digit ZIP prefix agreement for facility forms and APIs. */
export function validateFacilityLocationFields(
  city?: string | null,
  state?: string | null,
  zipCode?: string | null
): FacilityLocationFieldErrors {
  const errors: FacilityLocationFieldErrors = {};
  const cityError = cityValidationMessage(city ?? "", { requireAllFields: true });
  if (cityError) errors.city = cityError;

  const rawState = state?.trim() ?? "";
  let stateCode: string | undefined;
  if (!rawState) {
    errors.state = "State is required.";
  } else {
    stateCode = getStateCodeFromName(rawState);
    if (!stateCode) errors.state = "Select a valid US state.";
  }

  const zipRaw = zipCode?.trim() ?? "";
  if (!zipRaw) {
    errors.zipCode = "ZIP code is required.";
  } else if (!/^\d{5}(?:-\d{4})?$/.test(zipRaw)) {
    errors.zipCode = "Enter a valid 5-digit ZIP code or ZIP+4.";
  } else if (stateCode && US_ZIP_PREFIX_RANGES[stateCode]) {
    const zip5 = zipRaw.slice(0, 5);
    if (!zipPrefixBelongsToState(zip5, stateCode)) {
      const stateLabel = getStateNameFromCode(stateCode) ?? rawState;
      errors.zipCode = `ZIP code ${zip5} does not match ${stateLabel}.`;
    }
  }

  return errors;
}

export function formatFacilityAddress(input: Pick<FacilityFormInput, "streetAddress" | "city" | "state" | "zipCode">): string {
  const street = input.streetAddress.trim();
  const city = input.city.trim();
  const state = input.state.trim();
  const zip = input.zipCode.trim();
  return [street, `${city}, ${state} ${zip}`.replace(/^,\s*/, "")].filter(Boolean).join(", ");
}

export function normalizeAddressKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[.,#]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeFacilityName(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

export function buildFacilityAbout(input: FacilityFormInput): string | null {
  const lines: string[] = [];
  const mailing = input.mailingAddress?.trim();
  const facilityType = input.facilityType?.trim();
  const email = input.email?.trim();
  const contactPerson = input.contactPerson?.trim();
  const notes = input.notes?.trim();

  if (mailing) lines.push(`Mailing Address: ${mailing}`);
  if (facilityType) lines.push(`Facility Type: ${facilityType}`);
  if (email) lines.push(`Email: ${email}`);
  if (contactPerson) lines.push(`Contact Person: ${contactPerson}`);
  if (notes) lines.push(`Notes: ${notes}`);

  return lines.length > 0 ? lines.join("\n") : null;
}

export function parseMailingAddressFromAbout(about: string | null | undefined): string {
  if (!about?.trim()) return "";
  const match = about.match(/^Mailing Address:\s*(.+)$/m);
  return match?.[1]?.trim() ?? "";
}

export function parseFacilityTypeFromAbout(about: string | null | undefined): string {
  if (!about?.trim()) return "";
  const match = about.match(/^Facility Type:\s*(.+)$/m);
  return match?.[1]?.trim() ?? "";
}

export function parseContactPersonFromAbout(about: string | null | undefined): string {
  if (!about?.trim()) return "";
  const match = about.match(/^Contact Person:\s*(.+)$/m);
  return match?.[1]?.trim() ?? "";
}

export function parseEmailFromAbout(about: string | null | undefined): string {
  if (!about?.trim()) return "";
  const match = about.match(/^Email:\s*(.+)$/m);
  return match?.[1]?.trim() ?? "";
}
