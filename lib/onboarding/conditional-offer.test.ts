import { describe, expect, it } from "vitest";
import {
  conditionalOfferDetails,
  conditionalOfferPreviousStep,
  isConditionalOfferStep,
  isOptionalByDefaultOfferStageStep,
  payRateInputFromCompensation,
  readConditionalOfferSentAt,
  readConditionalOfferSnapshot,
} from "./conditional-offer";

describe("conditional offer", () => {
  it("recognizes the conditional offer step", () => {
    expect(isConditionalOfferStep({ stepType: "conditional-offer" })).toBe(true);
    expect(isConditionalOfferStep({ title: "Conditional Offer" })).toBe(true);
    expect(isConditionalOfferStep({ stepType: "offer-acceptance", title: "Pay Rate Accepted" })).toBe(false);
  });

  it("treats Authorization and Conditional Offer as optional by default", () => {
    expect(isOptionalByDefaultOfferStageStep("authorization-esign")).toBe(true);
    expect(isOptionalByDefaultOfferStageStep("conditional-offer")).toBe(true);
    expect(isOptionalByDefaultOfferStageStep("employee-agreement")).toBe(false);
  });

  it("allows send when the previous step is optional or completed", () => {
    const records = [
      { id: "auth", position: 1, title: "Authorization", step_type: "authorization-esign", is_required: true, status: "pending" },
      { id: "offer", position: 2, title: "Conditional Offer", step_type: "conditional-offer", is_required: true, status: "pending" },
    ];
    expect(conditionalOfferPreviousStep(records).ready).toBe(false);
    expect(conditionalOfferPreviousStep(records.map((row) => (row.id === "auth" ? { ...row, is_required: false } : row))).ready).toBe(true);
    expect(conditionalOfferPreviousStep(records.map((row) => (row.id === "auth" ? { ...row, status: "completed" } : row))).ready).toBe(true);
    expect(conditionalOfferPreviousStep(records, new Map([["auth", "completed"]])).ready).toBe(true);
  });

  it("drops the start date and reads a sent snapshot", () => {
    expect(
      conditionalOfferDetails({
        position: "RN",
        jobNumber: "100",
        client: "Clinic",
        location: "Austin",
        employmentType: "W-2",
        schedule: "Days",
        compensation: "$40.00 / hour",
        startDate: "2027-01-15",
      })?.startDate
    ).toBeNull();
    expect(
      readConditionalOfferSnapshot({
        conditional_offer: { position: "RN", compensation: "$40.00 / hour", startDate: "2027-01-15" },
      })
    ).toMatchObject({ position: "RN", compensation: "$40.00 / hour", startDate: null });
    expect(readConditionalOfferSentAt({ conditional_offer_sent_at: "2026-12-31T10:00:00.000Z" })).toBe(
      "2026-12-31T10:00:00.000Z"
    );
    expect(payRateInputFromCompensation("$20.00 / hour")).toBe("20.00");
  });
});
