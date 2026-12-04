import { ResumeSchema, type ResumeData } from "@/lib/schema"
import { parseCityStateLocation } from "@/lib/location/city-state"

/** Quality gate for ATS / LLM resume extraction — client + server. */

/** Pull a JSON object from model output (raw JSON or ```json ... ``` fences). */
export function extractJsonObjectFromModelText(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/m) ?? trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const inner = fenced ? fenced[1].trim() : trimmed
  const brace = inner.match(/\{[\s\S]*\}/)?.[0]
  if (!brace) return null
  try {
    const v = JSON.parse(brace) as unknown
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export const RESUME_PARSE_FAILED_USER_MESSAGE =
  "Resume parsing failed. Please upload a valid resume or fill in the required fields manually."

export const PARSE_FAILED_STATUS = "Parse Failed" as const
export const PARSE_SUCCESS_STATUS = "success" as const

export type NormalizedParsedResume = Partial<Pick<ResumeData, "summary" | "skills" | "experience" | "education">> & {
  first_name: string
  last_name: string
  email: string
  phone: string
  address1: string
  address2: string
  city: string
  state: string
  zip: string
  job_role: string
}

function s(v: unknown): string {
  if (v == null) return ""
  const text = typeof v === "string" ? v : String(v)
  return text.replace(/\u0000/g, "").trim()
}

const WELL_KNOWN_EMAIL_DOMAINS = new Set([
  "gmail",
  "googlemail",
  "yahoo",
  "outlook",
  "hotmail",
  "icloud",
  "protonmail",
  "live",
  "msn",
  "aol",
  "me",
])

const EMAIL_TLD_TYPOS: Record<string, string> = {
  cor: "com",
  con: "com",
  cpm: "com",
  comm: "com",
  vom: "com",
  coml: "com",
  comn: "com",
}

/** Repair common PDF/OCR typos such as gmail.cor → gmail.com. */
export function sanitizeResumeEmail(email: string): string {
  const trimmed = email.trim()
  const match = trimmed.match(/^([^@\s]+)@([A-Za-z0-9-]+)\.([A-Za-z]{2,})$/)
  if (!match) return trimmed
  const [, local, domain, tld] = match
  const fixedTld = EMAIL_TLD_TYPOS[tld.toLowerCase()]
  if (!fixedTld || !WELL_KNOWN_EMAIL_DOMAINS.has(domain.toLowerCase())) return trimmed
  return `${local}@${domain}.${fixedTld}`
}

/** Recruiter add-candidate only needs identity, not a full ATS address profile. */
export function hasAdminCandidateIdentity(parsed: NormalizedParsedResume): boolean {
  return Boolean(parsed.first_name.trim() && parsed.last_name.trim() && parsed.email.trim())
}

/** Normalize common parser / storage shapes to snake_case strings. */
export function normalizeParsedResume(raw: unknown): NormalizedParsedResume {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const rawCity = s(o.city ?? o.City)
  const rawState = s(o.state ?? o.State)
  const rawZip = s(o.zipCode ?? o.zip ?? o.zip_code ?? o.Zip)
  const cityIsZip = /^\d{5}(?:-\d{4})?$/.test(rawCity)
  const location = parseCityStateLocation(rawCity)
  return {
    first_name: s(o.first_name ?? o.firstName ?? o.FirstName),
    last_name: s(o.last_name ?? o.lastName ?? o.LastName),
    email: sanitizeResumeEmail(s(o.email ?? o.Email)),
    phone: s(o.phone ?? o.Phone),
    address1: s(o.address1 ?? o.address ?? o.Address),
    address2: s(o.address2 ?? o.Address2),
    city: cityIsZip ? "" : location.zipCode || location.stateCode ? location.city : rawCity,
    state: rawState || location.stateCode,
    zip: rawZip || (cityIsZip ? rawCity : location.zipCode || ""),
    job_role: s(o.job_role ?? o.jobRole ?? o.job_title ?? o.JobRole),
    ...(typeof o.summary === "string" ? { summary: s(o.summary) } : {}),
    ...(Array.isArray(o.skills) ? { skills: o.skills.filter((item): item is string => typeof item === "string").map(item => item.trim()).filter(Boolean) } : {}),
    ...(Array.isArray(o.experience) ? { experience: o.experience.flatMap(item => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      return ResumeSchema.shape.experience.safeParse([{
        ...item, start_date: item.start_date ?? null, end_date: item.end_date ?? null,
        location: item.location ?? null, description: item.description ?? null,
      }]).data ?? [];
    }) } : {}),
    ...(Array.isArray(o.education) ? { education: o.education.flatMap(item => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      return ResumeSchema.shape.education.safeParse([{
        ...item, field: item.field ?? null, start_date: item.start_date ?? null,
        end_date: item.end_date ?? null, gpa: item.gpa ?? null,
      }]).data ?? [];
    }) } : {}),
  }
}

