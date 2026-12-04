import { describe, expect, it } from "vitest";
import { workflowStepOwnershipCopy } from "@/lib/onboarding/workflow-step-ownership-copy";

describe("workflowStepOwnershipCopy", () => {
  it.each(["form", "resume", "upload"])("BUG-444 identifies on-behalf completion for %s without claiming candidate submission", kind => {
    const copy = workflowStepOwnershipCopy({ kind, staffCanAct:false, staffCanUpload:kind==="upload", candidateReview:"verified", completedOnBehalf:true });
    expect(copy.note).toBe("Completed by a recruiter on the candidate's behalf.");
    expect(copy.note).not.toMatch(/Submitted by the candidate/);
  });
  it("says candidate or recruiter can upload for resume steps", () => {
    const copy = workflowStepOwnershipCopy({ kind: "resume", staffCanAct: false });
    expect(copy.stepFor).toBe("Candidate or recruiter can upload resume");
    expect(copy.badge).toBe("Candidate or recruiter step");
  });

  it("keeps candidate wording for other candidate steps", () => {
    const copy = workflowStepOwnershipCopy({ kind: "upload", staffCanAct: false });
    expect(copy.stepFor).toBe("Candidate step");
    expect(copy.note).toBe("Read-only submission from the candidate.");
  });

  it("tells staff they can upload on candidate steps with upload fields", () => {
    const copy = workflowStepOwnershipCopy({ kind: "upload", staffCanAct: false, staffCanUpload: true });
    expect(copy.badge).toBe("Candidate step");
    expect(copy.note).toMatch(/upload them for the candidate/);
  });

  it("asks the recruiter to verify a submitted candidate step, then confirms it", () => {
    expect(
      workflowStepOwnershipCopy({ kind: "job_application", staffCanAct: false, candidateReview: "awaiting" }).note
    ).toMatch(/click Mark as complete/);
    expect(
      workflowStepOwnershipCopy({ kind: "form", staffCanAct: false, candidateReview: "verified" }).note
    ).toBe("Submitted by the candidate and verified by a recruiter.");
  });

  it("uses recruiter wording when staff can act", () => {
    const copy = workflowStepOwnershipCopy({ kind: "resume", staffCanAct: true });
    expect(copy.stepFor).toBe("Recruiter step");
  });
});
