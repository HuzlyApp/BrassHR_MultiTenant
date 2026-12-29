import { describe, expect, it } from "vitest";
import { workflowHasReleasedOffer, type OfferReleaseStepRecord } from "./offer-release";

function step(
  partial: Partial<OfferReleaseStepRecord> & Pick<OfferReleaseStepRecord, "position" | "title" | "step_type">
): OfferReleaseStepRecord {
  return {
    is_required: true,
    status: "pending",
    phase: "pre_hire",
    snapshot_step_id: partial.step_type,
    ...partial,
  };
}

const testCompanyReady: OfferReleaseStepRecord[] = [
  step({ position: 13, title: "Pay and Start Date", step_type: "pay-and-start-date", status: "completed" }),
  step({ position: 14, title: "Authorization e-sign", step_type: "employee-agreement", status: "completed" }),
  step({ position: 15, title: "Offer prep", step_type: "offer-prep", status: "completed" }),
  step({ position: 16, title: "Pay Rate Accepted", step_type: "offer-acceptance", status: "pending" }),
];

describe("workflowHasReleasedOffer", () => {
  it("releases Pay Rate Accepted after recruiter offer steps are complete", () => {
    expect(workflowHasReleasedOffer(testCompanyReady, "in_progress")).toBe(true);
    expect(workflowHasReleasedOffer(testCompanyReady)).toBe(true);
  });

  it("still releases this Test Company candidate when earlier screening steps remain pending", () => {
    const records = [
      step({ position: 4, title: "Reference Verification", step_type: "reference-verification", status: "pending" }),
      step({ position: 6, title: "Internal Select", step_type: "internal-select", status: "pending" }),
      ...testCompanyReady,
    ];
    expect(workflowHasReleasedOffer(records, "in_progress")).toBe(true);
  });

  it("does not release while Offer prep is still pending", () => {
    const records = testCompanyReady.map((record) =>
      record.step_type === "offer-prep" ? { ...record, status: "pending" } : record
    );
    expect(workflowHasReleasedOffer(records, "in_progress")).toBe(false);
  });

  it("does not release while Pay and Start Date is still pending", () => {
    const records = testCompanyReady.map((record) =>
      record.step_type === "pay-and-start-date" ? { ...record, status: "pending" } : record
    );
    expect(workflowHasReleasedOffer(records)).toBe(false);
  });

  it("releases other tenant workflows once the required step before acceptance is done", () => {
    const records = [
      step({ position: 8, title: "Offer prep", step_type: "offer-prep", status: "completed" }),
      step({ position: 9, title: "Authorization e-sign", step_type: "employee-agreement", status: "completed" }),
      step({ position: 10, title: "Offer accepted", step_type: "offer-acceptance", status: "pending" }),
    ];
    expect(workflowHasReleasedOffer(records)).toBe(true);
  });

  it("keeps acceptance locked when the required step before it is unfinished", () => {
    const records = [
      step({ position: 8, title: "Offer prep", step_type: "offer-prep", status: "completed" }),
      step({ position: 9, title: "I-9 Section 1", step_type: "i9-right-to-work-verification", status: "pending" }),
      step({ position: 10, title: "Offer accepted", step_type: "offer-acceptance", status: "pending" }),
    ];
    expect(workflowHasReleasedOffer(records)).toBe(false);
  });

  it("does not treat a workflow with no offer acceptance step as released", () => {
    expect(
      workflowHasReleasedOffer([
        step({ position: 1, title: "Offer prep", step_type: "offer-prep", status: "completed" }),
      ])
    ).toBe(false);
  });
});
