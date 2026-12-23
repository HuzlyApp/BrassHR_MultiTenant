import { easternDateString } from "@/lib/datetime/eastern";
import type { AssignmentDisplayStatus } from "./types";

export const DEFAULT_BECOMING_AVAILABLE_WINDOW_DAYS = 30;

export const SHIFT_PATTERN_OPTIONS = [
  "Days, 7a–7p, 3 per week",
  "Evenings, 3p–11p, 4 per week",
  "Nights, 7p–7a, 3 per week",
  "Days, 8a–4:30p, Mon–Fri",
  "Flexible / As scheduled",
] as const;

export const STAFFING_ASSIGNMENT_SOURCES = [
  "Placement",
  "Redeployment",
  "Facility Assignment",
] as const;

export const SMB_ASSIGNMENT_SOURCES = [
  "Hire",
  "Transfer",
  "Facility Assignment",
] as const;

const ENDED_RAW_STATUSES = new Set(["ended", "cancelled", "rejected", "completed"]);

function parseIsoDayMs(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Inclusive day difference: target - base (e.g. 0 when same day). */
export function diffIsoDays(baseIso: string, targetIso: string): number | null {
  const baseMs = parseIsoDayMs(baseIso);
  const targetMs = parseIsoDayMs(targetIso);
  if (baseMs === null || targetMs === null) return null;
  return Math.round((targetMs - baseMs) / 86_400_000);
}

/** Add whole calendar days to an ISO YYYY-MM-DD date string. */
export function addIsoDays(baseIso: string, days: number): string {
  const ms = parseIsoDayMs(baseIso);
  if (ms === null) return baseIso;
  const next = new Date(ms + days * 86_400_000);
  return next.toISOString().slice(0, 10);
}

export function todayEasternIso(now: Date = new Date()): string {
  return easternDateString(now);
}

/**
 * Matches BrassHR prototype (`r12AStat`):
 * - Ended: raw status ended/cancelled/rejected/completed OR endDate < today
 * - Starting soon: startDate > today
 * - Ending soon: endDate >= today and (endDate - today) <= windowDays
 * - Active: otherwise (including legacy open-ended confirmed assignments)
 */
export function deriveAssignmentDisplayStatus(params: {
  rawStatus: string | null | undefined;
  startDate: string | null | undefined;
  endDate: string | null | undefined;
  todayIso: string;
  endingSoonDays?: number;
}): AssignmentDisplayStatus {
  const raw = (params.rawStatus ?? "confirmed").trim().toLowerCase();
  const start = params.startDate?.slice(0, 10) || null;
  const end = params.endDate?.slice(0, 10) || null;
  const windowDays = params.endingSoonDays ?? DEFAULT_BECOMING_AVAILABLE_WINDOW_DAYS;

  if (ENDED_RAW_STATUSES.has(raw) || (end !== null && end < params.todayIso)) {
    return "Ended";
  }
  if (start !== null && start > params.todayIso) {
    return "Starting soon";
  }
  if (end !== null) {
    const remaining = diffIsoDays(params.todayIso, end);
    if (remaining !== null && remaining >= 0 && remaining <= windowDays) {
      return "Ending soon";
    }
  }
  return "Active";
}

export function formatShortDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const clean = isoDate.slice(0, 10);
  const ms = parseIsoDayMs(clean);
  if (ms === null) return clean;
  const d = new Date(ms);
  return d.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatCompactDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const clean = isoDate.slice(0, 10);
  const ms = parseIsoDayMs(clean);
  if (ms === null) return clean;
  const d = new Date(ms);
  return d.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

export function formatAssignmentDateRange(
  startDate: string | null | undefined,
  endDate: string | null | undefined
): string {
  if (!startDate && !endDate) return "Ongoing";
  const startLabel = startDate ? formatCompactDate(startDate) : "Started";
  const endLabel = endDate ? formatShortDate(endDate) : "Ongoing";
  return `${startLabel} – ${endLabel}`;
}
