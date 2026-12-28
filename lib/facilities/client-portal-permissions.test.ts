import { describe, expect, it } from "vitest";
import {
  canClientPerform,
  DEFAULT_VIEW_ONLY_PERMISSIONS,
  detectClientPermissionPreset,
  FULL_ACCESS_PERMISSIONS,
  resolveEffectiveClientPermissions,
} from "./client-portal-permissions";

describe("client portal permissions", () => {
  it("detects full, view_only, and custom presets accurately", () => {
    expect(detectClientPermissionPreset(FULL_ACCESS_PERMISSIONS)).toBe("full");
    expect(detectClientPermissionPreset(DEFAULT_VIEW_ONLY_PERMISSIONS)).toBe("view_only");
    expect(
      detectClientPermissionPreset({
        ...FULL_ACCESS_PERMISSIONS,
        showBillRates: false,
      })
    ).toBe("custom");
  });

  it("enforces view-only sub-role restrictions even when client has full access", () => {
    const resolved = resolveEffectiveClientPermissions(FULL_ACCESS_PERMISSIONS, "view_only");
    expect(resolved.canView).toBe(true);
    expect(resolved.canCreateShifts).toBe(false);
    expect(resolved.canEditShifts).toBe(false);
    expect(resolved.canCancelShifts).toBe(false);
    expect(resolved.canFlagAttendance).toBe(false);
    expect(resolved.canRateWorkers).toBe(false);

    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "view_only", "view")).toBe(true);
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "view_only", "download")).toBe(true);
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "view_only", "create")).toBe(false);
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "view_only", "approveAssign")).toBe(false);
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "view_only", "attendance")).toBe(false);
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "view_only", "rate")).toBe(false);
  });

  it("allows enabled actions for admin and manager sub-roles", () => {
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "admin", "create")).toBe(true);
    expect(canClientPerform(FULL_ACCESS_PERMISSIONS, "manager", "approveAssign")).toBe(true);
    expect(canClientPerform(DEFAULT_VIEW_ONLY_PERMISSIONS, "admin", "create")).toBe(false);
  });
});
