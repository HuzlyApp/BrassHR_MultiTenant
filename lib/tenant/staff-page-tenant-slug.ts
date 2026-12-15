/**
 * Tenant slug for a staff page request. An explicit `?tenant=` (how query-mode workspace URLs
 * such as the post-signup Launch Pad link name the tenant) wins over the `onboarding_tenant_slug`
 * cookie, which may still hold a tenant opened earlier in the same browser.
 */
const TENANT_SLUG_RE = /^[a-z0-9-]{2,63}$/;

export function normalizeTenantSlug(value: string | null | undefined): string | null {
  const slug = value?.trim().toLowerCase() ?? "";
  return TENANT_SLUG_RE.test(slug) ? slug : null;
}

export function staffPageTenantSlug(input: {
  queryTenant: string | null | undefined;
  cookieTenant: string | null | undefined;
}): { slug: string | null; fromQuery: boolean } {
  const fromQuery = normalizeTenantSlug(input.queryTenant);
  if (fromQuery) return { slug: fromQuery, fromQuery: true };
  return { slug: input.cookieTenant?.trim() || null, fromQuery: false };
}
