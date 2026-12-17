import type { SupabaseClient } from "@supabase/supabase-js";
import type { User } from "@supabase/supabase-js";
import { labelForRole, loadStaffRoles, matchStaffRole } from "@/lib/admin/staff-roles";
import { computeChecklistState } from "./completion";
import { buildFullName } from "./display-name";
import { resolveDefaultAccountTimezone } from "./reference-timezones";
import { resolveStaffProfilePhotoUrl } from "./staff-profile-photo";
import type {
  AccountChecklist,
  AccountData,
  AccountOrganization,
  AccountProfile,
  AccountSettings,
} from "./types";
import { DEFAULT_ACCOUNT_SETTINGS as DEFAULTS } from "./types";
import { getTenantCategory } from "@/lib/tenant/tenant-category";
import { resolveBusinessInfoValidationContext } from "@/lib/tenant/resolve-business-info-context";
import {
  buildSmbCompanyProfileBackfill,
  type TenantCompanyProfileRow,
} from "@/lib/signup/smb-company-profile-backfill";

type RawUserRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  birthdate: string | null;
  role: string | null;
  profile_photo: string | null;
  job_title: string | null;
  department_id: string | null;
  employee_id: string | null;
  work_location: string | null;
  bio: string | null;
  tenant_id: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  zip_code: string | null;
  created_at: string | null;
  updated_at: string | null;
};

function mapProfileRow(
  row: RawUserRow | null,
  authUser: User | null,
  avatarUrl: string | null
): AccountProfile | null {
  if (!row && !authUser) return null;

  const first_name = row?.first_name ?? null;
  const last_name = row?.last_name ?? null;

  return {
    id: row?.id ?? authUser?.id ?? "",
    first_name,
    last_name,
    preferred_name: row?.preferred_name ?? null,
    full_name: buildFullName(first_name, last_name),
    email: authUser?.email ?? row?.email ?? null,
    phone: row?.phone ?? authUser?.phone ?? null,
    birthdate: row?.birthdate ?? null,
    avatar_url: avatarUrl,
    role: row?.role ?? null,
    job_title: row?.job_title ?? null,
    department_id: row?.department_id ?? null,
    employee_id: row?.employee_id ?? null,
    work_location: row?.work_location ?? null,
    bio: row?.bio ?? null,
    organization_id: row?.tenant_id ?? null,
    address_line1: row?.address_line1 ?? null,
    address_line2: row?.address_line2 ?? null,
    city: row?.city ?? null,
    state: row?.state ?? null,
    zip_code: row?.zip_code ?? null,
    created_at: row?.created_at ?? null,
    updated_at: row?.updated_at ?? null,
  };
}

export async function ensureAccountSettings(
  supabase: SupabaseClient,
  userId: string
): Promise<AccountSettings> {
  const { data: existing, error: readError } = await supabase
    .from("account_settings")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle<AccountSettings>();

  if (readError) throw readError;
  if (existing) return existing;

  const timezone = await resolveDefaultAccountTimezone(supabase);
  const now = new Date().toISOString();

  if (!timezone) {
    return {
      user_id: userId,
      ...DEFAULTS,
      created_at: null,
      updated_at: now,
    };
  }

  const row = {
    user_id: userId,
    ...DEFAULTS,
    timezone,
    updated_at: now,
  };

  const { data: inserted, error: insertError } = await supabase
    .from("account_settings")
    .upsert(row)
    .select("*")
    .single<AccountSettings>();

  if (insertError) {
    if (insertError.code === "23503") {
      return {
        user_id: userId,
        ...DEFAULTS,
        timezone,
        created_at: null,
        updated_at: now,
      };
    }
    throw insertError;
  }
  return inserted;
}

