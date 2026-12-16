import { describe, expect, it } from "vitest";
import { NOTIFICATION_CATEGORIES, notificationCategoriesForEdition } from "./settings-catalog";

describe("notificationCategoriesForEdition (BUG-536 / NEW-SMB-3)", () => {
  it("keeps every category for Staffing and while the edition is loading", () => {
    expect(notificationCategoriesForEdition("staffing")).toEqual(NOTIFICATION_CATEGORIES);
    expect(notificationCategoriesForEdition(null)).toEqual(NOTIFICATION_CATEGORIES);
  });

  it("hides the Staffing-only Client & Orders category for SMB", () => {
    const ids = notificationCategoriesForEdition("smb").map((category) => category.id);
    expect(ids).toEqual(["recruitment", "workers", "compliance"]);
    expect(notificationCategoriesForEdition("smb").some((c) => c.title === "Client & Orders")).toBe(false);
  });
});
