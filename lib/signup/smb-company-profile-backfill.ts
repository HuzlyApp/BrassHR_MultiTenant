import {
  normalizeBusinessInfoBody,
  validateBusinessInfoForm,
  type BusinessInfoInput,
  type BusinessInfoValidationContext,
} from "@/lib/tenant/business-info-validation";

/**
 * NEW-SMB-2: SMB workspaces provisioned before Dec 15 2026 dropped the company details the owner
 * entered at signup (industry, size, address, phone, email, ZIP), so Company Profile showed them
 * empty. New signups keep them (tenant-onboarding/complete). This builds the one-time patch for
 * an existing tenant: it fills only empty tenant columns, and only with values the Company
 * Profile form itself accepts, so the backfill can never block a later Save.
 */

/** Tenant columns read by Company Profile (admin business-info). */
export type TenantCompanyProfileRow = {
  industry: string | null;
  company_size: string | null;
  city: string | null;
  state: string | null;
  address_line_1: string | null;
  phone: string | null;
  email: string | null;
  postal_code: string | null;
};

/** Owner details saved at signup: `public.users` row plus auth user metadata. */
export type OwnerSignupDetails = {
  email?: string | null;
  phone?: string | null;
  address_line1?: string | null;
  city?: string | null;
  state?: string | null;
  zip_code?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type TenantCompanyProfilePatch = Partial<TenantCompanyProfileRow> & {
  primary_city?: string;
  primary_state?: string;
  primary_postal_code?: string;
  hq_state?: string;
};

const FIELD_TO_COLUMN: Array<[keyof BusinessInfoInput, keyof TenantCompanyProfileRow]> = [
  ["industry", "industry"],
  ["companySize", "company_size"],
  ["state", "state"],
  ["city", "city"],
  ["address", "address_line_1"],
  ["phone", "phone"],
  ["email", "email"],
  ["zipCode", "postal_code"],
];

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isEmpty(value: string | null | undefined): boolean {
  return !value || !value.trim();
}

/** Signup values in Company Profile shape. The tenant's own state wins so city/ZIP checks match it. */
export function signupBusinessInfoInput(
  tenant: TenantCompanyProfileRow,
  owner: OwnerSignupDetails
): BusinessInfoInput {
  const meta = owner.metadata ?? {};
  const industries = Array.isArray(meta.industries) ? meta.industries : [];
  return normalizeBusinessInfoBody({
    companyName: "",
    industry: text(industries[0]) || text(meta.industry),
    companySize: text(meta.company_size),
    state: text(tenant.state) || text(owner.state) || text(meta.state),
    city: text(tenant.city) || text(owner.city) || text(meta.city),
    address: text(owner.address_line1) || text(meta.address_line_1),
    phone: text(owner.phone) || text(meta.phone),
    email: text(owner.email),
    zipCode: text(owner.zip_code) || text(meta.zip_code),
    ein: "",
  });
}

/**
 * Patch for empty Company Profile columns only. Values that fail Company Profile validation are
 * skipped (left empty for the owner to fill), and existing values are never overwritten.
 */
export function buildSmbCompanyProfileBackfill(
  tenant: TenantCompanyProfileRow,
  owner: OwnerSignupDetails,
  context: BusinessInfoValidationContext
): TenantCompanyProfilePatch {
  const input = signupBusinessInfoInput(tenant, owner);
  const errors = validateBusinessInfoForm(input, {
    ...context,
    requireEin: false,
    requireAllFields: false,
  });
  const patch: TenantCompanyProfilePatch = {};
  for (const [field, column] of FIELD_TO_COLUMN) {
    const value = input[field];
    if (!value || errors[field] || !isEmpty(tenant[column])) continue;
    patch[column] = value;
  }
  // Optional-mode ZIP checks accept partial ZIPs and ZIPs with no state; only keep a full ZIP
  // that was actually checked against the tenant's state.
  if (
    patch.postal_code &&
    (patch.postal_code.length < 5 || !context.stateCode || !(patch.state || tenant.state))
  ) {
    delete patch.postal_code;
  }
  // Keep the service-area columns in step, as new signups do.
  if (patch.city) patch.primary_city = patch.city;
  if (patch.state) {
    patch.primary_state = patch.state;
    patch.hq_state = patch.state;
  }
  if (patch.postal_code) patch.primary_postal_code = patch.postal_code;
  return patch;
}
