import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { StaffApiAuthContext } from "@/lib/auth/api-session";
import { resolveEffectiveAdminTenantId } from "@/lib/email-templates/resolve-effective-tenant";
import { getTenantCategory, type TenantCategory } from "@/lib/tenant/tenant-category";

export type ResolvedPublicTenant = {
  id: string;
  slug: string;
  /** Vanity host label (`{subdomain}.{ROOT_DOMAIN}`), when configured. */
  subdomain?: string | null;
  name: string;
  category: TenantCategory;
};

export function serializePublicTenant(tenant: ResolvedPublicTenant) {
  return { slug: tenant.slug, name: tenant.name, category: tenant.category };
}

export async function resolveStaffTenantId(
  supabase: SupabaseClient,
  auth: StaffApiAuthContext
): Promise<string | null> {
  return resolveEffectiveAdminTenantId(supabase, {
    userId: auth.userId,
    authUser: auth.authUser,
    godAdmin: auth.godAdmin,
  });
}

export async function resolvePublicTenant(
  supabase: SupabaseClient,
  slugInput: string | null | undefined
): Promise<ResolvedPublicTenant | null> {
  const slug = slugInput?.trim().toLowerCase();
  if (!slug) return null;

  const { data, error } = await supabase
    .from("tenants")
    .select("id, slug, subdomain, name, is_active")
    .or(`slug.eq.${slug},subdomain.eq.${slug}`)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) return null;

  const id = String(data.id);
  const category = await getTenantCategory(supabase, id);

  return {
    id,
    slug: String(data.slug ?? data.subdomain ?? slug).toLowerCase(),
    subdomain: data.subdomain ? String(data.subdomain).toLowerCase() : null,
    name: String(data.name ?? "Careers"),
    category,
  };
}
