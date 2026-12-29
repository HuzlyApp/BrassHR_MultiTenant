import { describe, expect, it } from "vitest";
import { buildPortalAccessEmailContent } from "./portal-access-email";

describe("buildPortalAccessEmailContent", () => {
  it("builds a button-styled applicant portal setup email", () => {
    const content = buildPortalAccessEmailContent({
      kind: "applicant",
      signup: true,
      recipientName: "Rakesh Reddy",
      tenantName: "Test Company",
      portalLink: "https://brasshr-devmode.example/candidate-access?tenant=testcompany#token_hash=abc&setup=1",
      supportEmail: "support@brasshr.com",
    });

    expect(content.templateKey).toBe("applicant_portal_setup");
    expect(content.subject).toBe("Test Company: Set up your applicant portal");
    expect(content.bodyHtml).toContain("Set up applicant portal");
    expect(content.bodyHtml).toContain("background-color:#0F2744");
    expect(content.bodyHtml).toContain("candidate-access?tenant=testcompany");
    expect(content.bodyText).toContain("Rakesh Reddy");
  });

  it("builds a worker portal sign-in email", () => {
    const content = buildPortalAccessEmailContent({
      kind: "worker",
      signup: false,
      recipientName: "Rakesh Reddy",
      tenantName: "Test Company",
      portalLink: "https://example.test/candidate-access?tenant=testcompany#setup=0",
      supportEmail: "support@brasshr.com",
    });

    expect(content.templateKey).toBeNull();
    expect(content.subject).toBe("Test Company: Sign in to your worker portal");
    expect(content.bodyHtml).toContain("Sign in to worker portal");
    expect(content.bodyText).toContain("worker portal");
  });
});
