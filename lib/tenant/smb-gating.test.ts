import { describe, expect, it } from "vitest";
import {
  findSmbJobPayloadViolation,
  isStaffingOnlyPath,
  redactStaffingJobFields,
  redactStaffingWorkerFields,
  removeStaffingOnlyLibrarySteps,
} from "./smb-gating";

describe("SMB edition gating helpers", () => {
  it("flags Staffing-only pages and APIs while keeping Work Sites (/facilities) allowed", () => {
    expect(isStaffingOnlyPath("/admin_recruiter/clients")).toBe(true);
    expect(isStaffingOnlyPath("/admin_recruiter/clients/123")).toBe(true);
    expect(isStaffingOnlyPath("/admin_recruiter/dashboard/overview/financial-analytics")).toBe(true);
    expect(isStaffingOnlyPath("/api/admin/clients")).toBe(true);
    expect(isStaffingOnlyPath("/api/admin/clients/abc/messages")).toBe(true);
    expect(isStaffingOnlyPath("/api/admin/facility-portal")).toBe(true);
    expect(isStaffingOnlyPath("/api/admin/job-applications/app-1/msp-submission")).toBe(true);
    expect(isStaffingOnlyPath("/api/admin/job-applications/app-1/match-analysis/submission-resume")).toBe(true);

    // Work Sites / Facilities remain available in SMB
    expect(isStaffingOnlyPath("/admin_recruiter/facilities")).toBe(false);
    expect(isStaffingOnlyPath("/api/admin/facilities")).toBe(false);
    expect(isStaffingOnlyPath("/admin_recruiter/jobs")).toBe(false);
    expect(isStaffingOnlyPath("/api/admin/jobs")).toBe(false);
  });

  it("rejects Staffing-only MSP/Client/EOR/billRate job fields for SMB", () => {
    expect(findSmbJobPayloadViolation({ sourceType: "Internal", placementType: "Internal" })).toBeNull();
    expect(findSmbJobPayloadViolation({ sourceType: "MSP" })).toContain("MSP");
    expect(findSmbJobPayloadViolation({ placementType: "Recruit_and_EOR" })).toContain("placement");
    expect(findSmbJobPayloadViolation({ mspClient: "Acme" })).toContain("Client");
    expect(findSmbJobPayloadViolation({ billRate: 85 })).toContain("Bill rate");
    expect(findSmbJobPayloadViolation({ sourceJobUrl: "https://msp.example.com/1" })).toContain("MSP source");
  });

  it("redacts Staffing-only job and worker fields for SMB responses", () => {
    const job = redactStaffingJobFields({
      id: "job-1",
      source_type: "MSP",
      placement_type: "Recruit_and_EOR",
      msp_name: "RightSourcing",
      msp_client: "Mercy",
      external_requisition_id: "REQ-9",
      bill_rate: 95,
      public_title: "RN",
    });
    expect(job.source_type).toBe("Internal");
    expect(job.placement_type).toBe("Internal");
    expect(job.msp_name).toBeNull();
    expect(job.msp_client).toBeNull();
    expect(job.external_requisition_id).toBeNull();
    expect(job.bill_rate).toBeNull();
    expect(job.public_title).toBe("RN");

    const worker = redactStaffingWorkerFields({
      id: "w-1",
      bill_rate: 75,
      client: "Mercy",
      assignment_start_date: "2026-01-01",
      pay_rate: 45,
    });
    expect(worker.bill_rate).toBeNull();
    expect(worker.client).toBeNull();
    expect(worker.assignment_start_date).toBeNull();
    expect(worker.pay_rate).toBe(45);
  });
});

describe("removeStaffingOnlyLibrarySteps (SMB onboarding builder library)", () => {
  const library = [
    { id: "screening", name: "Screening", steps: [{ id: "phone-screen" }, { id: "client-review" }] },
    { id: "submission", name: "Submission", steps: [{ id: "submit-to-msp" }, { id: "submit-to-client" }] },
    { id: "custom", name: "Custom", steps: [{ id: "release-to-client" }, { id: "my-custom-step" }] },
    { id: "moved", name: "Moved", steps: [{ id: "manager-facility-approval" }] },
    { id: "empty", name: "Empty", steps: [] },
    { id: "post-hire", name: "Post-hire", steps: [{ id: "facility-access-setup" }] },
  ];

  it("drops the Submission stage and Submission steps filed under other stages", () => {
    const result = removeStaffingOnlyLibrarySteps(library);
    expect(result.map((c) => c.id)).toEqual(["screening", "custom", "empty", "post-hire"]);
    expect(result.find((c) => c.id === "custom")?.steps).toEqual([{ id: "my-custom-step" }]);
  });

  it("keeps every other step untouched and does not mutate the input", () => {
    const before = structuredClone(library);
    const result = removeStaffingOnlyLibrarySteps(library);
    expect(result.find((c) => c.id === "screening")).toBe(library[0]);
    expect(result.find((c) => c.id === "post-hire")?.steps).toEqual([{ id: "facility-access-setup" }]);
    expect(library).toEqual(before);
  });
});
