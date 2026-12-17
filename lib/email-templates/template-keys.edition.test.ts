import { describe, expect, it } from "vitest";
import { EMAIL_TEMPLATE_TYPE_LABELS, emailTemplateDisplayLabel } from "./template-keys";

describe("emailTemplateDisplayLabel (BUG-536 / NEW-SMB-3)", () => {
  it("keeps Staffing placement wording", () => {
    expect(emailTemplateDisplayLabel("placement_accepted", "staffing")).toBe(EMAIL_TEMPLATE_TYPE_LABELS.placement_accepted);
    expect(emailTemplateDisplayLabel("placement_accepted", null)).toBe(EMAIL_TEMPLATE_TYPE_LABELS.placement_accepted);
  });

  it("uses SMB wording for the placement template and leaves other labels alone", () => {
    expect(emailTemplateDisplayLabel("placement_accepted", "smb")).toBe("Offer accepted — start onboarding");
    expect(emailTemplateDisplayLabel("welcome", "smb")).toBe("Welcome email");
  });

  it("falls back to the stored name or key for unknown templates", () => {
    expect(emailTemplateDisplayLabel("custom_key", "smb", "My template")).toBe("My template");
    expect(emailTemplateDisplayLabel("custom_key", "smb")).toBe("custom_key");
  });
});
