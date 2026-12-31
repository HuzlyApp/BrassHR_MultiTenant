import { clockAssignment } from "@/lib/attendance/clock-assignment";
import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { findApplicantByUserId } from "@/lib/applicant-portal";
import { easternDateString } from "@/lib/datetime/eastern";
import { syncAttendanceDayToTimesheet } from "@/lib/timesheets/sync-from-attendance";
import { readApplicantPortalTenantSlugFromRequest } from "@/lib/applicant-portal/request";
import { resolveTenantIdBySlug } from "@/lib/tenant/resolve-tenant-id-by-slug";
import { timeApiError } from "@/lib/timesheets/api-context";

export const runtime = "nodejs";

const LOCATION_REQUIRED_MESSAGE =
  "Location access is required to verify your attendance. Please enable location permissions and try again.";
const VERIFY_FAILED_MESSAGE =
  "We could not verify your location or network information. Please try again or contact the tenant/recruiter.";

type LocationPayload = {
  latitude?: number;
  longitude?: number;
  timestamp?: string;
  permissionStatus?: string;
};

type AttendanceAction = "clock_in" | "clock_out" | "break_start" | "break_end";

type BreakInterval = { started_at: string; ended_at: string };

type AttendanceLog = {
  id: string;
  status: "clocked_in" | "clocked_out";
  attendance_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  total_seconds: number | null;
  break_started_at: string | null;
  break_seconds: number | null;
  break_intervals: BreakInterval[] | null;
  clock_in_ip: string;
  clock_out_ip: string | null;
  clock_in_address: string | null;
  clock_out_address: string | null;
  clock_in_latitude: number;
  clock_in_longitude: number;
  clock_out_latitude: number | null;
  clock_out_longitude: number | null;
  clock_in_location_timestamp: string;
  clock_out_location_timestamp: string | null;
  clock_in_location_permission_status: string;
  clock_out_location_permission_status: string | null;
};

function bearerToken(req: NextRequest): string | null {
  const header = req.headers.get("authorization")?.trim() ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

function requestIp(req: NextRequest): string | null {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (
    forwarded ||
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("cf-connecting-ip")?.trim() ||
    null
  );
}

function validLocation(input: LocationPayload | undefined): {
  latitude: number;
  longitude: number;
  timestamp: string;
} | null {
  if (!input || input.permissionStatus !== "granted") return null;
  if (typeof input.latitude !== "number" || typeof input.longitude !== "number") return null;
  if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) return null;
  if (input.latitude < -90 || input.latitude > 90) return null;
  if (input.longitude < -180 || input.longitude > 180) return null;
  const timestamp = input.timestamp ? new Date(input.timestamp) : new Date();
  if (Number.isNaN(timestamp.getTime())) return null;
  return {
    latitude: input.latitude,
    longitude: input.longitude,
    timestamp: timestamp.toISOString(),
  };
}

