// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { applyBrandingHead, documentHeadMatchesBranding } from "./apply-branding-head";
import { defaultTenantBranding } from "./tenant-branding";
afterEach(() => {document.head.innerHTML = ""; vi.restoreAllMocks();});
it("BUG-086 leaves matching favicon hrefs untouched during repeated branding synchronization", () => {
 const branding = {...defaultTenantBranding(), companyName: "QA Workspace", slug: "qa-workspace"};
 applyBrandingHead(branding); const links = [...document.querySelectorAll("link[rel]")]; expect(links.length).toBeGreaterThan(0);
 const spies = links.map(link => vi.spyOn(link, "setAttribute"));
 applyBrandingHead(branding); applyBrandingHead(branding);
 for (const spy of spies) expect(spy).not.toHaveBeenCalled(); expect(documentHeadMatchesBranding(branding)).toBe(true);
 applyBrandingHead({...branding, companyName: "Updated workspace", slug: "updated-workspace"});
 expect(document.title).toBe("Updated workspace");
});