const FIELD_LABELS: { key: keyof NormalizedParsedResume; label: string }[] = [
  { key: "first_name", label: "First Name" },
  { key: "last_name", label: "Last Name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "address1", label: "Address line 1" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "zip", label: "ZIP code" },
  { key: "job_role", label: "Job title" },
]

function hasAddressSignal(n: NormalizedParsedResume): boolean {
  return Boolean(n.address1 || n.city || n.state || n.zip)
}

function isFilled(n: NormalizedParsedResume, key: keyof NormalizedParsedResume): boolean {
  return s(n[key]) !== ""
}

/**
 * Counts 9 scalar fields for the >50% empty rule (each key independently filled or not).
 */
function emptyScalarCount(n: NormalizedParsedResume): number {
  let empty = 0
  for (const { key } of FIELD_LABELS) {
    if (!isFilled(n, key)) empty += 1
  }
  return empty
}

export type ResumeParseQualityResult =
  | { ok: true; normalized: NormalizedParsedResume }
  | {
      ok: false
      parseStatus: typeof PARSE_FAILED_STATUS
      message: string
      /** Human-readable labels for UI highlights */
      missingFieldLabels: string[]
    }

/**
 * Identity is always required. Complete-profile checks also require an address signal
 * and at least half of the tracked fields; background extraction can defer those to review.
 */
export function evaluateResumeParseQuality(
  raw: unknown,
  options?: { requireCompleteProfile?: boolean }
): ResumeParseQualityResult {
  const normalized = normalizeParsedResume(raw)
  const missingFieldLabels: string[] = []

  for (const { key, label } of FIELD_LABELS) {
    if (!isFilled(normalized, key)) missingFieldLabels.push(label)
  }

  if (!normalized.first_name || !normalized.last_name || !normalized.email) {
    return {
      ok: false,
      parseStatus: PARSE_FAILED_STATUS,
      message: RESUME_PARSE_FAILED_USER_MESSAGE,
      missingFieldLabels,
    }
  }

  // An extracted resume can omit profile fields that the applicant completes during review.
  if (options?.requireCompleteProfile === false) return { ok: true, normalized }

  if (!hasAddressSignal(normalized)) {
    return {
      ok: false,
      parseStatus: PARSE_FAILED_STATUS,
      message: RESUME_PARSE_FAILED_USER_MESSAGE,
      missingFieldLabels,
    }
  }

  const total = FIELD_LABELS.length
  const empty = emptyScalarCount(normalized)
  if (empty > total / 2) {
    return {
      ok: false,
      parseStatus: PARSE_FAILED_STATUS,
      message: RESUME_PARSE_FAILED_USER_MESSAGE,
      missingFieldLabels,
    }
  }

  return { ok: true, normalized }
}

/** Payload stored for the review step (matches existing localStorage consumers). */
export type StoredParsedResume = NormalizedParsedResume & { zipCode: string };

export function normalizedResumeToStoredJson(n: NormalizedParsedResume): StoredParsedResume {
  return {
    ...n,
    first_name: n.first_name,
    last_name: n.last_name,
    email: n.email,
    phone: n.phone,
    address1: n.address1,
    address2: n.address2,
    city: n.city,
    state: n.state,
    zipCode: n.zip,
    zip: n.zip,
    job_role: n.job_role,
  }
}
