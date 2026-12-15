import { describe, expect, it } from "vitest";
import { normalizeTenantSlug, staffPageTenantSlug } from "./staff-page-tenant-slug";

describe("staffPageTenantSlug", () => {
  it("prefers ?tenant= over a stale cookie from another tenant (new SMB owner after signup)", () => {
    expect(
      staffPageTenantSlug({ queryTenant: "workspace-1a2b3c4d5e6f7a8b", cookieTenant: "zippy-corp" })
    ).toEqual({ slug: "workspace-1a2b3c4d5e6f7a8b", fromQuery: true });
  });

  it("normalizes the query slug", () => {
    expect(staffPageTenantSlug({ queryTenant: "  Acme-Co ", cookieTenant: null })).toEqual({
      slug: "acme-co",
      fromQuery: true,
    });
  });

  it("falls back to the cookie when there is no usable ?tenant=", () => {
    expect(staffPageTenantSlug({ queryTenant: null, cookieTenant: "zippy-corp" })).toEqual({
      slug: "zippy-corp",
      fromQuery: false,
    });
    expect(staffPageTenantSlug({ queryTenant: "bad slug!", cookieTenant: "zippy-corp" })).toEqual({
      slug: "zippy-corp",
      fromQuery: false,
    });
  });

  it("returns no slug when neither is set, so the profile tenant is used", () => {
    expect(staffPageTenantSlug({ queryTenant: "", cookieTenant: "" })).toEqual({ slug: null, fromQuery: false });
  });
});

describe("normalizeTenantSlug", () => {
  it("rejects values that are not tenant slugs", () => {
    expect(normalizeTenantSlug("a")).toBeNull();
    expect(normalizeTenantSlug("x,slug.eq.other")).toBeNull();
    expect(normalizeTenantSlug("ok-slug")).toBe("ok-slug");
  });
});
