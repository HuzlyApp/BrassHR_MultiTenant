import { describe, expect, it } from "vitest";
import {
  buildTenantBrandingUpdate,
  requireBrandingText,
} from "@/lib/tenant/branding-fields";

describe("requireBrandingText", () => {
  it("rejects empty values and over-length input without truncating", () => {
    expect(() => requireBrandingText("   ", 120, "Login headline")).toThrow(
      /Login headline is required/i
    );
    expect(() => requireBrandingText("x".repeat(121), 120, "Login headline")).toThrow(
      /120 characters or fewer/i
    );
    expect(requireBrandingText(" Welcome ", 120, "Login headline")).toBe("Welcome");
  });
});

describe("buildTenantBrandingUpdate", () => {
  it("requires login headline and does not silently truncate it", () => {
    expect(() => buildTenantBrandingUpdate({ welcomeHeadline: "" })).toThrow(
      /Login headline is required/i
    );
    expect(() =>
      buildTenantBrandingUpdate({ welcomeHeadline: "a".repeat(130) })
    ).toThrow(/120 characters or fewer/i);
    expect(
      buildTenantBrandingUpdate({ welcomeHeadline: " Welcome to Zippy " }).welcome_headline
    ).toBe("Welcome to Zippy");
  });
});
