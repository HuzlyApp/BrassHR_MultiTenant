import { describe, expect, it } from "vitest";
import {
  normalizeOwnerSignupBody,
  signupAddress1ValidationMessage,
  signupAddress2ValidationMessage,
  signupAddressVerificationMessage,
  validateOwnerSignupDetails,
  validateOwnerSignupPassword,
  validateOwnerSignupZipForState,
} from "@/lib/signup/owner-signup";

describe("validateOwnerSignupPassword", () => {
  it("requires at least one number", () => {
    expect(validateOwnerSignupPassword("PasswordOnly")).toMatch(/number/i);
    expect(validateOwnerSignupPassword("Password1234")).toBeNull();
  });

  it("still requires length and letter casing", () => {
    expect(validateOwnerSignupPassword("Pass1")).toMatch(/12 characters/i);
    expect(validateOwnerSignupPassword("password1234")).toMatch(/uppercase/i);
    expect(validateOwnerSignupPassword("PASSWORD1234")).toMatch(/lowercase/i);
  });
});

describe("validateOwnerSignupZipForState", () => {
  it("accepts a California ZIP when state is CA", () => {
    expect(validateOwnerSignupZipForState("90012", "CA", "California")).toBeNull();
  });

  it("rejects a New York ZIP when state is California", () => {
    const error = validateOwnerSignupZipForState("10001", "CA", "California");
    expect(error).toMatch(/California/i);
  });

  it("requires a state before validating ZIP", () => {
    expect(validateOwnerSignupZipForState("90012", "", "California")).toMatch(/state/i);
  });
});

describe("validateOwnerSignupDetails", () => {
  const validBase = {
    firstName: "Jane",
    lastName: "Doe",
    workEmail: "jane@acme.com",
    jobTitle: "HR",
    companyName: "Harbor City Brews",
    industry: "Hospitality / Food Service",
    isStaffingCompany: false as boolean | null,
    phone: "2135550198",
    city: "Los Angeles",
    state: "California",
    zipCode: "90012",
    address1: "123 Main Street",
    address2: "",
    companySize: "1-10",
  };

  it("rejects a partial ZIP when one is provided", () => {
    const error = validateOwnerSignupDetails({
      ...validBase,
      zipCode: "900",
    });
    expect(error).toMatch(/5-digit/i);
  });

  it("allows staffing signup without ZIP, street address, or company size", () => {
    expect(
      validateOwnerSignupDetails({
        ...validBase,
        isStaffingCompany: true,
        companySize: "",
        jobTitle: "",
        zipCode: "",
        address1: "",
        phone: "",
      })
    ).toBeNull();
  });

  it("requires company size, address, ZIP, and phone for SMB signup", () => {
    expect(
      validateOwnerSignupDetails({
        ...validBase,
        isStaffingCompany: false,
        companySize: "",
        address1: "",
        zipCode: "",
        phone: "",
      })
    ).toMatch(/company size|employees/i);
    expect(
      validateOwnerSignupDetails({
        ...validBase,
        isStaffingCompany: false,
        companySize: "1-10",
        address1: "",
        zipCode: "90012",
        phone: "2135550198",
      })
    ).toMatch(/address/i);
    expect(
      validateOwnerSignupDetails({
        ...validBase,
        isStaffingCompany: false,
        companySize: "1-10",
        address1: "123 Main Street",
        zipCode: "",
        phone: "2135550198",
      })
    ).toMatch(/ZIP/i);
  });

  it("requires company name, industry, and staffing answer", () => {
    expect(validateOwnerSignupDetails({ ...validBase, companyName: "" })).toMatch(/company name/i);
    expect(validateOwnerSignupDetails({ ...validBase, industry: "" })).toMatch(/industry/i);
    expect(validateOwnerSignupDetails({ ...validBase, isStaffingCompany: null })).toMatch(
      /staffing company/i
    );
  });

  it("accepts multiple industries and rejects invalid labels", () => {
    expect(
      validateOwnerSignupDetails({
        ...validBase,
        industry: "Healthcare",
        industries: ["Healthcare", "Home Care / Home Health"],
      })
    ).toBeNull();
    expect(
      validateOwnerSignupDetails({
        ...validBase,
        industry: "",
        industries: ["Not A Real Industry"],
      })
    ).toMatch(/valid industry/i);
  });

  it("validates street address format when address 1 is provided", () => {
    const error = validateOwnerSignupDetails({
      ...validBase,
      address1: "uyrtert",
    });
    expect(error).toMatch(/street number/i);
  });

  it("accepts valid address details", () => {
    expect(validateOwnerSignupDetails(validBase)).toBeNull();
  });

  it("rejects first or last names longer than 50 characters", () => {
    expect(validateOwnerSignupDetails({ ...validBase, firstName: "a".repeat(50) })).toBeNull();
    expect(validateOwnerSignupDetails({ ...validBase, firstName: "a".repeat(51) })).toBe(
      "First name must be 50 characters or fewer."
    );
    expect(validateOwnerSignupDetails({ ...validBase, lastName: "a".repeat(51) })).toBe(
      "Last name must be 50 characters or fewer."
    );
  });
});

describe("signupAddress1ValidationMessage", () => {
  it("rejects text without a street number", () => {
    expect(signupAddress1ValidationMessage("uyrtert")).toMatch(/street number/i);
  });
});

describe("signupAddressVerificationMessage", () => {
  it("requires a selected Mapbox address after format validation passes", () => {
    expect(
      signupAddressVerificationMessage({
        address1: "100 Main Street",
        isAddressVerified: false,
        showError: true,
      })
    ).toMatch(/select a street address/i);
  });

  it("returns null when address is verified", () => {
    expect(
      signupAddressVerificationMessage({
        address1: "100 Main Street",
        isAddressVerified: true,
        showError: true,
      })
    ).toBeNull();
  });
});

describe("signupAddress2ValidationMessage", () => {
  it("skips validation when same as address 1", () => {
    expect(signupAddress2ValidationMessage("", { sameAsAddress1: true })).toBeNull();
  });
});

describe("normalizeOwnerSignupBody", () => {
  it("keeps only the first 5 ZIP digits", () => {
    const normalized = normalizeOwnerSignupBody({ zipCode: "90210-1234" });
    expect(normalized.zipCode).toBe("90210");
  });
});
