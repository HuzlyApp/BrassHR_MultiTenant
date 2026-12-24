import { beforeEach, describe, expect, it, vi } from "vitest";

const grokParseResumeCachedMock = vi.hoisted(() => vi.fn());
const extractResumeTextFromUploadMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/resume/grok-parse-resume-cached", () => ({
  grokParseResumeCached: (...args: unknown[]) => grokParseResumeCachedMock(...args),
}));

vi.mock("@/lib/jobs/match-analysis/extract-resume-text", () => ({
  extractResumeTextFromUpload: (...args: unknown[]) => extractResumeTextFromUploadMock(...args),
}));

import {
  prepareResumeCandidate,
  resolveAdminCandidateIdentity,
} from "@/lib/jobs/admin-add-candidate-from-resume";
import { JobValidationError } from "@/lib/jobs/types";
import type { NormalizedParsedResume } from "@/lib/resumeParseQuality";

const PARTIAL_PARSE: NormalizedParsedResume = {
  first_name: "Jordan",
  last_name: "Lee",
  email: "jordan.lee@clinic.org",
  phone: "(404) 555-0100",
  address1: "",
  address2: "",
  city: "",
  state: "",
  zip: "",
  job_role: "RN",
};

const READABLE_RESUME = `
Jordan Lee
Registered Nurse
jordan.lee@clinic.org
(404) 555-0100

Professional summary
Registered nurse with hospital experience.

Experience
Memorial Hospital — Registered Nurse
Provided patient care, certifications, and nursing support.

Education
Bachelor of Science in Nursing
`.trim();

describe("resolveAdminCandidateIdentity", () => {
  it("prefers recruiter-entered fields over parsed values", () => {
    const identity = resolveAdminCandidateIdentity(PARTIAL_PARSE, {
      firstName: "Pat",
      lastName: "Kim",
      email: "pat.kim@clinic.org",
      phone: "4045550199",
    });

    expect(identity).toEqual({
      firstName: "Pat",
      lastName: "Kim",
      fullName: "Pat Kim",
      email: "pat.kim@clinic.org",
      phone: "4045550199",
    });
  });

  it("falls back to parsed identity when recruiter fields are empty", () => {
    const identity = resolveAdminCandidateIdentity(PARTIAL_PARSE, {});
    expect(identity.fullName).toBe("Jordan Lee");
    expect(identity.email).toBe("jordan.lee@clinic.org");
  });
});

