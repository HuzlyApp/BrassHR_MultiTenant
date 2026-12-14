import { describe, expect, it } from "vitest";
import {
  isPermissionResourceAllowedForEdition,
  permissionResourceDisplayForEdition,
  seededGrantForRole,
  SMB_GATED_PERMISSION_RESOURCES,
} from "@/lib/auth/permission-catalog";
import { isStaffingOnlyRecordForSmb } from "@/lib/tenant/smb-gating";

describe("SMB S4 role permissions and N4 record gating", () => {
  it("gates mail and chat resources in SMB while keeping Staffing untouched", () => {
    expect(SMB_GATED_PERMISSION_RESOURCES.has("mail")).toBe(true);
    expect(SMB_GATED_PERMISSION_RESOURCES.has("chat")).toBe(true);
    expect(isPermissionResourceAllowedForEdition("mail", "smb")).toBe(false);
    expect(isPermissionResourceAllowedForEdition("chat", "smb")).toBe(false);
    expect(isPermissionResourceAllowedForEdition("mail", "staffing")).toBe(true);
    expect(isPermissionResourceAllowedForEdition("hiring", "smb")).toBe(true);
  });

  it("renames organization label to Work Sites & Locations in SMB without changing Staffing", () => {
    const resource = {
      key: "organization",
      label: "Clients & Facilities",
      description: "Client profiles and facility details",
    };
    const smbDisplay = permissionResourceDisplayForEdition(resource, "smb");
    expect(smbDisplay.label).toBe("Work Sites & Locations");
    const staffingDisplay = permissionResourceDisplayForEdition(resource, "staffing");
    expect(staffingDisplay.label).toBe("Clients & Facilities");
  });

  it("seeds SMB manager grants with hiring/jobs/scheduling edit and people/organization view-only", () => {
    const hiring = seededGrantForRole(false, "hiring", { roleKey: "manager", edition: "smb" });
    expect(hiring).toEqual({ canView: true, canEdit: true, canDelete: false });

    const jobs = seededGrantForRole(false, "jobs", { roleKey: "manager", edition: "smb" });
    expect(jobs).toEqual({ canView: true, canEdit: true, canDelete: false });

    const people = seededGrantForRole(false, "people", { roleKey: "manager", edition: "smb" });
    expect(people).toEqual({ canView: true, canEdit: false, canDelete: false });

    const mail = seededGrantForRole(false, "mail", { roleKey: "manager", edition: "smb" });
    expect(mail).toBeNull();

    // Staffing manager behavior remains full when limited staff key in Staffing
    const staffingMail = seededGrantForRole(false, "mail", { roleKey: "manager", edition: "staffing" });
    expect(staffingMail).toEqual({ canView: true, canEdit: true, canDelete: true });
  });

  it("identifies EOR, RnR, and MSP records for SMB N4 global search exclusion", () => {
    expect(isStaffingOnlyRecordForSmb({ employment_type: "eor" })).toBe(true);
    expect(isStaffingOnlyRecordForSmb({ worker_type: "rnr" })).toBe(true);
    expect(isStaffingOnlyRecordForSmb({ source_type: "MSP" })).toBe(true);
    expect(isStaffingOnlyRecordForSmb({ msp_name: "AyaMSP" })).toBe(true);
    expect(isStaffingOnlyRecordForSmb({ external_requisition_id: "REQ-9" })).toBe(true);
    expect(isStaffingOnlyRecordForSmb({ employment_type: "w2", source_type: "Internal" })).toBe(false);
  });
});
