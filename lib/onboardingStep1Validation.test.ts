import { describe, expect, it } from "vitest"
import {
  isDeliverableApplicantEmail,
  isPlaceholderApplicantEmail,
  STEP1_ADDRESS_NOT_VERIFIED_MESSAGE,
  step1ZipInlineMessage,
  validateStep1Form,
} from "@/lib/onboardingStep1Validation"
import { assertValidApplicantEmailForSigning, FirmaOnboardingSigningError } from "@/lib/onboarding/firma-onboarding-signing"

const completeForm = {
  firstName: "Jane",
  lastName: "Doe",
  address1: "123 Main St",
  address2: "Apt 1",
  city: "Los Angeles",
  state: "California",
  zipCode: "90012",
  phone: "5551234567",
  email: "jane@example.com",
  jobRole: "RN",
}

describe("validateStep1Form address verification", () => {
  it("allows save when addressVerified is true", () => {
    expect(validateStep1Form(completeForm, { addressVerified: true })).toBeNull()
  })

  it("optionally hard-blocks when addressVerified is false", () => {
    const issue = validateStep1Form(completeForm, { addressVerified: false })
    expect(issue?.code).toBe("ADDRESS")
    expect(issue?.message).toBe(STEP1_ADDRESS_NOT_VERIFIED_MESSAGE)
  })

  it("allows manual addresses when addressVerified is omitted (profile review)", () => {
    expect(validateStep1Form(completeForm)).toBeNull()
  })

  it("allows empty address2 (optional field)", () => {
    expect(
      validateStep1Form(
        { ...completeForm, address2: "", sameAsAddress1: false },
        { addressVerified: true }
      )
    ).toBeNull()
  })

  it("allows empty address2 when sameAsAddress1 is checked", () => {
    expect(
      validateStep1Form(
        { ...completeForm, address2: "", sameAsAddress1: true },
        { addressVerified: true }
      )
    ).toBeNull()
  })
})

describe("validateStep1Form name length", () => {
  it("accepts names of exactly 50 characters", () => {
    const name = "a".repeat(50)
    expect(validateStep1Form({ ...completeForm, firstName: name, lastName: name })).toBeNull()
  })

  it("rejects a first name longer than 50 characters", () => {
    const issue = validateStep1Form({ ...completeForm, firstName: "a".repeat(51) })
    expect(issue?.code).toBe("NAME")
    expect(issue?.message).toBe("First name must be 50 characters or fewer.")
  })

  it("rejects a last name longer than 50 characters", () => {
    const issue = validateStep1Form({ ...completeForm, lastName: "a".repeat(51) })
    expect(issue?.code).toBe("NAME")
    expect(issue?.message).toBe("Last name must be 50 characters or fewer.")
  })
})

describe("validateStep1Form ZIP and state", () => {
  it("accepts a California ZIP when state is California", () => {
    expect(validateStep1Form(completeForm, { addressVerified: true })).toBeNull()
  })

  it("rejects a New York ZIP when state is California", () => {
    const issue = validateStep1Form(
      { ...completeForm, zipCode: "10001" },
      { addressVerified: true }
    )
    expect(issue?.code).toBe("ZIP")
    expect(issue?.message).toMatch(/California/i)
  })

  it("requires state before validating ZIP prefix", () => {
    expect(step1ZipInlineMessage("90012", "")).toMatch(/state/i)
  })
})

describe("applicant email deliverability", () => {
  it("treats placeholder.local addresses as non-deliverable", () => {
    expect(isPlaceholderApplicantEmail("applicant+e876124e@placeholder.local")).toBe(true)
    expect(isDeliverableApplicantEmail("applicant+e876124e@placeholder.local")).toBe(false)
  })

  it("accepts real applicant emails for signing", () => {
    expect(isDeliverableApplicantEmail("jane@example.com")).toBe(true)
  })

  it("blocks placeholder emails before Firma signing", () => {
    expect(() =>
      assertValidApplicantEmailForSigning("applicant+e876124e@placeholder.local")
    ).toThrow(FirmaOnboardingSigningError)
  })
})

describe("public apply names", () => {
  it.each(["<b>Jane</b>", "<script>alert(1)</script>"])("rejects markup in %s", name => {
    expect(validateStep1Form({ ...completeForm, firstName: name })?.code).toBe("NAME")
    expect(validateStep1Form({ ...completeForm, lastName: name })?.code).toBe("NAME")
  })
  it("accepts accented and hyphenated names", () => {
    expect(validateStep1Form({ ...completeForm, firstName: "María-José", lastName: "O'Neil" })).toBeNull()
  })
})
