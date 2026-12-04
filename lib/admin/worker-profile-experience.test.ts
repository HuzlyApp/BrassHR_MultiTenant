import { describe, expect, it } from "vitest";
import {
  experienceDescriptionBullets,
  normalizeWorkerProfileExperienceItems,
  workerProfileExperienceTitle,
} from "@/lib/admin/worker-profile-experience";

describe("worker-profile-experience", () => {
  it("keeps valid resume experience rows", () => {
    const items = normalizeWorkerProfileExperienceItems([
      {
        company: "Acme",
        position: "Warehouse Staff",
        start_date: "2022",
        end_date: "2024",
        location: "AZ",
        description: "Order Processing: pack boxes\nInventory Control: scan barcodes",
      },
      { company: "", position: "" },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      company: "Acme",
      position: "Warehouse Staff",
    });
  });

  it("builds title and description bullets", () => {
    expect(
      workerProfileExperienceTitle({ position: "Warehouse Staff", company: "Acme" })
    ).toBe("Warehouse Staff");
    expect(
      experienceDescriptionBullets({
        description: "• Order Processing: pack boxes\n• Inventory Control: scan barcodes",
        achievements: undefined,
      })
    ).toEqual(["Order Processing: pack boxes", "Inventory Control: scan barcodes"]);
  });
});
