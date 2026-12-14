import { expect, it } from "vitest";
import { createDefaultSkillAssessmentCatalog } from "./defaults";
import { skillAssessmentIntroFromCatalog, skillAssessmentIntroText } from "./intro";

it("uses the profession name instead of a fixed nursing sentence", () => {
  expect(skillAssessmentIntroText({ professionName: "Cashier" })).toBe(
    "This checklist is a general guideline for the level of your skills in Cashier. Please use the scale below to describe your experience in each area listed below."
  );
  expect(skillAssessmentIntroText({ professionName: "Nursing", specialtyName: "ICU" })).toContain(
    "Nursing (ICU)"
  );
  expect(skillAssessmentIntroText({})).not.toMatch(/nursing|client facilities/i);
});

it("shows the description saved on that profession's assessment", () => {
  const catalog = createDefaultSkillAssessmentCatalog();
  catalog.professionProfiles["prof-cashier"] = {
    description: "Rate your register, stocking, and customer-service experience.",
    department: null,
    level: null,
    employmentType: null,
    workLocation: null,
  };
  expect(
    skillAssessmentIntroFromCatalog(catalog, {
      professionName: "Cashier",
      professionIds: ["prof-cashier"],
    })
  ).toBe("Rate your register, stocking, and customer-service experience.");
});