describe("prepareResumeCandidate", () => {
  it.each([undefined, "application/octet-stream"])("infers DOCX storage MIME for %s", async (type) => {
    grokParseResumeCachedMock.mockResolvedValue(PARTIAL_PARSE);
    extractResumeTextFromUploadMock.mockResolvedValue(READABLE_RESUME);
    const result = await prepareResumeCandidate({ resumeFile: new File(["PK\x03\x04docx"], "Resume.DOCX", { type }) });
    expect(result.resumeContentType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(result.resumeFileType).toBe("docx");
  });
  it.each(["empty", "unavailable", "local"])("extracts the uploaded applicant name after Page 1 when AI is %s", async (mode) => {
    if (mode === "unavailable") grokParseResumeCachedMock.mockRejectedValue(new Error("xAI unavailable"));
    else grokParseResumeCachedMock.mockResolvedValue({});
    extractResumeTextFromUploadMock.mockResolvedValue(`Page 1\n${READABLE_RESUME}`);
    const result = await prepareResumeCandidate({
      resumeFile: new File(["%PDF-1.7 resume"], "resume.pdf", { type: "application/pdf" }),
      preferLocalIdentity: mode === "local",
    });
    expect(result.parsed).toMatchObject({ first_name: "Jordan", last_name: "Lee", email: "jordan.lee@clinic.org" });
    expect(result.qualityOk).toBe(mode !== "unavailable");
  });
  beforeEach(() => {
    grokParseResumeCachedMock.mockReset();
    extractResumeTextFromUploadMock.mockReset();
  });

  it("reuses an authenticated recruiter's reviewed preview without another AI request", async () => {
    grokParseResumeCachedMock.mockImplementation(() => new Promise(() => {}));
    const result = await prepareResumeCandidate({resumeText:READABLE_RESUME, reviewedResume:{...PARTIAL_PARSE,skills:["ICU"],experience:[{company:"Clinic",position:"RN",start_date:null,end_date:null,location:null,description:"Care"}]}});
    expect(grokParseResumeCachedMock).not.toHaveBeenCalled();
    expect(result.parsedJson).toMatchObject({email:PARTIAL_PARSE.email,skills:["ICU"],experience:[expect.objectContaining({company:"Clinic"})]});
    expect(result.resumeBytes.byteLength).toBeGreaterThan(0);
  });

  it("still validates the real file when the recruiter provides a reviewed preview", async () => {
    const file = new File(["not a resume"], "program.exe", {type:"application/octet-stream"});
    await expect(prepareResumeCandidate({resumeFile:file,reviewedResume:PARTIAL_PARSE})).rejects.toBeInstanceOf(JobValidationError);
    expect(grokParseResumeCachedMock).not.toHaveBeenCalled();
  });

  it("treats name and email as a successful recruiter parse even without an address", async () => {
    grokParseResumeCachedMock.mockResolvedValue(PARTIAL_PARSE);

    const result = await prepareResumeCandidate({
      resumeText: READABLE_RESUME,
      resumeTitle: "Jordan Lee resume",
    });

    expect(result.qualityOk).toBe(true);
    expect(result.qualityMessage).toBeNull();
    expect(result.parsed.first_name).toBe("Jordan");
    expect(result.parsed.email).toBe("jordan.lee@clinic.org");
    expect(result.parsedJson.email).toBe("jordan.lee@clinic.org");
    expect(result.resumeContentType).toBe("application/pdf");
    expect(result.resumeFileName.toLowerCase()).toMatch(/\.pdf$/);
    expect(result.resumeFileType).toBe("pdf");
  });

  it("backfills empty AI identity from the resume and never treats a pasted title as a filename hint", async () => {
    grokParseResumeCachedMock.mockResolvedValue({});
    const result = await prepareResumeCandidate({ resumeText: READABLE_RESUME, resumeTitle: "QA_TEST_Applicant_resume" });
    expect(result.parsed).toMatchObject({ first_name: "Jordan", last_name: "Lee", email: "jordan.lee@clinic.org" });
    expect(result.qualityOk).toBe(true);
    expect(grokParseResumeCachedMock).toHaveBeenCalledWith(expect.any(String), { fileName: null, timeoutMs: 8000 });
  });

  it("skips Grok when preferLocalIdentity already has name and email (BUG-509)", async () => {
    const result = await prepareResumeCandidate({
      resumeText: READABLE_RESUME,
      preferLocalIdentity: true,
    });
    expect(result.parsed).toMatchObject({
      first_name: "Jordan",
      last_name: "Lee",
      email: "jordan.lee@clinic.org",
    });
    expect(result.qualityOk).toBe(true);
    expect(grokParseResumeCachedMock).not.toHaveBeenCalled();
  });

  it("keeps structured ATS sections through normalization and storage", async () => {
    grokParseResumeCachedMock.mockResolvedValue({ ...PARTIAL_PARSE, summary: "Experienced registered nurse.", skills: ["ICU"], experience: [{ company: "Clinic", position: "RN", start_date: "2021", end_date: null, location: null, description: "Patient care" }], education: [{ institution: "University", degree: "BSN", field: null, start_date: null, end_date: "2020", gpa: null }] });
    const result = await prepareResumeCandidate({ resumeText: READABLE_RESUME });
    expect(result.parsedJson).toMatchObject({ summary: "Experienced registered nurse.", skills: ["ICU"], experience: [expect.objectContaining({ company: "Clinic" })], education: [expect.objectContaining({ degree: "BSN" })] });
  });
  it("repairs common PDF email typos such as gmail.cor", async () => {
    grokParseResumeCachedMock.mockResolvedValue({
      ...PARTIAL_PARSE,
      email: "korrapatipragathi2709@gmail.cor",
    });

    const result = await prepareResumeCandidate({
      resumeText: READABLE_RESUME,
    });

    expect(result.qualityOk).toBe(true);
    expect(result.parsed.email).toBe("korrapatipragathi2709@gmail.com");
  });

  it("falls back to regex extraction when Grok throws", async () => {
    grokParseResumeCachedMock.mockRejectedValue(new Error("xAI unavailable"));

    const result = await prepareResumeCandidate({
      resumeText: READABLE_RESUME,
    });

    expect(result.qualityOk).toBe(false);
    expect(result.qualityMessage).toMatch(/Review the extracted fields/);
    expect(result.parsed.email).toBe("jordan.lee@clinic.org");
    expect(result.parsed.phone).toContain("404");
  });

  it("does not use a jammed resume header as the candidate last name when Grok is unavailable", async () => {
    grokParseResumeCachedMock.mockRejectedValue(new Error("xAI unavailable"));

    const result = await prepareResumeCandidate({
      resumeText: `
Goutham Sr SAP Consultant kgouthamk81@gmail.com| 9752078020 | https://www.linkedin.com/in/kgoutham-k-391b78435/

Professional Summary
Served as a Senior SAP Consultant delivering SAP ECC and S/4HANA enhancements.

Experience
Senior SAP Consultant — Healthcare enterprise — 2020–Present
`.trim(),
      resumeTitle: "Goutham_K_SAP_Consultant",
    });

    expect(result.parsed.first_name).toBe("Goutham");
    expect(result.parsed.last_name).toBe("");
    expect(result.parsed.email).toBe("kgouthamk81@gmail.com");
    expect(result.parsed.last_name).not.toMatch(/gmail|linkedin|Consultant/i);
    expect(result.qualityOk).toBe(false);
  });

  it("does not throw when extracted file text is unreadable — recruiter can fill details", async () => {
    extractResumeTextFromUploadMock.mockResolvedValue("abc");
    const file = new File(["%PDF-1.7 unreadable"], "Resume.pdf", {
      type: "application/pdf",
    });

    const result = await prepareResumeCandidate({ resumeFile: file });

    expect(result.qualityOk).toBe(false);
    expect(result.qualityMessage).toMatch(/does not look like a resume/i);
    expect(result.resumeBytes.byteLength).toBeGreaterThan(0);
  });

  it("still requires a resume file or pasted text", async () => {
    await expect(prepareResumeCandidate({})).rejects.toBeInstanceOf(JobValidationError);
  });

  it("strips NUL bytes from pasted resume text before parse", async () => {
    grokParseResumeCachedMock.mockResolvedValue({
      ...PARTIAL_PARSE,
      first_name: "Almog",
      last_name: "Arazi",
    });

    const result = await prepareResumeCandidate({
      resumeText: "Almog\u0000 Arazi\njordan.lee@clinic.org",
    });

    expect(result.extractedText).toBe("Almog Arazi\njordan.lee@clinic.org");
    expect(result.extractedText).not.toContain("\u0000");
  });
});
