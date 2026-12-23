import { describe, expect, it } from "vitest"
import { normalizeParsedResume } from "@/lib/resumeParseQuality"
import {
  buildGrokResumeSnippet,
  grokSnippetIsReduced,
  parseNameAndTitle,
  preExtractResumeFields,
  repairExtractedResumeText,
  sanitizeParsedIdentityFields,
} from "@/lib/resume/normalize-resume-text"

it("extracts single-letter names after an explicit Name label", () => {
  expect(preExtractResumeFields("Name: Chandra G\nchandra@example.com\n555-123-4567")).toMatchObject({ first_name: "Chandra", last_name: "G" });
  expect(parseNameAndTitle("Name: C Gupta")).toMatchObject({ first_name: "C", last_name: "Gupta" });
});

const GOUTHAM_HEADER = `
Goutham Sr SAP Consultant kgouthamk81@gmail.com| 9752078020 | https://www.linkedin.com/in/kgoutham-k-391b78435/

Professional Summary

Served as a Senior SAP Consultant delivering SAP ECC and S/4HANA application enhancements
across MM, SD, FI/CO, ABAP, BW, and SAP Ariba in a healthcare enterprise environment.
`.trim()

describe("preExtractResumeFields", () => {
  it.each(["Page 1", "PAGE 1 OF 3", "Page 1/3", "Pg. 1", "1 of 3", "1 / 3", "1", "— Page 1 —"])("skips the PDF page marker %s before the applicant name", (marker) => {
    expect(preExtractResumeFields(`${marker}\nKRUPA PATEL\nHealthcare Business Analyst\nkrupa@example.com`)).toMatchObject({
      first_name: "KRUPA", last_name: "PATEL",
    });
    expect(parseNameAndTitle(marker)).toEqual({ first_name: "", last_name: "", job_role: "" });
  });

  it("preserves Page as an actual surname", () => {
    expect(preExtractResumeFields("Jordan Page\njordan@example.com")).toMatchObject({ first_name: "Jordan", last_name: "Page" });
  });
  it("retains explicit summary and skills without consuming later employment or education", () => {
    const result = preExtractResumeFields("Jane Doe\njane@example.com\nProfessional Summary\nRegistered nurse with ICU experience.\nSkills: ICU, First aid\n• Patient care\nWork Experience\nClinic A\nEducation\nUniversity");
    expect(result.summary).toBe("Registered nurse with ICU experience.");
    expect(result.skills).toEqual(["ICU", "First aid", "Patient care"]);
    expect(preExtractResumeFields("Jane Doe\njane@example.com\nClinic A").skills).toEqual([]);
  });

  it("captures email and phone from resume text", () => {
    const text = `
Jane Doe
Registered Nurse
123 Main Street, Austin TX 78701
jane.doe@example.com
(512) 555-0199
`.trim()

    const fields = preExtractResumeFields(text)
    expect(fields.email).toBe("jane.doe@example.com")
    expect(fields.phone).toMatch(/512.*555.*0199/)
    expect(fields.first_name).toBe("Jane")
    expect(fields.last_name).toBe("Doe")
    expect(fields.zip).toBe("78701")
  })

  it("extracts City, ST and City, StateName from header lines", () => {
    expect(
      preExtractResumeFields(`
Goutham K
Senior SAP Consultant
Raleigh, NC
kgouthamk81@gmail.com
9752078020
`.trim()).city
    ).toBe("Raleigh")
    expect(
      preExtractResumeFields(`
Goutham K
Senior SAP Consultant
Raleigh, NC
kgouthamk81@gmail.com
9752078020
`.trim()).state
    ).toBe("NC")

    const fullNameState = preExtractResumeFields(`
Goutham K
Los Angeles, California
kgouthamk81@gmail.com
`.trim())
    expect(fullNameState.city).toBe("Los Angeles")
    expect(fullNameState.state).toBe("CA")
  })

  it("extracts location when city and state are on consecutive PDF lines", () => {
    const fields = preExtractResumeFields(`
Goutham K
Sr SAP Consultant
Los Angeles
California
kgouthamk81@gmail.com
`.trim())
    expect(fields.city).toBe("Los Angeles")
    expect(fields.state).toBe("CA")
  })

  it("repairs gmail.cor OCR typos in extracted emails", () => {
    const fields = preExtractResumeFields(`
Pragathi Korrapati
Syracuse, NY
korrapatipragathi2709@gmail.cor
+1 (315) 316-2771
Senior Full Stack .Net Developer
`.trim())

    expect(fields.email).toBe("korrapatipragathi2709@gmail.com")
    expect(fields.city).toBe("Syracuse")
    expect(fields.state).toBe("NY")
  })

  it("does not treat a jammed header title and contact line as the last name", () => {
    const fields = preExtractResumeFields(GOUTHAM_HEADER, {
      fileName: "Goutham_K_SAP_Consultant.docx",
    })

    expect(fields.first_name).toBe("Goutham")
    expect(fields.last_name).toBe("K")
    expect(fields.email).toBe("kgouthamk81@gmail.com")
    expect(fields.phone).toMatch(/9752078020/)
    expect(fields.job_role).toMatch(/SAP Consultant/i)
    expect(fields.last_name).not.toMatch(/gmail|linkedin|Consultant/i)
    expect(fields.city).not.toBe("MM")
    expect(fields.state).not.toBe("SD")
  })
})

