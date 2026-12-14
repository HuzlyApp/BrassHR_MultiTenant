import { describe, expect, it } from "vitest";
import {
  normalizeAgreementEmploymentType,
  pickAgreementEmploymentType,
} from "@/lib/applicant-portal/agreement-employment-type";

describe("agreement employment type", () => {
  it("normalizes job and payroll labels", () => {
    expect(normalizeAgreementEmploymentType("W-2")).toBe("W2");
    expect(normalizeAgreementEmploymentType("1099")).toBe("1099");
    expect(normalizeAgreementEmploymentType("contractor")).toBe("Contract");
    expect(normalizeAgreementEmploymentType("")).toBeNull();
  });

  it("prefers the job type over the worker conversion type", () => {
    expect(pickAgreementEmploymentType(["1099", "w2", null])).toBe("1099");
    expect(pickAgreementEmploymentType([null, "w2"])).toBe("W2");
  });
});