import { expect, it } from "vitest";
import { activeSkillCategories } from "./catalog";
import { createDefaultSkillAssessmentCatalog } from "./defaults";

it("excludes empty categories with any label from candidate assessment requirements", () => {
  const catalog = createDefaultSkillAssessmentCatalog();
  const populated = catalog.categories[0];
  catalog.categories = [populated, ...["New category", "QA leftover", "Clinical test"].map((name, i) => ({...populated, id: `empty-${i}`, slug: `empty-${i}`, name, questions: []}))];
  expect(activeSkillCategories(catalog)).toEqual([populated]);
  expect(catalog.categories).toHaveLength(4);
});

it("keeps a populated category hidden while inactive", () => {
  const catalog = createDefaultSkillAssessmentCatalog();
  catalog.categories = catalog.categories.map(category => ({...category, isActive: false}));
  expect(activeSkillCategories(catalog)).toEqual([]);
});