async function reverseGeocodeAddress(latitude: number, longitude: number): Promise<string | null> {
  const token =
    process.env.MAPBOX_ACCESS_TOKEN?.trim() ||
    process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim();
  if (!token) return null;

  try {
    const url = new URL(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${longitude},${latitude}.json`
    );
    url.searchParams.set("access_token", token);
    url.searchParams.set("limit", "1");
    url.searchParams.set("types", "address,poi,place,locality,neighborhood");

    const res = await fetch(url.toString(), { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { features?: Array<{ place_name?: string }> };
    const placeName = data.features?.[0]?.place_name?.trim();
    return placeName || null;
  } catch (error) {
    console.warn("[applicant-portal/attendance] reverse geocode failed", error);
    return null;
  }
}

function statusLabel(log: AttendanceLog | null | undefined) {
  if (!log) return "Not clocked in";
  if (log.status === "clocked_in" && log.break_started_at) return "On break";
  return log.status === "clocked_in" ? "Clocked in" : "Clocked out";
}

function accumulatedBreakSeconds(log: AttendanceLog, at: Date = new Date()): number {
  const completed = Math.max(0, Number(log.break_seconds ?? 0) || 0);
  if (!log.break_started_at) return completed;
  const started = new Date(log.break_started_at).getTime();
  if (Number.isNaN(started)) return completed;
  return completed + Math.max(0, Math.round((at.getTime() - started) / 1000));
}

function parseBreakIntervals(value: AttendanceLog["break_intervals"]): BreakInterval[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is BreakInterval =>
      Boolean(item) &&
      typeof item.started_at === "string" &&
      typeof item.ended_at === "string"
  );
}

function withClosedBreak(log: AttendanceLog, endedAt: Date): {
  break_intervals: BreakInterval[];
  break_seconds: number;
} {
  const intervals = parseBreakIntervals(log.break_intervals);
  if (log.break_started_at) {
    intervals.push({
      started_at: log.break_started_at,
      ended_at: endedAt.toISOString(),
    });
  }
  return {
    break_intervals: intervals,
    break_seconds: accumulatedBreakSeconds(log, endedAt),
  };
}

async function resolveApplicant(req: NextRequest) {
  const token = bearerToken(req);
  if (!token) return null;

  const supabase = createServiceRoleClient();
  if (!supabase) throw new Error("Supabase service role not configured");

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user?.id) return null;

  const slug=readApplicantPortalTenantSlugFromRequest(req);
  if(slug && !/^[a-z0-9-]{2,63}$/.test(slug)) return null;
  const {data:profile,error:profileError}=await supabase.from("users").select("tenant_id,is_active").eq("id",data.user.id).maybeSingle();
  if(profileError) throw profileError;
  if(profile?.is_active===false) return null;
  const tenantId=slug?await resolveTenantIdBySlug(supabase,slug):profile?.tenant_id;
  if(!tenantId) return null;
  const {data:membership,error:membershipError}=await supabase.from("user_roles").select("is_active").eq("tenant_id",tenantId).eq("user_id",data.user.id).maybeSingle();
  if(membershipError) throw membershipError;
  if(membership?.is_active===false) return null;
  const applicant = await findApplicantByUserId(supabase, data.user.id,tenantId);
  if (!applicant?.id) return null;

  return { supabase, workerId: applicant.id, tenantId: applicant.tenant_id };
}

function parseIsoDateOnly(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [year, month, day] = trimmed.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day, 12));
  if (
    Number.isNaN(probe.getTime()) ||
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

async function attendancePayload(
  supabase: NonNullable<ReturnType<typeof createServiceRoleClient>>,
  workerId: string,
  tenantId: string,
  options?: { start?: string | null; end?: string | null }
) {
  const today = easternDateString(new Date());
  const start = parseIsoDateOnly(options?.start ?? null);
  const end = parseIsoDateOnly(options?.end ?? null);
  const rangeStart = start && end && start > end ? end : start;
  const rangeEnd = start && end && start > end ? start : end;

  let recentQuery = supabase
    .from("applicant_attendance_logs")
    .select("*")
    .eq("worker_id", workerId)
    .eq("tenant_id",tenantId)
    .order("attendance_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (rangeStart && rangeEnd) {
    recentQuery = recentQuery
      .gte("attendance_date", rangeStart)
      .lte("attendance_date", rangeEnd)
      .limit(100);
  } else {
    recentQuery = recentQuery.limit(10);
  }

  const [
    { data: todayLog, error: todayError },
    { data: activeLog, error: activeError },
    { data: recentLogs, error: recentError },
  ] = await Promise.all([
    supabase
      .from("applicant_attendance_logs")
      .select("*")
      .eq("worker_id", workerId)
      .eq("tenant_id",tenantId)
      .eq("attendance_date", today)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("applicant_attendance_logs")
      .select("*")
      .eq("worker_id", workerId)
      .eq("tenant_id",tenantId)
      .eq("status", "clocked_in")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    recentQuery,
  ]);

  if (todayError) throw todayError;
  if (activeError) throw activeError;
  if (recentError) throw recentError;

  const todayEntry = (todayLog as AttendanceLog | null) ?? null;
  const active = (activeLog as AttendanceLog | null) ?? null;
  return {
    today: todayEntry,
    active,
    recent: (recentLogs as AttendanceLog[] | null) ?? [],
    range: rangeStart && rangeEnd ? { start: rangeStart, end: rangeEnd } : null,
    currentStatus: active ? statusLabel(active) : statusLabel(todayEntry),
  };
}

export async function GET(req: NextRequest) {
  try {
    const resolved = await resolveApplicant(req);
    if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const start = req.nextUrl.searchParams.get("start");
    const end = req.nextUrl.searchParams.get("end");

    return NextResponse.json(
      await attendancePayload(resolved.supabase, resolved.workerId,resolved.tenantId, { start, end })
    );
  } catch (err) {
    console.error("[applicant-portal/attendance:get]", err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const resolved = await resolveApplicant(req);
    if (!resolved) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = (await req.json().catch(() => ({}))) as {
      action?: AttendanceAction;
      location?: LocationPayload;
    };
    const action = body.action;

    const { data: activeLog, error: activeError } = await resolved.supabase
      .from("applicant_attendance_logs")
      .select("*")
      .eq("worker_id", resolved.workerId)
      .eq("tenant_id",resolved.tenantId)
      .eq("status", "clocked_in")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (activeError) throw activeError;
    const active = (activeLog as AttendanceLog | null) ?? null;

    if (action === "break_start") {
      if (!active) {
        return NextResponse.json({ error: "You must clock in before taking a break." }, { status: 409 });
      }
      if (active.break_started_at) {
        return NextResponse.json({ error: "You are already on break." }, { status: 409 });
      }
      const nowIso = new Date().toISOString();
      const { error } = await resolved.supabase
        .from("applicant_attendance_logs")
        .update({
          break_started_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", active.id)
        .eq("tenant_id",resolved.tenantId)
        .eq("status", "clocked_in")
        .is("break_started_at", null);
      if (error) throw error;
    } else if (action === "break_end") {
      if (!active) {
        return NextResponse.json({ error: "You must clock in before ending a break." }, { status: 409 });
      }
      if (!active.break_started_at) {
        return NextResponse.json({ error: "You are not on break." }, { status: 409 });
      }
      const now = new Date();
      const closed = withClosedBreak(active, now);
      const { error } = await resolved.supabase
        .from("applicant_attendance_logs")
        .update({
          break_started_at: null,
          break_seconds: closed.break_seconds,
          break_intervals: closed.break_intervals,
          updated_at: now.toISOString(),
        })
        .eq("id", active.id)
        .eq("tenant_id",resolved.tenantId)
        .eq("status", "clocked_in");
      if (error) throw error;

      try {
        await syncAttendanceDayToTimesheet(resolved.supabase, {
          tenantId: resolved.tenantId,
          applicantWorkerId: resolved.workerId,
          attendanceDate: active.attendance_date || easternDateString(now),
          now,
        });
      } catch (syncError) {
        console.warn("[applicant-portal/attendance] timesheet sync after break_end failed", syncError);
      }
    } else if (action === "clock_in" || action === "clock_out") {
      const ip = requestIp(req);
      if (!ip) return NextResponse.json({ error: VERIFY_FAILED_MESSAGE }, { status: 400 });

      const location = validLocation(body.location);
      if (!location) return NextResponse.json({ error: LOCATION_REQUIRED_MESSAGE }, { status: 400 });

      if (action === "clock_in") {
        if (active) return NextResponse.json({ error: "You are already clocked in." }, { status: 409 });
        const { assertTenantCanOperate } = await import("@/lib/service-area/db");
        const { TenantWaitlistedError } = await import("@/lib/service-area/errors");
        try {
          await assertTenantCanOperate(resolved.supabase, resolved.tenantId);
        } catch (error) {
          if (error instanceof TenantWaitlistedError) {
            return NextResponse.json({ error: error.message }, { status: 422 });
          }
          throw error;
        }
        const address = await reverseGeocodeAddress(location.latitude, location.longitude);
        const now = new Date();
        const attendanceDate = easternDateString(now);
        const assignment = await clockAssignment(resolved.supabase, resolved.tenantId, resolved.workerId, attendanceDate, now);

        const { error } = await resolved.supabase.from("applicant_attendance_logs").insert({
          tenant_id: resolved.tenantId,
          worker_id: resolved.workerId,
          ...assignment,
          attendance_date: attendanceDate,
          status: "clocked_in",
          clock_in_ip: ip,
          clock_in_address: address,
          clock_in_latitude: location.latitude,
          clock_in_longitude: location.longitude,
          clock_in_location_timestamp: location.timestamp,
          clock_in_location_permission_status: "granted",
          break_started_at: null,
          break_seconds: 0,
          break_intervals: [],
        });
        if (error) throw error;

        try {
          await syncAttendanceDayToTimesheet(resolved.supabase, {
            tenantId: resolved.tenantId,
            applicantWorkerId: resolved.workerId,
            attendanceDate,
          });
        } catch (syncError) {
          console.warn("[applicant-portal/attendance] timesheet sync after clock_in failed", syncError);
        }
      } else {
        if (!active) {
          return NextResponse.json({ error: "You must clock in before clocking out." }, { status: 409 });
        }

        const clockOutAt = new Date();
        const clockInAt = new Date(active.clock_in_at);
        const closed = withClosedBreak(active, clockOutAt);
        const elapsed = Math.max(0, Math.round((clockOutAt.getTime() - clockInAt.getTime()) / 1000));
        const totalSeconds = Math.max(0, elapsed - closed.break_seconds);
        const address = await reverseGeocodeAddress(location.latitude, location.longitude);
        const attendanceDate = active.attendance_date || easternDateString(clockOutAt);
        const { error } = await resolved.supabase
          .from("applicant_attendance_logs")
          .update({
            status: "clocked_out",
            clock_out_at: clockOutAt.toISOString(),
            total_seconds: totalSeconds,
            break_started_at: null,
            break_seconds: closed.break_seconds,
            break_intervals: closed.break_intervals,
            clock_out_ip: ip,
            clock_out_address: address,
            clock_out_latitude: location.latitude,
            clock_out_longitude: location.longitude,
            clock_out_location_timestamp: location.timestamp,
            clock_out_location_permission_status: "granted",
            updated_at: clockOutAt.toISOString(),
          })
          .eq("id", active.id)
          .eq("tenant_id",resolved.tenantId)
          .eq("status", "clocked_in");
        if (error) throw error;

        try {
          await syncAttendanceDayToTimesheet(resolved.supabase, {
            tenantId: resolved.tenantId,
            applicantWorkerId: resolved.workerId,
            attendanceDate,
            now: clockOutAt,
          });
        } catch (syncError) {
          console.warn("[applicant-portal/attendance] timesheet sync after clock_out failed", syncError);
        }
      }
    } else {
      return NextResponse.json({ error: "Invalid attendance action." }, { status: 400 });
    }

    return NextResponse.json({ ok: true, ...(await attendancePayload(resolved.supabase, resolved.workerId,resolved.tenantId)) });
  } catch (err) {
    console.error("[applicant-portal/attendance:post]", err);
    if (["P0001","P0002","42501","23503","23514","23505"].includes((err as {code?:string}|null)?.code??"")) return timeApiError(err);
    const message = err instanceof Error ? err.message : "Unexpected error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