describe("repairExtractedResumeText", () => {
  it("splits name, email, phone, and LinkedIn onto separate lines", () => {
    const repaired = repairExtractedResumeText(
      "Goutham Sr SAP Consultant kgouthamk81@gmail.com| 9752078020 | https://www.linkedin.com/in/kgoutham-k-391b78435/",
    )
    expect(repaired).toContain("Goutham Sr SAP Consultant")
    expect(repaired).toContain("kgouthamk81@gmail.com")
    expect(repaired.split("\n").length).toBeGreaterThan(2)
    expect(repaired.split("\n")[0]).not.toMatch(/gmail|linkedin/i)
  })

  it("restores camelCase spaces when PDF extraction dropped them", () => {
    const mashed =
      "GouthamKSeniorSAPConsultantProfessionalSummaryHighlyskilledandresultsdrivenSAPConsultantwithovertenyearsofexperienceinimplementingconfiguringandoptimizingSAPmodulesincludingS4HANAECC".repeat(
        1,
      ) + " kgouthamk81@gmail.com"
    const repaired = repairExtractedResumeText(mashed)
    expect(repaired).toMatch(/Goutham K/)
    expect(repaired).toMatch(/Professional Summary/)
  })
})

describe("parseNameAndTitle", () => {
  it("keeps a normal two-part name", () => {
    expect(parseNameAndTitle("Jane Doe")).toEqual({
      first_name: "Jane",
      last_name: "Doe",
      job_role: "",
    })
  })

  it("moves Sr SAP Consultant out of the last name", () => {
    expect(parseNameAndTitle("Goutham Sr SAP Consultant")).toEqual({
      first_name: "Goutham",
      last_name: "",
      job_role: "Sr SAP Consultant",
    })
  })

  it("reads a labelled Name: line", () => {
    expect(parseNameAndTitle("Name: Jane Doe")).toEqual({
      first_name: "Jane",
      last_name: "Doe",
      job_role: "",
    })
  })
})

