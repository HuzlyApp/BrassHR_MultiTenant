import { describe, expect, it } from "vitest";
import {
  findClientMergeFieldsInEmailTemplate,
  findClientMergeFieldsInRecruiterTemplate,
  isClientMergeFieldToken,
} from "@/lib/recruiter-templates/smb-template-guard";

describe("SMB P13 client merge field guard", () => {
  it("flags client, facility, msp, and bill_rate merge tokens", () => {
    expect(isClientMergeFieldToken("client_name")).toBe(true);
    expect(isClientMergeFieldToken("facility_id")).toBe(true);
    expect(isClientMergeFieldToken("msp_client")).toBe(true);
    expect(isClientMergeFieldToken("bill_rate")).toBe(true);
    expect(isClientMergeFieldToken("candidate_name")).toBe(false);
    expect(isClientMergeFieldToken("department")).toBe(false);
    expect(isClientMergeFieldToken("location")).toBe(false);
  });

  it("detects client merge fields inside recruiter template fields and metadata", () => {
    const flagged = findClientMergeFieldsInRecruiterTemplate({
      name: "Agency Agreement",
      description: "Placement for {{client_name}}",
      fields: [
        { variable_name: "candidate_name", app_data_source: "candidate_name", label: "Candidate" },
        { variable_name: "work_facility", app_data_source: "facility_name", label: "Facility" },
      ],
    });
    expect(flagged.hasClientMergeFields).toBe(true);
    expect(flagged.matchedFields).toEqual(expect.arrayContaining(["client_name", "facility_name"]));

    const clean = findClientMergeFieldsInRecruiterTemplate({
      name: "SMB Offer Letter",
      description: "Direct-hire employment offer for {{company_name}}",
      fields: [
        { variable_name: "location", app_data_source: "location", label: "Work Location" },
        { variable_name: "pay_rate", app_data_source: "pay_rate", label: "Pay Rate" },
      ],
    });
    expect(clean.hasClientMergeFields).toBe(false);
    expect(clean.matchedFields).toEqual([]);
  });

  it("detects client merge fields inside email templates and declared variables", () => {
    const flagged = findClientMergeFieldsInEmailTemplate({
      subject: "Shift confirmed at {{facility_name}}",
      body_html: "<p>Hello {{candidate_name}}</p>",
      variables: [{ key: "msp_name" }],
    });
    expect(flagged.hasClientMergeFields).toBe(true);
    expect(flagged.matchedFields).toEqual(expect.arrayContaining(["facility_name", "msp_name"]));

    const clean = findClientMergeFieldsInEmailTemplate({
      subject: "Offer from {{company_name}}",
      body_html: "<p>Welcome {{applicantName}}</p>",
      variables: [{ key: "applicantName" }],
    });
    expect(clean.hasClientMergeFields).toBe(false);
  });
});
