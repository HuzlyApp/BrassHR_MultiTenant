import { describe, expect, it } from "vitest";
import {
  validateExtractedResumeText,
  validateResumeUploadBytes,
  validateResumeUploadFile,
  resolveResumeContentType,
} from "@/lib/resume/validate-resume-upload";

describe("resume MIME inference", () => {
  it.each([
    ["Resume.DOCX", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["resume.pdf", "application/pdf"], ["resume.txt", "text/plain"], ["resume.rtf", "application/rtf"],
    ["resume.bin", "application/octet-stream"],
  ])("infers MIME for %s", (name, expected) => {
    expect(resolveResumeContentType({ name })).toBe(expected);
    expect(resolveResumeContentType({ name, type: "application/octet-stream" })).toBe(expected);
  });
  it("preserves an explicit MIME type", () => {
    expect(resolveResumeContentType({ name: "resume.docx", type: "application/pdf" })).toBe("application/pdf");
  });
});

describe("validateResumeUploadFile", () => {
  it("accepts exactly 5 MB and rejects one byte over", () => {
    const file = { name: "resume.pdf", type: "application/pdf", size: 5 * 1024 * 1024 };
    expect(validateResumeUploadFile(file)).toBeNull();
    expect(validateResumeUploadFile({ ...file, size: file.size + 1 })).toContain("5 MB");
  });
  it("rejects empty resumes before parsing", () => {
    expect(validateResumeUploadFile({ name: "empty.pdf", type: "application/pdf", size: 0 })).toMatch(/file is empty/i);
  });
  it("accepts pdf/docx resumes under 5 MB", () => {
    expect(
      validateResumeUploadFile({
        name: "jane-doe-resume.pdf",
        type: "application/pdf",
        size: 120_000,
      })
    ).toBeNull();
  });

  it("rejects non-resume formats", () => {
    expect(
      validateResumeUploadFile({
        name: "license.png",
        type: "image/png",
        size: 20_000,
      })
    ).toMatch(/PDF or DOCX/i);
  });

  it("rejects a text file renamed as PDF", () => {
    expect(validateResumeUploadBytes("resume.pdf", new TextEncoder().encode("not a pdf"))).toMatch(
      /not a valid PDF/i
    );
    expect(validateResumeUploadBytes("resume.pdf", new TextEncoder().encode("%PDF-1.7"))).toBeNull();
  });
});

describe("validateExtractedResumeText", () => {
  it("accepts a compact resume with contact details and summary/skills sections", () => {
    const text = "Jane Doe\njane@qa.test\n912-555-0183\nSummary\nRN\nSkills\nCare";
    expect(text.length).toBeLessThan(80);
    expect(validateExtractedResumeText(text)).toBeNull();
  });

  it("does not accept a short contact card or a renamed non-resume document", () => {
    expect(validateExtractedResumeText("Jane Doe\njane@qa.test\n912-555-0183\nContact me for details")).not.toBeNull();
    expect(validateExtractedResumeText("Form W-2 Wage and Tax Statement\nEmployer\n912-555-0183\njane@qa.test")).not.toBeNull();
  });
  it("accepts text that looks like a resume", () => {
    const text = `
Jane Doe
jane.doe@email.com
(555) 123-4567

Professional Summary
Experienced CNA with 5 years of experience in long-term care.

Work Experience
Caregiver — Sunrise Home Health — 2020–Present

Education
Associate Degree in Nursing

Skills
Patient care, vital signs, medication assistance
`.repeat(2);
    expect(validateExtractedResumeText(text)).toBeNull();
  });

  it("rejects empty or short text", () => {
    expect(validateExtractedResumeText("hi")).toMatch(/does not look like a resume/i);
  });

  it("rejects obvious non-resume documents", () => {
    const text = `
Form W-2 Wage and Tax Statement
Employee social security number
Employer identification number
This pay stub shows wages for the tax year.
Authorization to obtain background check consent form.
`.repeat(5);
    expect(validateExtractedResumeText(text)).toMatch(/another document|not a resume/i);
  });

  it("accepts healthcare resumes that mention TB test or drug screen", () => {
    const text = `
Hailey Sparks
hailey.sparks@email.com
(555) 987-6543

Professional Summary
Certified Nursing Assistant with experience in long-term care and rehabilitation.

Work Experience
CNA — Golden Years Care — 2021–Present
Provided patient care, vital signs, and ADL support.

Certifications
CNA license, CPR/BLS, current TB test, cleared drug screen.

Education
Nursing Assistant Program — Community College

Skills
Patient care, documentation, teamwork
`.repeat(2);
    expect(validateExtractedResumeText(text)).toBeNull();
  });
});
