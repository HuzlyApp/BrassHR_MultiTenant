import { getStateCodeFromName, getStateNameFromCode } from "@/lib/us-state-names";

type GeocodeFeature = {
  center?: [number, number];
  context?: Array<{ id?: string; text?: string; short_code?: string }>;
};

export type PostalCityMatchError = { field: "city" | "zipCode"; error: string; unverified?: true };

const unverifiedAddress: PostalCityMatchError = {
  field: "zipCode", unverified: true,
  error: "City and ZIP could not be verified. Confirm the facility address before using it.",
};

const MAX_CITY_ZIP_DISTANCE_KM = 75;

function getMapboxToken(): string | null {
  return (
    process.env.MAPBOX_ACCESS_TOKEN?.trim() ||
    process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN?.trim() ||
    process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim() ||
    null
  );
}

function normalizePlaceName(value: string): string {
  return value.trim().toLowerCase().replace(/^(?:city|town|village) of\s+/i, "").replace(/\./g, "");
}

function haversineKm([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function fetchFirstFeature(
  query: string,
  types: string,
  token: string,
  fetchFn: typeof fetch
): Promise<GeocodeFeature | null> {
  const url = new URL(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`);
  url.searchParams.set("access_token", token);
  url.searchParams.set("country", "US");
  url.searchParams.set("types", types);
  url.searchParams.set("limit", "1");
  const res = await fetchFn(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(2500) });
  if (!res.ok) return null;
  const data = (await res.json()) as { features?: GeocodeFeature[] };
  return Array.isArray(data.features) && data.features[0] ? data.features[0] : null;
}

/**
 * Best-effort Mapbox postcode verification for same-state city/ZIP mismatches (e.g. Dallas, TX + 78701).
 * Unavailable verification is reported separately from a confirmed mismatch.
 */
export async function verifyFacilityPostalCityMatch(
  input: { city: string; state: string; zipCode: string },
  fetchFn?: typeof fetch
): Promise<PostalCityMatchError | null> {
  const token = getMapboxToken();
  if (!token || (process.env.VITEST === "true" && !fetchFn)) return unverifiedAddress;
  const stateCode = getStateCodeFromName(input.state);
  const zip5 = input.zipCode.trim().slice(0, 5);
  const city = input.city.trim();
  if (!stateCode || !/^\d{5}$/.test(zip5) || !city) return null;

  try {
    const httpFetch = fetchFn ?? fetch;
    const [zipFeature, cityFeature] = await Promise.all([
      fetchFirstFeature(zip5, "postcode", token, httpFetch),
      fetchFirstFeature(`${city}, ${stateCode}`, "place,locality", token, httpFetch),
    ]);
    if (!zipFeature) return unverifiedAddress;

    const regionCode = zipFeature.context
      ?.find((c) => c.id?.startsWith("region"))
      ?.short_code?.split("-")
      .pop()
      ?.toUpperCase();
    if (regionCode && regionCode !== stateCode) {
      const stateLabel = getStateNameFromCode(stateCode) ?? input.state.trim();
      return { field: "zipCode", error: `ZIP code ${zip5} does not match ${stateLabel}.` };
    }

    const normalizedCity = normalizePlaceName(city);
    const zipPlaces = (zipFeature.context ?? [])
      .filter((c) => c.id?.startsWith("place") || c.id?.startsWith("locality") || c.id?.startsWith("district"))
      .map((c) => normalizePlaceName(c.text ?? ""))
      .filter(Boolean);
    if (zipPlaces.includes(normalizedCity)) return null;

    if (zipFeature.center && cityFeature?.center) {
      const distanceKm = haversineKm(zipFeature.center, cityFeature.center);
      if (distanceKm > MAX_CITY_ZIP_DISTANCE_KM) {
        return { field: "city", error: `${city}, ${stateCode} does not match ZIP code ${zip5}.` };
      }
      return null;
    }
    return unverifiedAddress;
  } catch {
    return unverifiedAddress;
  }
}
