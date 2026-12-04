import { expect, it } from "vitest";
import { applicationAnswerRows } from "./application-summary";
it("renders recorded answers without disclosing internal credentials or nested provider state", () => {
  expect(applicationAnswerRows({ answers: { can_relocate: true, years: 4, note: "Available", signing_token: "secret", ssn: "secret", internal: { key: "secret" } } })).toEqual([
    { label: "can relocate", value: "Yes" }, { label: "years", value: "4" }, { label: "note", value: "Available" },
  ]);
});
