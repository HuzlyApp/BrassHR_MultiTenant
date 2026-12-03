import { describe, expect, it } from "vitest";
import { humanizeActivityAction } from "./humanize-activity-action";

describe("humanizeActivityAction", () => {
  it("shows document identity and the stored actor without exposing storage links", () => {
    expect(humanizeActivityAction("worker.document.uploaded", {
      document_title: "Resume", file_name: "resume-A.pdf", actor_name: "Carl",
      file_url: "https://private.invalid?token=secret",
    })).toBe("Uploaded document · Resume · resume-A.pdf · By Carl");
  });
  it("does not invent an actor when historical data has none", () => {
    expect(humanizeActivityAction("worker.document.view", { file_name: "id.pdf" }))
      .toBe("Viewed document · id.pdf · Actor unavailable");
  });
  it("retains the actor ID when a user no longer has a name in the tenant", () => {
    expect(humanizeActivityAction("worker.document.download_link", { actor_user_id: "former-user" }))
      .toBe("Downloaded document · By former-user");
  });
  it("maps known audit keys", () => {
    expect(humanizeActivityAction("worker.profile.view")).toBe("Viewed profile");
    expect(humanizeActivityAction("worker.checklist.view")).toBe("Viewed checklist");
  });

  it("keeps already human-readable labels", () => {
    expect(humanizeActivityAction("Applicant record created")).toBe("Applicant record created");
  });

  it("falls back to spaced title case", () => {
    expect(humanizeActivityAction("worker.attachments.view")).toBe("Viewed attachments");
    expect(humanizeActivityAction("custom.event.thing")).toMatch(/Thing|Custom/i);
  });
});
