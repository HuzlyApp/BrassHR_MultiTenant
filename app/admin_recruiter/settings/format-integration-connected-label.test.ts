import { describe, expect, it } from "vitest";
import { formatIntegrationConnectedLabel } from "./IntegrationsSettingsPanel";

describe("formatIntegrationConnectedLabel", () => {
  const now = new Date("2026-12-01T15:00:00");

  it("never renders Connected on today", () => {
    expect(formatIntegrationConnectedLabel(undefined, now)).toBe("Connected today");
    expect(formatIntegrationConnectedLabel(null, now)).toBe("Connected today");
    expect(formatIntegrationConnectedLabel("today", now)).toBe("Connected today");
    expect(formatIntegrationConnectedLabel("Today", now)).toBe("Connected today");
  });

  it("uses Connected today for the same calendar day", () => {
    expect(formatIntegrationConnectedLabel("2026-12-01T08:00:00", now)).toBe(
      "Connected today"
    );
  });

  it("formats older dates as Connected on <date>", () => {
    expect(formatIntegrationConnectedLabel("2026-01-12", now)).toMatch(
      /^Connected on Jan 1[12], 2026$/
    );
    expect(formatIntegrationConnectedLabel("Jan 12, 2026", now)).toBe(
      "Connected on Jan 12, 2026"
    );
  });
});
