import { describe, expect, it } from "vitest"
import {
  hasAdminCandidateIdentity,
  normalizeParsedResume,
  sanitizeResumeEmail,
  evaluateResumeParseQuality,
} from "@/lib/resumeParseQuality"

describe("BUG-514 extraction and profile completeness", () => {
  const compact = { first_name: "Jane", last_name: "Doe", email: "jane@qa.test", phone: "912-555-0183", summary: "RN", skills: ["Care"] }
  it("accepts extracted identity without inventing an address, while retaining strict profile checks", () => {
    const extracted = evaluateResumeParseQuality(compact, { requireCompleteProfile: false })
    expect(extracted.ok).toBe(true)
    if (extracted.ok) expect(extracted.normalized.address1).toBe("")
    expect(evaluateResumeParseQuality(compact).ok).toBe(false)
  })
  it.each(["first_name", "last_name", "email"])("still rejects missing %s during extraction", field => {
    expect(evaluateResumeParseQuality({ ...compact, [field]: "" }, { requireCompleteProfile: false }).ok).toBe(false)
  })
})

describe("sanitizeResumeEmail", () => {
  it("does not store a misplaced postal code in the candidate city field", () => {
    expect(normalizeParsedResume({city: "27601", state: "NC"})).toMatchObject({city: "", state: "NC", zip: "27601"});
    expect(normalizeParsedResume({city: "Raleigh, NC 27601"})).toMatchObject({city: "Raleigh", state: "NC", zip: "27601"});
    expect(normalizeParsedResume({city: "Raleigh", state: "NC", zip: "27602"})).toMatchObject({city: "Raleigh", state: "NC", zip: "27602"});
  });
  it("preserves valid experience and education when optional fields are absent or another entry is malformed", () => {
    const result = normalizeParsedResume({
      experience: [{ company: "Clinic", position: "RN" }, null, { company: 42 }],
      education: [{ institution: "University", degree: "BSN" }, "invalid"],
    });
    expect(result.experience).toEqual([{ company: "Clinic", position: "RN", start_date: null, end_date: null, location: null, description: null }]);
    expect(result.education).toEqual([{ institution: "University", degree: "BSN", field: null, start_date: null, end_date: null, gpa: null }]);
  });

  it("repairs well-known provider TLD typos from PDF extraction", () => {
    expect(sanitizeResumeEmail("korrapatipragathi2709@gmail.cor")).toBe(
      "korrapatipragathi2709@gmail.com"
    )
    expect(sanitizeResumeEmail("pat@yahoo.con")).toBe("pat@yahoo.com")
  })

  it("leaves unknown domains and valid emails unchanged", () => {
    expect(sanitizeResumeEmail("jordan.lee@clinic.org")).toBe("jordan.lee@clinic.org")
    expect(sanitizeResumeEmail("founder@mycor.com")).toBe("founder@mycor.com")
  })
})

describe("hasAdminCandidateIdentity", () => {
  it("is true when first name, last name, and email are present", () => {
    expect(
      hasAdminCandidateIdentity(
        normalizeParsedResume({
          first_name: "Pragathi",
          last_name: "Korrapati",
          email: "korrapatipragathi2709@gmail.cor",
        })
      )
    ).toBe(true)
  })

  it("is false when email is missing", () => {
    expect(
      hasAdminCandidateIdentity(
        normalizeParsedResume({
          first_name: "Pragathi",
          last_name: "Korrapati",
        })
      )
    ).toBe(false)
  })
})

describe("normalizeParsedResume", () => {
  it("strips NUL bytes from parsed names extracted from PDFs", () => {
    expect(
      normalizeParsedResume({
        first_name: "Almog\u0000",
        last_name: "Arazi",
        email: "almog@example.com",
      })
    ).toMatchObject({
      first_name: "Almog",
      last_name: "Arazi",
      email: "almog@example.com",
    })
  })
})
