import { describe, expect, it } from "vitest";
import { omitFacilityPortalRolesForSmb } from "./app-role";

const roles = [
  { role_key: "admin", label: "Admin" },
  { role_key: "recruiter", label: "Recruiter" },
  { role_key: "client_portal", label: "Client" },
  { role_key: "facility_manager", label: "Facility Manager" },
];

describe("omitFacilityPortalRolesForSmb", () => {
  it("hides Client and Facility Manager for SMB", () => {
    expect(omitFacilityPortalRolesForSmb(roles, true).map((role) => role.role_key)).toEqual([
      "admin",
      "recruiter",
    ]);
  });

  it("keeps Client and Facility Manager for staffing", () => {
    expect(omitFacilityPortalRolesForSmb(roles, false).map((role) => role.role_key)).toEqual([
      "admin",
      "recruiter",
      "client_portal",
      "facility_manager",
    ]);
  });
});
