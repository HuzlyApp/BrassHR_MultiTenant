import { normalizeWorkerPayRateAmount } from "@/lib/admin/worker-pay-rate"
import { validateCandidateFieldInput } from "@/lib/admin/worker-profile-field-client"
import "server-only"

import { LICENSE_TYPES, type LicenseType } from "@/lib/applicant-portal/documents"
import { titleCaseCity } from "@/lib/location/city-state"
import { validatePersonName } from "@/lib/person-name"

export type WorkerProfileFieldKey =
  | "first_name"
  | "last_name"
  | "email"
  | "phone"
  | "address1"
  | "city"
  | "zip"
  | "state"
  | "date_of_birth"
  | "years_experience"
  | "hourly_rate"
  | "ssn_last_four"
  | "job_role"
  | "allied_health_role"
  | "specialty"
  | "about_me"

export type ReferenceFieldValue = {
  first: string
  last: string
  email: string
  phone: string
}

const WORKER_COLUMN_MAP: Record<WorkerProfileFieldKey, string> = {
  first_name: "first_name",
  last_name: "last_name",
  email: "email",
  phone: "phone",
  address1: "address1",
  city: "city",
  zip: "zip",
  state: "state",
  date_of_birth: "date_of_birth",
  years_experience: "experience_years",
  hourly_rate: "hourly_rate",
  ssn_last_four: "ssn_last_four",
  job_role: "job_role",
  allied_health_role: "allied_health_role",
  specialty: "specialty",
  about_me: "about_me",
}

export function isWorkerProfileFieldKey(value: string): value is WorkerProfileFieldKey {
  return value in WORKER_COLUMN_MAP
}

function parseDobToIso(value: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  const parts = iso ? [iso[2], iso[3], iso[1]] : slash ? [slash[1], slash[2], slash[3]] : null
  if (!parts) return null
  const [month, day, year] = parts
  const formatted = `${month.padStart(2, "0")}/${day.padStart(2, "0")}/${year}`
  if (!validateCandidateFieldInput("date_of_birth", formatted).ok) return null
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
}

export function normalizeWorkerFieldValue(
  field: WorkerProfileFieldKey,
  rawValue: unknown
): { ok: true; dbValue: string | number | null } | { ok: false; error: string } {
  const value = rawValue == null ? "" : String(rawValue).trim()

  switch (field) {
    case "first_name":
    case "last_name": {
      if (!value) return { ok: false, error: "This field cannot be empty." }
      const name = validatePersonName(value, {
        label: field === "first_name" ? "First name" : "Last name",
      })
      return name.ok ? { ok: true, dbValue: name.value } : { ok: false, error: name.error }
    }

    case "address1":
      if (!value) return { ok: false, error: "This field cannot be empty." }
      return { ok: true, dbValue: value }

    case "city":
      if (!value) return { ok: false, error: "City is required." }
      if (/\d/.test(value)) return { ok: false, error: "City cannot include numbers." }
      if (!/^[a-zA-Z\s'.-]+$/.test(value)) {
        return { ok: false, error: "Use letters only." }
      }
      return { ok: true, dbValue: titleCaseCity(value) }

    case "state": {
      if (!value) return { ok: false, error: "State is required." }
      const trimmed = value.trim()
      if (trimmed.length === 2) {
        return { ok: true, dbValue: trimmed.toUpperCase() }
      }
      return { ok: true, dbValue: trimmed }
    }

    case "email": {
      if (!value) return { ok: false, error: "Email is required." }
      const email = value.toLowerCase()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { ok: false, error: "Enter a valid email address." }
      }
      return { ok: true, dbValue: email }
    }

    case "phone": {
      if (!value) return { ok: false, error: "Phone is required." }
      const digits = value.replace(/\D/g, "")
      if (digits.length < 10) return { ok: false, error: "Enter at least 10 digits." }
      return { ok: true, dbValue: digits.slice(-10) }
    }

    case "zip": {
      const parsed = validateCandidateFieldInput("zip", value)
      return parsed.ok ? { ok: true, dbValue: parsed.value } : parsed
    }

    case "date_of_birth": {
      if (!value) return { ok: true, dbValue: null }
      const iso = parseDobToIso(value)
      if (!iso) return { ok: false, error: "Enter a valid date of birth on or before today (MM/DD/YYYY)." }
      return { ok: true, dbValue: iso }
    }

    case "years_experience": {
      if (!value) return { ok: true, dbValue: null }
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0 || n > 80) {
        return { ok: false, error: "Enter years between 0 and 80." }
      }
      return { ok: true, dbValue: Math.round(n) }
    }

    case "hourly_rate": {
      if (!value) return { ok: true, dbValue: null }
      const parsed = normalizeWorkerPayRateAmount(value)
      return parsed.ok ? { ok: true, dbValue: parsed.value } : parsed
    }

    case "ssn_last_four": {
      if (!value) return { ok: true, dbValue: null }
      const digits = value.replace(/\D/g, "")
      if (digits.length !== 4) {
        return { ok: false, error: "Enter exactly 4 digits." }
      }
      return { ok: true, dbValue: digits }
    }

    case "job_role": {
      if (!value) return { ok: false, error: "Role is required." }
      return { ok: true, dbValue: value }
    }

    case "allied_health_role":
    case "specialty": {
      if (!value) return { ok: false, error: "This field cannot be empty." }
      if (value.length > 120) {
        return { ok: false, error: "Keep under 120 characters." }
      }
      return { ok: true, dbValue: value }
    }

    case "about_me": {
      if (!value) return { ok: true, dbValue: null }
      if (/<[/]?[a-z][^>]*>/i.test(value)) return { ok: false, error: "About Me must be plain text without HTML tags." }
      if (value.length > 1000) {
        return { ok: false, error: "About Me must be 1000 characters or fewer." }
      }
      return { ok: true, dbValue: value }
    }

    default:
      return { ok: false, error: "Unknown field." }
  }
}

