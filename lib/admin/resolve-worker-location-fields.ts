import { parseCityStateLocation } from "@/lib/location/city-state"

const ZIP_ONLY = /^\d{5}(-\d{4})?$/

function trim(value: string | null | undefined): string {
  return value == null ? "" : String(value).trim()
}

export function resolveWorkerLocationFields(input: {
  city?: string | null
  state?: string | null
  zip?: string | null
  fallbackLocation?: string | null
}): { city: string | null; state: string | null; zip: string | null } {
  let city = trim(input.city)
  let state = trim(input.state)
  let zip = trim(input.zip)

  if (!zip && city && ZIP_ONLY.test(city)) {
    zip = city
    city = ""
  }

  const mergeParsed = (raw: string) => {
    const parsed = parseCityStateLocation(raw)
    if (parsed.city && (!city || city === raw)) city = parsed.city
    if (parsed.stateCode && !state) state = parsed.stateCode
    if (parsed.zipCode && !zip) zip = parsed.zipCode
  }

  const fallback = trim(input.fallbackLocation)
  if (fallback && (!city || !state || !zip)) {
    mergeParsed(fallback)
  }

  if (city && (city.includes(",") || /\d{5}/.test(city)) && (!state || !zip || city.includes(","))) {
    mergeParsed(city)
  }

  return {
    city: city || null,
    state: state || null,
    zip: zip || null,
  }
}