export async function syncAccountChecklist(
  supabase: SupabaseClient,
  input: {
    user: User | null;
    profile: AccountProfile | null;
    organization: AccountOrganization | null;
    settings: AccountSettings | null;
    checklist: AccountChecklist | null;
  }
): Promise<AccountChecklist | null> {
  if (!input.user?.id) return input.checklist;

  const computed = computeChecklistState(input);
  if (computed.completed_at && input.checklist?.completed_at) {
    computed.completed_at = input.checklist.completed_at;
  }
  if (input.checklist && Object.entries(computed).every(
    ([key, value]) => input.checklist?.[key as keyof AccountChecklist] === value
  )) return input.checklist;
  const payload = {
    ...computed,
    user_id: input.user.id,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("account_checklist")
    .upsert(payload)
    .select("*")
    .single<AccountChecklist>();

  if (error) throw error;
  return data;
}

export async function fetchAccountData(supabase: SupabaseClient): Promise<AccountData> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) throw authError;
  if (!user) {
    return { user: null, profile: null, organization: null, settings: null, checklist: null };
  }

  const [profileResult, settings, checklistResult, catalog] = await Promise.all([
    supabase
    .from("users")
    .select(
      "id, first_name, last_name, preferred_name, email, phone, birthdate, role, profile_photo, job_title, department_id, employee_id, work_location, bio, tenant_id, address_line1, address_line2, city, state, zip_code, created_at, updated_at"
    )
    .eq("id", user.id)
    .maybeSingle<RawUserRow>(),
    ensureAccountSettings(supabase, user.id),
    supabase.from("account_checklist").select("*").eq("user_id", user.id)
      .maybeSingle<AccountChecklist>(),
    loadStaffRoles(supabase).catch(() => null),
  ]);
  const { data: userRow, error: profileError } = profileResult;
  const { data: checklistRow, error: checklistReadError } = checklistResult;

  if (profileError) throw profileError;
  if (checklistReadError) throw checklistReadError;

  const storedPhoto =
    userRow?.profile_photo ??
    (user.user_metadata as { avatar_url?: string } | undefined)?.avatar_url ??
    null;
  const [resolvedAvatarUrl, tenantResult, tenantEdition] = await Promise.all([
    resolveStaffProfilePhotoUrl(supabase, storedPhoto),
    userRow?.tenant_id ? supabase
      .from("tenants")
      .select(
        "id, name, legal_name, subdomain, domain, website, industry, company_size, phone, email, address_line_1, address_line_2, city, state, postal_code, country, logo_url, ein, plan, created_at, updated_at"
      )
      .eq("id", userRow.tenant_id)
      .maybeSingle<AccountOrganization>() : Promise.resolve({ data: null, error: null }),
    userRow?.tenant_id
      ? getTenantCategory(supabase, userRow.tenant_id).catch(() => null)
      : Promise.resolve(null),
  ]);
  if (tenantResult.error) throw tenantResult.error;
  let organization = tenantResult.data
    ? { ...tenantResult.data, edition: tenantEdition ?? null }
    : null;
  if (organization && tenantEdition === "SMB") {
    try {
      const tenantProfile: TenantCompanyProfileRow = {
        industry: organization.industry,
        company_size: organization.company_size,
        city: organization.city,
        state: organization.state,
        address_line_1: organization.address_line_1,
        phone: organization.phone,
        email: organization.email,
        postal_code: organization.postal_code,
      };
      const context = await resolveBusinessInfoValidationContext(
        supabase,
        tenantProfile.state ?? userRow?.state ?? ""
      );
      const patch = buildSmbCompanyProfileBackfill(
        tenantProfile,
        {
          email: userRow?.email ?? user.email ?? null,
          phone: userRow?.phone ?? user.phone ?? null,
          address_line1: userRow?.address_line1 ?? null,
          city: userRow?.city ?? null,
          state: userRow?.state ?? null,
          zip_code: userRow?.zip_code ?? null,
          metadata: (user.user_metadata ?? null) as Record<string, unknown> | null,
        },
        context
      );
      organization = {
        ...organization,
        industry: patch.industry ?? organization.industry,
        company_size: patch.company_size ?? organization.company_size,
        city: patch.city ?? organization.city,
        state: patch.state ?? organization.state,
        address_line_1: patch.address_line_1 ?? organization.address_line_1,
        phone: patch.phone ?? organization.phone,
        email: patch.email ?? organization.email,
        postal_code: patch.postal_code ?? organization.postal_code,
      };
    } catch {
      // Display overlay only; keep stored Company Profile values if signup lookup fails.
    }
  }
  const profile = mapProfileRow(userRow, user, resolvedAvatarUrl);
  if (profile) {
    const match = catalog ? matchStaffRole(profile.role, catalog) : null;
    profile.role_label = catalog ? match?.label ?? labelForRole(profile.role, catalog) : null;
    profile.is_admin = match?.isAdmin === true;
  }

  const checklist = await syncAccountChecklist(supabase, {
    user,
    profile,
    organization,
    settings,
    checklist: checklistRow,
  });

  return { user, profile, organization, settings, checklist };
}