describe("sanitizeParsedIdentityFields", () => {
  it("replaces an AI page-marker name with the actual resume header", () => {
    expect(sanitizeParsedIdentityFields(
      normalizeParsedResume({ first_name: "Page", last_name: "1" }),
      "Page 1\nKRUPA PATEL\nkrupa@example.com",
    )).toMatchObject({ first_name: "KRUPA", last_name: "PATEL" });
  });
  it("strips contact details Grok stuffed into last_name and drops SAP module cities", () => {
    const cleaned = sanitizeParsedIdentityFields(
      normalizeParsedResume({
        first_name: "Goutham",
        last_name:
          "Sr SAP Consultant kgouthamk81@gmail.com| 9752078020 | https://www.linkedin.com/in/kgoutham-k-391b78435/",
        email: "kgouthamk81@gmail.com",
        phone: "9752078020",
        city: "MM",
        state: "SD",
        job_role: "Sr SAP Consultant",
      }),
      GOUTHAM_HEADER,
      { fileName: "Goutham_K_SAP_Consultant.docx" },
    )

    expect(cleaned.first_name).toBe("Goutham")
    expect(cleaned.last_name).toBe("K")
    expect(cleaned.job_role).toMatch(/SAP Consultant/i)
    expect(cleaned.city).toBe("")
    expect(cleaned.state).toBe("")
  })

  it("strips bare LinkedIn URLs and phone numbers jammed into the name", () => {
    const cleaned = sanitizeParsedIdentityFields(
      normalizeParsedResume({
        first_name: "Jane",
        last_name: "Doe linkedin.com/in/jane-doe-12345 5125550199",
        email: "jane@example.com",
        phone: "",
        job_role: "",
      }),
      "Jane Doe linkedin.com/in/jane-doe-12345 5125550199\njane@example.com",
    )

    expect(cleaned.first_name).toBe("Jane")
    expect(cleaned.last_name).toBe("Doe")
    expect(cleaned.last_name).not.toMatch(/linkedin|5125550199/i)
  })

  it("does not invent a last name from a vanity LinkedIn slug with digit noise", () => {
    const cleaned = sanitizeParsedIdentityFields(
      normalizeParsedResume({
        first_name: "Goutham",
        last_name: "",
        email: "kgouthamk81@gmail.com",
        phone: "9752078020",
        job_role: "Sr SAP Consultant",
      }),
      GOUTHAM_HEADER,
    )

    expect(cleaned.first_name).toBe("Goutham")
    expect(cleaned.last_name).toBe("")
  })
})

describe("buildGrokResumeSnippet", () => {
  it("reduces long resumes below the full text length", () => {
    const filler = "Experience line with no contact hints. ".repeat(400)
    const text = `John Smith\nCNA\njohn@example.com\n555-123-4567\n${filler}`

    const snippet = buildGrokResumeSnippet(text, 3500)
    expect(snippet.length).toBeLessThanOrEqual(3500)
    expect(grokSnippetIsReduced(text, snippet)).toBe(true)
    expect(snippet).toContain("john@example.com")
  })
})

it("parses a labelled Name: First Last line (BUG-482)", () => {
  expect(parseNameAndTitle("Name: Jordan Lee")).toMatchObject({
    first_name: "Jordan",
    last_name: "Lee",
  });
});

describe("resume filename identity guards", () => {
  it("ignores a filename banner and does not turn a document title into a surname", () => {
    expect(preExtractResumeFields("QA_TEST_Applicant_resume\nJane Doe\njane@example.com")).toMatchObject({ first_name: "Jane", last_name: "Doe" });
    expect(preExtractResumeFields("Jane\njane@example.com", { fileName: "QA_TEST_Applicant_resume.pdf" }).last_name).toBe("");
    expect(preExtractResumeFields("Jane\njane@example.com", { fileName: "Jane_Doe_resume.pdf" }).last_name).toBe("Doe");
  });
  it("repairs filename-polluted AI identity using the actual resume header", () => {
    expect(sanitizeParsedIdentityFields(normalizeParsedResume({ first_name: "QA_TEST_Applicant", last_name: "TEST Applicant resume" }), "Jane Doe\njane@example.com")).toMatchObject({ first_name: "Jane", last_name: "Doe" });
  });
});

it("BUG-580 keeps experience descriptions out of parsed job roles", () => {
 const text = "QA Candidate" + String.fromCharCode(10) + "Software Developer with six years of Python and SQL experience in Austin.";
 expect(preExtractResumeFields(text).job_role).toBe("Software Developer");
 const parsed = normalizeParsedResume({first_name: "QA", last_name: "Candidate", job_role: "Software Developer with six years of Python and SQL experience in Austin."});
 expect(sanitizeParsedIdentityFields(parsed, text).job_role).toBe("Software Developer");
});
