export const LOCATION_TIMEZONES = [
  { value: "America/New_York", label: "Eastern (ET)", short: "ET" },
  { value: "America/Chicago", label: "Central (CT)", short: "CT" },
  { value: "America/Denver", label: "Mountain (MT)", short: "MT" },
  { value: "America/Los_Angeles", label: "Pacific (PT)", short: "PT" },
] as const;

export const LOCATION_RADIUS_METERS = [100, 150, 200, 300, 500] as const;

export const LOCATION_STATUSES = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
] as const;

export type LocationStatus = (typeof LOCATION_STATUSES)[number]["value"];

export function normalizeLocationStatus(value: unknown, archivedAt?: string | null): LocationStatus {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (LOCATION_STATUSES.some((item) => item.value === raw)) return raw as LocationStatus;
  return archivedAt ? "inactive" : "active";
}

export function locationStatusLabel(status: LocationStatus) {
  return LOCATION_STATUSES.find((item) => item.value === status)?.label ?? "Active";
}

export type LocationDepartmentInput = {
  name: string;
  positions: string[];
};

export function locationTimezoneShort(timezone: string | null | undefined) {
  return LOCATION_TIMEZONES.find((item) => item.value === timezone)?.short ?? "ET";
}

export function normalizeLocationTimezone(value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  return LOCATION_TIMEZONES.some((item) => item.value === raw) ? raw : "America/New_York";
}

export function normalizeClockInRadius(value: unknown) {
  const radius = typeof value === "number" ? value : Number(value);
  return LOCATION_RADIUS_METERS.includes(radius as (typeof LOCATION_RADIUS_METERS)[number]) ? radius : 150;
}

export function parseLocationDepartments(value: unknown): LocationDepartmentInput[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const departments: LocationDepartmentInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const name = String((item as { name?: unknown }).name ?? "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const rawPositions = (item as { positions?: unknown }).positions;
    const positions = Array.isArray(rawPositions)
      ? Array.from(new Set(rawPositions.map((position) => String(position).trim()).filter(Boolean)))
      : String(rawPositions ?? "")
          .split(",")
          .map((position) => position.trim())
          .filter(Boolean);
    departments.push({ name, positions });
  }
  return departments;
}

export function splitFacilityAddress(address: string | null | undefined) {
  const value = address?.trim() ?? "";
  if (!value) return { street: "—", locality: "" };
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return { street: value, locality: "" };
  return { street: parts[0], locality: parts.slice(1).join(", ") };
}
