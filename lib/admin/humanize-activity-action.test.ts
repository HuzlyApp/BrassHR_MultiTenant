import { describe, expect, it } from "vitest";
import {
  formatActivityDetailSummary,
  humanizeActivityAction,
} from "./humanize-activity-action";

describe("humanizeActivityAction", () => {
  it("maps known audit keys", () => {
    expect(humanizeActivityAction("worker.profile.view")).toBe("Viewed profile");
    expect(humanizeActivityAction("worker.checklist.view")).toBe("Viewed checklist");
    expect(humanizeActivityAction("worker.document.view")).toBe("Viewed document");
    expect(humanizeActivityAction("worker.document.download_link")).toBe("Downloaded document");
    expect(humanizeActivityAction("worker.document.uploaded")).toBe("Uploaded document");
    expect(humanizeActivityAction("worker.profile.pay_rate_update")).toBe("Updated pay rate");
  });

  it("keeps already human-readable labels", () => {
    expect(humanizeActivityAction("Applicant record created")).toBe("Applicant record created");
  });

  it("falls back to spaced title case", () => {
    expect(humanizeActivityAction("worker.attachments.view")).toBe("Viewed attachments");
    expect(humanizeActivityAction("custom.event.thing")).toMatch(/Thing|Custom/i);
  });

  it("formats document filenames and pay rate changes for Activity History (BUG-410, BUG-372)", () => {
    expect(
      formatActivityDetailSummary("worker.document.download_link", {
        source: "credential",
        file_name: "nursing-license.pdf",
      })
    ).toBe("nursing-license.pdf");
    expect(
      formatActivityDetailSummary("worker.profile.pay_rate_update", {
        previous_rate: 25,
        previous_period: "Hourly",
        new_rate: 32.5,
        period: "Hourly",
      })
    ).toBe("$25/hr → $32.5/hr");
  });
});
