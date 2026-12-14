import { expect, it } from "vitest";
import { applicationAnswerRows, applicationSummaryAnswers } from "./application-summary";
it("renders recorded answers without disclosing internal credentials or nested provider state", () => {
  expect(applicationAnswerRows({ answers: { can_relocate: true, years: 4, note: "Available", signing_token: "secret", ssn: "secret", internal: { key: "secret" } } })).toEqual([
    { label: "can relocate", value: "Yes" }, { label: "years", value: "4" }, { label: "note", value: "Available" },
  ]);
});

it("keeps application answers when a step title is missing", () => {
  const titles = new Map([["step-1", "Work history"]]);
  expect(
    applicationSummaryAnswers(
      [
        { id: "row-1", onboarding_step_id: "step-1", data: { answers: { employer: "Zippy" } } },
        { id: "row-2", onboarding_step_id: "missing", data: { answers: { licensed: false } } },
        { id: "row-3", onboarding_step_id: null, data: { signing_token: "secret" } },
      ],
      titles
    )
  ).toEqual([
    { id: "row-1", title: "Work history", fields: [{ label: "employer", value: "Zippy" }] },
    { id: "row-2", title: "Application step", fields: [{ label: "licensed", value: "No" }] },
  ]);
});
