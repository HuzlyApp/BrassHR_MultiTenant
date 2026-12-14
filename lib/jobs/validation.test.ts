import { describe, expect, it } from "vitest";
import {
  formatJobMutationFailure,
  jobMutationSchema,
  normalizeApplicantEmail,
  validateJobCompensationFields,
  validatePublishableJob,
  workflowNoMatchMessage,
} from "@/lib/jobs/validation";
import type { JobRequisitionInput } from "@/lib/jobs/types";
import { JobValidationError, jobValidationHttpStatus } from "@/lib/jobs/types";

const validJob: JobRequisitionInput = {
  sourceType: "Internal",
  professionId: "11111111-1111-4111-8111-111111111111",
  employmentType: "W2",
  publicTitle: "Registered Nurse",
  publicDescription: "Provide excellent patient care.",
  location: "Austin, TX",
};

describe("job requisition validation", () => {
  it("requires a department and location only for SMB publish", () => {
    expect(validatePublishableJob(validJob, "workflow-1").departmentId).toBeUndefined();
    expect(validatePublishableJob(validJob, "workflow-1").facilityId).toBeUndefined();
    const smbErrors = validatePublishableJob(validJob, "workflow-1", { requireDepartmentAndLocation: true });
    expect(smbErrors.departmentId).toBe("Department is required.");
    expect(smbErrors.facilityId).toBe("Location is required.");
    const ready = validatePublishableJob(
      {
        ...validJob,
        departmentId: "22222222-2222-4222-8222-222222222222",
        facilityId: "33333333-3333-4333-8333-333333333333",
      },
      "workflow-1",
      { requireDepartmentAndLocation: true }
    );
    expect(ready.departmentId).toBeUndefined();
    expect(ready.facilityId).toBeUndefined();
  });
  it.each([0, 1.5, 1000, 99999999])("rejects invalid position count %s on draft and publish requests", numberOfPositions => {
    for (const action of ["save_draft", "publish"]) {
      expect(jobMutationSchema.safeParse({ action, job: { ...validJob, numberOfPositions } }).success).toBe(false);
    }
  });
  it.each([1, 999])("accepts position count %s", numberOfPositions => {
    expect(jobMutationSchema.safeParse({ action: "save_draft", job: { ...validJob, numberOfPositions } }).success).toBe(true);
  });
  it("rejects inverted pay ranges in the compensation step and draft API", () => {
    expect(validateJobCompensationFields({ ...validJob, payRateMin: 50, payRateMax: 40 }).payRateMax).toMatch(/greater than or equal/i);
    expect(jobMutationSchema.safeParse({ action: "save_draft", job: { ...validJob, payRateMin: 50, payRateMax: 40 } }).success).toBe(false);
    expect(validateJobCompensationFields({ ...validJob, payRateMin: 40, payRateMax: 40 })).toEqual({});
  });
  it("allows incomplete drafts through input parsing", () => {
    const result = jobMutationSchema.safeParse({
      action: "save_draft",
      job: {
        sourceType: "Internal",
        professionId: validJob.professionId,
        employmentType: "W2",
      },
    });
    expect(result.success).toBe(true);
  });

  it("rejects negative pay and hours on draft parse", () => {
    const result = jobMutationSchema.safeParse({
      action: "save_draft",
      job: {
        sourceType: "Internal",
        professionId: validJob.professionId,
        employmentType: "W2",
        payRateMin: -5,
        hoursPerWeek: -10,
      },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const failure = formatJobMutationFailure(result.error);
    expect(failure.fieldErrors.payRateMin).toMatch(/negative/i);
    expect(failure.fieldErrors.hoursPerWeek).toMatch(/negative/i);
  });

  it("flags negative compensation fields for the job form", () => {
    expect(
      validateJobCompensationFields({
        ...validJob,
        payRateMin: -5,
        hoursPerWeek: -10,
      })
    ).toEqual({
      payRateMin: "Pay rate cannot be negative.",
      hoursPerWeek: "Hours per week cannot be negative.",
    });
  });

  it("requires pay type and rates when advancing or publishing compensation", () => {
    expect(
      validateJobCompensationFields(
        { ...validJob, payRateMin: null, payRateMax: null, payRatePeriod: null, compensationType: null },
        { requireComplete: true }
      )
    ).toMatchObject({
      compensationType: expect.any(String),
      payRateMin: expect.any(String),
    });

    expect(
      validateJobCompensationFields(
        {
          ...validJob,
          showPayBy: "Range",
          payRatePeriod: "Hourly",
          payRateMin: 20,
          payRateMax: null,
        },
        { requireComplete: true }
      ).payRateMax
    ).toMatch(/required/i);
  });

  it("rejects commission percentage above 100 on the compensation step", () => {
    expect(
      validateJobCompensationFields({
        ...validJob,
        commissionPercent: 150,
      }).commissionPercent
    ).toMatch(/between 0 and 100/i);
  });

  it("treats omitted optional fields as empty instead of required", () => {
    const result = jobMutationSchema.safeParse({
      action: "save_draft",
      job: {
        sourceType: "Internal",
        professionId: validJob.professionId,
        employmentType: "W2",
        publicTitle: "test",
      },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.job.externalRequisitionId).toBeNull();
    expect(result.data.job.payRateMin).toBeNull();
    expect(result.data.job.billRate).toBeNull();
    expect(result.data.job.industryKey).toBeNull();
    expect(result.data.job.sourceJobUrl).toBeNull();
    expect(result.data.job.internalNotes).toBeNull();
  });

  it("rejects unsupported industry keys with a clear message", () => {
    const errors = validatePublishableJob(
      { ...validJob, industryKey: "cybersecurity", shiftType: "Full-time" },
      "11111111-1111-4111-8111-111111111111"
    );
    expect(errors.industryKey).toBe("Select a valid job industry.");
  });

  it("maps invalid industry keys to HTTP 400", () => {
    const error = new JobValidationError("Select a valid job industry.", {
      industryKey: "Select a valid job industry.",
    });
    expect(jobValidationHttpStatus(error)).toBe(400);
  });

  it("accepts a typed profession when no catalog id is selected", () => {
    const errors = validatePublishableJob(
      {
        ...validJob,
        professionId: null,
        profession: "Software Engineer",
        shiftType: "Full-time",
      },
      "11111111-1111-4111-8111-111111111111"
    );
    expect(errors.professionId).toBeUndefined();
  });

  it("requires public fields and a workflow before publishing Internal jobs", () => {
    const errors = validatePublishableJob(
      { ...validJob, publicTitle: "", publicDescription: "", location: "" },
      null
    );
    expect(errors).toMatchObject({
      publicTitle: expect.any(String),
      publicDescription: expect.any(String),
      location: expect.any(String),
      workflowId: expect.any(String),
    });
  });

  it("requires workflow and profession for MSP Recruit & Release publish", () => {
    const errors = validatePublishableJob(
      {
        ...validJob,
        sourceType: "MSP",
        placementType: "Recruit_and_Release",
        professionId: null,
        mspClient: "CVS Health",
        mspName: "Probationary",
        externalRequisitionId: "53534534",
        facility: "Texas City, Texas, United States",
        location: "",
        shiftType: "Full-time",
        employmentType: "Contract",
        commissionPercent: 10,
        commissionFixedAmount: 500,
      },
      null
    );
    expect(errors.workflowId).toBeDefined();
    expect(errors.professionId).toBe("Profession is required.");
    expect(errors.commissionPercent).toBeUndefined();
    expect(errors.location).toBeUndefined();
  });

  it("requires workflow and profession for MSP Recruit & EOR publish", () => {
    const errors = validatePublishableJob(
      {
        ...validJob,
        sourceType: "MSP",
        placementType: "Recruit_and_EOR",
        professionId: null,
        mspClient: "CVS Health",
        mspName: "Probationary",
        externalRequisitionId: "53534534",
        facility: "Texas City, Texas, United States",
        shiftType: "Full-time",
        employmentType: "W2",
      },
      null
    );
    expect(errors.workflowId).toBeDefined();
    expect(errors.professionId).toBe("Profession is required.");
  });

  it("allows omitted commission fees for MSP Recruit & Release publish", () => {
    const errors = validatePublishableJob(
      {
        ...validJob,
        sourceType: "MSP",
        placementType: "Recruit_and_Release",
        mspClient: "CVS Health",
        mspName: "Probationary",
        externalRequisitionId: "53534534",
        facility: "Texas City, Texas, United States",
        location: "Texas City, Texas, United States",
        shiftType: "Full-time",
        employmentType: "Contract",
        commissionPercent: null,
        commissionFixedAmount: null,
      },
      null
    );
    expect(errors.commissionPercent).toBeUndefined();
    expect(errors.commissionFixedAmount).toBeUndefined();
  });

  it("requires a worksite city and state to publish onsite jobs", () => {
    const errors = validatePublishableJob(
      { ...validJob, location: "Dallas", shiftType: "Full-time" },
      validJob.professionId
    );
    expect(errors.location).toBe("Every job needs a worksite city and state.");
  });

  it("allows remote publish with an explicit state list and no city", () => {
    const errors = validatePublishableJob(
      {
        ...validJob,
        location: "",
        jobLocationType: "Remote",
        remoteAllowedStates: ["TX", "NC"],
        shiftType: "Full-time",
      },
      validJob.professionId
    );
    expect(errors.location).toBeUndefined();
    expect(errors.remoteAllowedStates).toBeUndefined();
  });

  it("allows remote publish with All States (empty list)", () => {
    const errors = validatePublishableJob(
      { ...validJob, location: "", jobLocationType: "Remote", remoteAllowedStates: [], shiftType: "Full-time" },
      validJob.professionId
    );
    expect(errors.remoteAllowedStates).toBeUndefined();
    expect(errors.location).toBeUndefined();
  });

  it("does not require MSP name, contract group, or source job ID", () => {
    const errors = validatePublishableJob(
      {
        ...validJob,
        sourceType: "MSP",
        placementType: "Recruit_and_Release",
        mspClient: "",
        mspName: "",
        externalRequisitionId: "",
        shiftType: "Full-time",
        employmentType: "Contract",
        commissionPercent: 10,
      },
      null
    );
    expect(errors.mspClient).toBeUndefined();
    expect(errors.mspName).toBeUndefined();
    expect(errors.externalRequisitionId).toBeUndefined();
  });

  it("rejects uncontrolled enum variations", () => {
    const result = jobMutationSchema.safeParse({
      action: "publish",
      job: { ...validJob, employmentType: "w-2" },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(formatJobMutationFailure(result.error)).toEqual({
      error: expect.stringContaining("Payroll employment type"),
      fieldErrors: { employmentType: expect.any(String) },
    });
  });

  it("names the nested field when a profession id is not a uuid", () => {
    const result = jobMutationSchema.safeParse({
      action: "publish",
      job: { ...validJob, professionId: "Administrative" },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    const failure = formatJobMutationFailure(result.error);
    expect(failure.fieldErrors.professionId).toBeDefined();
    expect(failure.error).toContain("Profession");
  });

  it("normalizes applicant email without crossing tenant boundaries", () => {
    expect(normalizeApplicantEmail("  Applicant@Example.COM ")).toBe("applicant@example.com");
  });

  it("documents the matching key in no-match errors", () => {
    const message = workflowNoMatchMessage("Registered Nurse", {
      employmentType: "W2",
    });
    expect(message).toContain("Profession: Registered Nurse");
    expect(message).toContain("Employment Type: W2");
    expect(message).toContain("Ask an administrator to create a workflow mapping");
  });
});

it.each(["x".repeat(201), "<script>alert(1)</script>"])("rejects invalid job titles in draft saves", (publicTitle) => {
  expect(jobMutationSchema.safeParse({ action: "save_draft", job: { ...validJob, publicTitle } }).success).toBe(false);
});
