import { describe, expect, it } from "vitest";
import { firstClientLocationError, validateClientLocationFields, validateClientZipCode } from "./validation";

describe("client city/state/ZIP consistency", () => {
  it("allows empty optional location fields", () => {
    expect(validateClientLocationFields("", "", "")).toEqual({});
    expect(validateClientZipCode("")).toBeNull();
  });

  it("rejects invalid ZIP format", () => {
    expect(validateClientLocationFields("Austin", "Texas", "12").zipCode).toContain("5-digit ZIP");
  });

  it("rejects out-of-state ZIP (North Reading MA with NYC ZIP)", () => {
    const errors = validateClientLocationFields("North Reading", "Massachusetts", "10001");
    expect(errors.zipCode).toContain("10001");
    expect(errors.zipCode).toContain("Massachusetts");
    expect(firstClientLocationError(errors)).toContain("10001");
  });

  it("rejects Austin TX with NYC ZIP 10001", () => {
    const errors = validateClientLocationFields("Austin", "TX", "10001");
    expect(errors.zipCode).toMatch(/10001.*Texas|does not match Texas/i);
  });

  it("accepts matching North Reading MA ZIP 01864", () => {
    expect(validateClientLocationFields("North Reading", "Massachusetts", "01864")).toEqual({});
  });

  it("rejects invalid state names when provided", () => {
    expect(validateClientLocationFields("Austin", "Atlantis", "78701").state).toBe(
      "Select a valid US state."
    );
  });
});
