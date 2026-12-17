import { describe, expect, it } from "vitest";
import { applicantSkillCategories } from "./catalog";
import {
  createDefaultSkillAssessmentCatalog,
  defaultSkillAssessmentCatalogForEdition,
} from "./defaults";
import { publishedCatalogForApplicants, type TenantSkillAssessmentSettingsRecord } from "./load-settings";

function record(published: TenantSkillAssessmentSettingsRecord["published"]): TenantSkillAssessmentSettingsRecord {
  return {
    tenantId: "tenant-a",
    draft: createDefaultSkillAssessmentCatalog(),
    published,
    publishedVersion: published ? 1 : 0,
    publishedAt: null,
    draftUpdatedAt: null,
    enabled: true,
    allowSkip: true,
  };
}

describe("SMB skill assessment defaults (BUG-553)", () => {
  it("keeps the clinical seed for Staffing and gives SMB an empty catalog", () => {
    expect(defaultSkillAssessmentCatalogForEdition("staffing").categories.length).toBeGreaterThan(0);
    expect(defaultSkillAssessmentCatalogForEdition(null).categories.length).toBeGreaterThan(0);
    expect(defaultSkillAssessmentCatalogForEdition("smb").categories).toEqual([]);
  });

  it("falls back by edition only when nothing is published", () => {
    expect(publishedCatalogForApplicants(record(null), "smb").categories).toEqual([]);
    expect(publishedCatalogForApplicants(record(null)).categories.map((c) => c.name)).toContain(
      "Basic Patient Care & Hygiene"
    );
    const custom = { ...createDefaultSkillAssessmentCatalog(), categories: [] };
    expect(publishedCatalogForApplicants(record(custom), "smb")).toBe(custom);
  });

  it("hides unscoped clinical seed categories from SMB applicants but keeps SMB-authored ones", () => {
    const catalog = createDefaultSkillAssessmentCatalog();
    const seed = catalog.categories[0];
    catalog.categories = [
      ...catalog.categories,
      { ...seed, id: "smb-cash", slug: "cash-handling", name: "Cash Handling" },
      { ...catalog.categories[1], professionId: "profession-nurse" },
    ];
    const smb = applicantSkillCategories(catalog, null, { edition: "smb" }).map((c) => c.name);
    expect(smb).toContain("Cash Handling");
    expect(smb).not.toContain("Basic Patient Care & Hygiene");
    // A seed category an SMB admin linked to a profession still shows.
    expect(smb).toContain(catalog.categories[1].name);
    // Staffing is unchanged.
    expect(applicantSkillCategories(catalog, null, { edition: "staffing" }).map((c) => c.name)).toContain(
      "Basic Patient Care & Hygiene"
    );
  });
});
