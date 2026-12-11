import { describe, expect, it } from "vitest";
import {
  isExternalAccessExpired,
  matchesExternalJobScope,
  matchesExternalWorkerScope,
  normalizeAccessExpiresAt,
  normalizeExternalScopesInput,
  type ExternalUserAccess,
} from "@/lib/auth/external-users";

describe("external-users S7", () => {
  it("blocks client scope in SMB while accepting department, location, job, and profession", () => {
    const smbBlocked = normalizeExternalScopesInput(
      [{ scopeType: "client", scopeValue: "client-1" }],
      { isSmb: true }
    );
    expect("error" in smbBlocked).toBe(true);

    const valid = normalizeExternalScopesInput(
      [
        { scopeType: "department", scopeValue: "dept-icu", scopeLabel: "ICU" },
        { scopeType: "location", scopeValue: "Austin Main" },
        { scopeType: "job", scopeValue: "job-123" },
        { scopeType: "profession", scopeValue: "prof-rn" },
        { scopeType: "location", scopeValue: "Austin Main" },
      ],
      { isSmb: true }
    );
    expect("scopes" in valid && valid.scopes).toHaveLength(4);
  });

  it("normalizes YYYY-MM-DD access expiration dates to end-of-day UTC and checks expiration", () => {
    const parsed = normalizeAccessExpiresAt("2025-01-15");
    expect("value" in parsed && parsed.value).toBe("2025-01-15T23:59:59.999Z");
    expect(isExternalAccessExpired("2025-01-15T23:59:59.999Z", Date.parse("2025-01-16T00:00:00.000Z"))).toBe(true);
    expect(isExternalAccessExpired("2025-01-15T23:59:59.999Z", Date.parse("2025-01-15T12:00:00.000Z"))).toBe(false);
    expect(isExternalAccessExpired(null)).toBe(false);
  });

  it("enforces external scope matching for jobs and workers and denies expired/unscoped access", () => {
    const scopedAccess: ExternalUserAccess = {
      isExternal: true,
      expired: false,
      externalRoleType: "outsourced_recruiter",
      firmName: "TalentBridge",
      accessExpiresAt: null,
      scopes: [
        { scopeType: "department", scopeValue: "dept-1" },
        { scopeType: "location", scopeValue: "Dallas Clinic" },
      ],
      departments: ["dept-1"],
      locations: ["Dallas Clinic"],
      jobIds: [],
      professionIds: [],
    };

    expect(matchesExternalJobScope(scopedAccess, { id: "j1", department_id: "dept-1", location: "Houston" })).toBe(true);
    expect(matchesExternalJobScope(scopedAccess, { id: "j2", department: "Finance", location: "Dallas Clinic" })).toBe(true);
    expect(matchesExternalJobScope(scopedAccess, { id: "j3", department: "Finance", location: "Miami" })).toBe(false);

    expect(matchesExternalWorkerScope(scopedAccess, { location: "Dallas Clinic" })).toBe(true);
    expect(matchesExternalWorkerScope(scopedAccess, { location: "Seattle" })).toBe(false);

    const expiredAccess: ExternalUserAccess = { ...scopedAccess, expired: true };
    expect(matchesExternalJobScope(expiredAccess, { id: "j1", department_id: "dept-1" })).toBe(false);
    expect(matchesExternalWorkerScope(expiredAccess, { location: "Dallas Clinic" })).toBe(false);
  });
});
