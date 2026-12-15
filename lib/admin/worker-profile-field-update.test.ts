import { describe, expect, it } from "vitest";
import { buildWorkerUpdatePayload, normalizeWorkerFieldValue } from "./worker-profile-field-update";

describe("candidate profile field mapping", () => {
  it("keeps allied-health role independent of summary and address fields", () => {
    const payload = buildWorkerUpdatePayload("allied_health_role", "Respiratory Therapist");
    expect(payload).toMatchObject({ allied_health_role: "Respiratory Therapist" });
    expect(payload).not.toHaveProperty("about_me");
    expect(payload).not.toHaveProperty("city");
    expect(payload).not.toHaveProperty("zip");
  });
  it("maps address and summary edits only to their own database columns", () => {
    expect(buildWorkerUpdatePayload("city", "Raleigh")).toMatchObject({ city: "Raleigh" });
    expect(buildWorkerUpdatePayload("about_me", "Experienced applicant")).toMatchObject({ about_me: "Experienced applicant" });
    expect(buildWorkerUpdatePayload("about_me", "Experienced applicant")).not.toHaveProperty("allied_health_role");
  });
});

it("BUG-579 rejects HTML-like About Me while retaining plain text and clearing", () => {
 expect(normalizeWorkerFieldValue("about_me", "QA-TEST <b>about</b>")).toMatchObject({ok: false, error: "About Me must be plain text without HTML tags."});
 expect(normalizeWorkerFieldValue("about_me", "Experience with adults & children")).toEqual({ok: true, dbValue: "Experience with adults & children"});
 expect(normalizeWorkerFieldValue("about_me", "")).toEqual({ok: true, dbValue: null});
});