export function workerFieldToDbColumn(field: WorkerProfileFieldKey): string {
  return WORKER_COLUMN_MAP[field]
}

export function buildWorkerUpdatePayload(
  field: WorkerProfileFieldKey,
  dbValue: string | number | null
): Record<string, unknown> {
  const column = workerFieldToDbColumn(field)
  return {
    [column]: dbValue,
    updated_at: new Date().toISOString(),
  }
}

export function normalizeReferenceFieldValue(
  raw: unknown
): { ok: true; value: ReferenceFieldValue } | { ok: false; error: string } {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const first = String(obj.first ?? "").trim()
  const last = String(obj.last ?? "").trim()
  const email = String(obj.email ?? "").trim().toLowerCase()
  const phone = String(obj.phone ?? "").trim().replace(/\D/g, "")

  if (!first || !last || !email || !phone) {
    return { ok: false, error: "Name, email, and phone are all required." }
  }
  if (/\d/.test(first) || /\d/.test(last)) {
    return { ok: false, error: "Name cannot include numbers." }
  }
  if (!/^[a-zA-Z\s'.-]+$/.test(first) || !/^[a-zA-Z\s'.-]+$/.test(last)) {
    return { ok: false, error: "Use letters only in names." }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address." }
  }
  if (phone.length < 10) {
    return { ok: false, error: "Enter at least 10 digits for phone." }
  }

  return {
    ok: true,
    value: {
      first,
      last,
      email,
      phone: phone.slice(-10),
    },
  }
}

export function normalizeLicenseTypeValue(
  raw: unknown
): { ok: true; value: LicenseType } | { ok: false; error: string } {
  const value = raw == null ? "" : String(raw).trim()
  if (!value) return { ok: false, error: "License type is required." }
  if (!(LICENSE_TYPES as readonly string[]).includes(value)) {
    return { ok: false, error: "Pick a valid license type." }
  }
  return { ok: true, value: value as LicenseType }
}

export function normalizeLicenseExpiresValue(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw == null ? "" : String(raw).trim()
  if (!value) return { ok: false, error: "Expiration date is required." }

  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value)
  if (slash) {
    const month = Number(slash[1])
    const day = Number(slash[2])
    const year = Number(slash[3])
    const d = new Date(year, month - 1, day)
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
      return { ok: false, error: "Enter a valid date." }
    }
    const mm = String(month).padStart(2, "0")
    const dd = String(day).padStart(2, "0")
    return { ok: true, value: `${year}-${mm}-${dd}` }
  }

  const iso = /^\d{4}-\d{2}-\d{2}$/.exec(value)
  if (iso) return { ok: true, value }

  return { ok: false, error: "Use MM/DD/YYYY format." }
}

export function normalizeCityWithStateValue(
  raw: unknown
): { ok: true; city: string; state: string } | { ok: false; error: string } {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const cityCheck = normalizeWorkerFieldValue("city", obj.city)
  if (!cityCheck.ok) return cityCheck
  const stateCheck = normalizeWorkerFieldValue("state", obj.state)
  if (!stateCheck.ok) return stateCheck
  return {
    ok: true,
    city: String(cityCheck.dbValue),
    state: String(stateCheck.dbValue),
  }
}
