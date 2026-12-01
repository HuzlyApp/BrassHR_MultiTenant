import { describe, expect, it } from "vitest";
import { validateSkillAssessmentScoring } from "./catalog";
describe("BUG-403 scoring write validation", () => {
  it.each([0, -3, 2.5, 99999, Infinity, "abc"])("rejects invalid points %s", value => {
    expect(validateSkillAssessmentScoring({ scoring: { pointsPerQuestion: value } })).toMatch(/Points per question/);
  });
  it.each([-5, 150, 2.5, "abc"])("rejects invalid passing score %s", value => {
    expect(validateSkillAssessmentScoring({ scoring: { passingScore: value } })).toMatch(/Passing score/);
  });
  it.each([0, 70, 100])("accepts valid passing score %s and positive whole points", passingScore => {
    expect(validateSkillAssessmentScoring({ scoring: { passingScore, pointsPerQuestion: 1 } })).toBeNull();
  });
});
