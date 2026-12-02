import { describe, expect, it } from "vitest";
import {
  SERVICE_AREA_COPY,
  readServiceAreaApiMessage,
  serviceAreaMessage,
} from "@/lib/service-area/copy";

describe("service area public copy", () => {
  it.each(["platform_hold", "outside_hiring_area"])("shows staff guidance for a candidate import rejection: %s", (reasonCode) => {
    const payload = {error: "This work location isn’t available yet.", code: "LOCATION_NOT_ENABLED", reasonCode, messageKey: "location_not_enabled"};
    const message = readServiceAreaApiMessage(payload, "Failed to import candidates", {staff: true});
    expect(message).toContain("administrator");
    expect(message).toContain(reasonCode === "platform_hold" ? "including for remote jobs" : "configured hiring area");
    expect(readServiceAreaApiMessage(payload)).toBe(SERVICE_AREA_COPY.location_not_enabled);
  });
  it("explains platform restrictions to staff while retaining public copy", () => {
    const payload = { error: { code: "platform_hold", messageKey: "location_not_enabled" } };
    expect(readServiceAreaApiMessage(payload, "Failed", { staff: true })).toContain("platform service-area policy");
    expect(readServiceAreaApiMessage(payload)).toBe(SERVICE_AREA_COPY.location_not_enabled);
    expect(readServiceAreaApiMessage({ error: { code: "outside_hiring_area" } }, "Failed", { staff: true })).toContain("company's configured hiring area");
  });
  it("does not advertise an excluded-state list or statute names", () => {
    const blob = Object.values(SERVICE_AREA_COPY).join(" ").toLowerCase();
    expect(blob).not.toMatch(/california|illinois|connecticut|new york city|aedt|ll144|compliance hold|blocked applicant|rejected/);
    expect(blob).not.toMatch(/we don’t hire|we don't hire|we don’t operate|we don't operate/);
  });

  it("uses the required location-not-available phrasing", () => {
    expect(SERVICE_AREA_COPY.location_not_available).toBe(
      "This work location isn’t available yet."
    );
    expect(SERVICE_AREA_COPY.location_not_enabled).toBe("This work location isn’t available yet.");
    expect(SERVICE_AREA_COPY.signup_waitlist).toBe(
      "BrassHR isn’t available for this business location yet."
    );
  });

  it("maps API envelopes to copy without naming holds", () => {
    expect(
      readServiceAreaApiMessage({ error: { messageKey: "location_not_enabled", field: "work_state" } })
    ).toBe(serviceAreaMessage("location_not_enabled"));
    expect(readServiceAreaApiMessage({ error: "This work location isn’t available yet." })).toBe(
      "This work location isn’t available yet."
    );
    expect(readServiceAreaApiMessage({}, "Failed to add candidate")).toBe("Failed to add candidate");
  });
});
