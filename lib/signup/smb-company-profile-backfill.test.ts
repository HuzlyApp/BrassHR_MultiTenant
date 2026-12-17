import { describe, expect, it } from "vitest";
import {
  buildSmbCompanyProfileBackfill,
  type TenantCompanyProfileRow,
} from "./smb-company-profile-backfill";

const emptyTenant: TenantCompanyProfileRow = {
  industry: null,
  company_size: null,
  city: null,
  state: null,
  address_line_1: null,
  phone: null,
  email: null,
  postal_code: null,
};
const context = { stateCode: "TX", allowedStateNames: ["Texas", "California"] };
const owner = {
  email: "owner@bakery.example.com",
  phone: "(512) 555-0142",
  address_line1: "100 Congress Ave",
  city: "Austin",
  state: "Texas",
  zip_code: "78701",
  metadata: { industries: ["Healthcare"], company_size: "1-10" },
};

describe("buildSmbCompanyProfileBackfill (NEW-SMB-2)", () => {
  it("fills every empty Company Profile field from signup details", () => {
    expect(buildSmbCompanyProfileBackfill(emptyTenant, owner, context)).toEqual({
      industry: "Healthcare",
      company_size: "1-10",
      state: "Texas",
      city: "Austin",
      address_line_1: "100 Congress Ave",
      phone: "(512) 555-0142",
      email: "owner@bakery.example.com",
      postal_code: "78701",
      primary_city: "Austin",
      primary_state: "Texas",
      hq_state: "Texas",
      primary_postal_code: "78701",
    });
  });

  it("never overwrites values the owner already saved", () => {
    const patch = buildSmbCompanyProfileBackfill(
      { ...emptyTenant, phone: "(737) 555-0100", industry: "Allied Health" },
      owner,
      context
    );
    expect(patch.phone).toBeUndefined();
    expect(patch.industry).toBeUndefined();
    expect(patch.email).toBe("owner@bakery.example.com");
  });

  it("skips values Company Profile would reject so a later Save is never blocked", () => {
    const patch = buildSmbCompanyProfileBackfill(
      emptyTenant,
      {
        ...owner,
        phone: "555-CALL-NOW",
        zip_code: "9021",
        metadata: { industry: "Not a real industry", company_size: "lots" },
      },
      context
    );
    expect(patch.phone).toBeUndefined();
    expect(patch.industry).toBeUndefined();
    expect(patch.company_size).toBeUndefined();
    expect(patch.postal_code).toBeUndefined();
    expect(patch.city).toBe("Austin");
  });

  it("drops a ZIP that does not belong to the tenant's state or has no resolvable state", () => {
    expect(
      buildSmbCompanyProfileBackfill(emptyTenant, { ...owner, zip_code: "90210" }, context).postal_code
    ).toBeUndefined();
    expect(
      buildSmbCompanyProfileBackfill(emptyTenant, owner, { allowedStateNames: ["Texas"] }).postal_code
    ).toBeUndefined();
  });
});
