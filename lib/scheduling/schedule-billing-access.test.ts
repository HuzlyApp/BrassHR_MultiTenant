import { describe, expect, it } from "vitest";
import {
  canViewScheduleBilling,
  omitShiftBillRate,
  omitWeekBillRates,
} from "./schedule-billing-access";

describe("canViewScheduleBilling", () => {
  it("lets Admin and Manager see Staffing billing", () => {
    expect(canViewScheduleBilling({ edition: "staffing", role: "admin" })).toBe(true);
    expect(canViewScheduleBilling({ edition: "staffing", role: "manager" })).toBe(true);
    expect(canViewScheduleBilling({ edition: "staffing", role: "recruiter", godAdmin: true })).toBe(true);
  });

  it("hides billing from Schedulers unless View billing is granted", () => {
    expect(canViewScheduleBilling({ edition: "staffing", role: "recruiter" })).toBe(false);
    expect(canViewScheduleBilling({ edition: "staffing", role: "client" })).toBe(false);
    expect(canViewScheduleBilling({ edition: "staffing", role: "scheduler", viewBillingGranted: true })).toBe(true);
  });

  it("never shows billing in SMB", () => {
    expect(canViewScheduleBilling({ edition: "smb", role: "admin" })).toBe(false);
    expect(canViewScheduleBilling({ edition: "smb", role: "manager" })).toBe(false);
  });
});

describe("omitWeekBillRates", () => {
  it("omits bill rates when billing is hidden", () => {
    const redacted = omitWeekBillRates(
      {
        shifts: [{ id: "s1", billRatePerHour: 58 } as never],
        meta: { tenantId: "t" },
      },
      false
    );
    expect(redacted.meta.canViewBilling).toBe(false);
    expect("billRatePerHour" in redacted.shifts[0]!).toBe(false);
    expect(omitShiftBillRate({ billRatePerHour: 40, id: "x" })).toEqual({ id: "x" });
  });
});
