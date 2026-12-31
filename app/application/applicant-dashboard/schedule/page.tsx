"use client";
import { usePublishedShifts } from "@/app/application/components/applicant-portal/usePublishedShifts";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useApplicantPortal } from "@/app/application/components/applicant-portal/ApplicantPortalProvider";
import { ApplicantPortalTabs } from "@/app/application/components/applicant-portal/ApplicantPortalTabs";
import { ApplicantScheduleTab } from "@/app/application/components/applicant-portal/ApplicantScheduleTab";
import { ApplicantNotesTab } from "@/app/application/components/applicant-portal/ApplicantNotesTab";
import { ApplicantTimesheetsTab } from "@/app/application/components/applicant-portal/ApplicantTimesheetsTab";
import {
  WorkerAttendanceHistory,
  WorkerCorrections,
} from "@/app/application/components/applicant-portal/WorkerTimeViews";
import { WorkerScheduleCalendarView } from "@/app/application/components/applicant-portal/WorkerScheduleCalendarView";
import type {
  ApplicantNote,
  ApplicantPortalTab,
  Appointment,
  AppointmentSlot,
  AttendanceLog,
  WorkerInterview,
} from "@/app/application/components/applicant-portal/types";

type AppointmentPayload = {
  availableSlots?: AppointmentSlot[];
  appointment?: Appointment | null;
  selectedSlot?: AppointmentSlot | null;
  interviews?: WorkerInterview[];
  error?: string;
};

type AttendancePayload = {
  today?: AttendanceLog | null;
  active?: AttendanceLog | null;
  recent?: AttendanceLog[];
  error?: string;
};

type BrowserLocation = {
  latitude: number;
  longitude: number;
  timestamp: string;
  permissionStatus: "granted";
};

function parseScheduleView(value: string | null): "calendar" | "attendance" {
  return value === "calendar" ? "calendar" : "attendance";
}

function parseTab(value: string | null): ApplicantPortalTab {
  if (value === "notes" || value === "timesheets" || value === "attendance" || value === "corrections")
    return value;
  return "schedule";
}

export default function ApplicantSchedulePage() {
  return (
    <Suspense fallback={null}>
      <ApplicantSchedulePageContent />
    </Suspense>
  );
}

function ApplicantSchedulePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, sessionReady, authHeaders } = useApplicantPortal();
  const [activeTab, setActiveTab] = useState<ApplicantPortalTab>(() => parseTab(searchParams.get("tab")));
  const scheduleView = parseScheduleView(searchParams.get("view"));
  const shifts = usePublishedShifts(activeTab === "schedule" && scheduleView === "attendance");
  const [availableSlots, setAvailableSlots] = useState<AppointmentSlot[]>([]);
  const [interviews, setInterviews] = useState<WorkerInterview[]>([]);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<AppointmentSlot | null>(null);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceLog | null>(null);
  const [activeAttendance, setActiveAttendance] = useState<AttendanceLog | null>(null);
  const [recentAttendance, setRecentAttendance] = useState<AttendanceLog[]>([]);
  const [notes, setNotes] = useState<ApplicantNote[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [selectedSlotId, setSelectedSlotId] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [showRescheduleReason, setShowRescheduleReason] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [requestingSchedule, setRequestingSchedule] = useState(false);
  const [requestingReschedule, setRequestingReschedule] = useState(false);
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(parseTab(searchParams.get("tab")));
  }, [searchParams]);

  /** Keep the page title and tabs in view whenever the schedule tab/view changes. */
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [activeTab, scheduleView]);

  function handleTabChange(tab: ApplicantPortalTab) {
    setActiveTab(tab);
    const params = new URLSearchParams(searchParams.toString());
    if (tab !== "timesheets") params.delete("workDate");
    if (tab === "schedule") {
      params.delete("tab");
    } else {
      params.set("tab", tab);
    }
    const qs = params.toString();
    router.replace(qs ? `?${qs}` : "?", { scroll: false });
  }

  const loadAppointments = useCallback(async (headers: { Authorization: string }, signal?: AbortSignal) => {
    const res = await fetch("/api/applicant-portal/appointments", {
      headers,
      cache: "no-store",
      signal,
    });
    const payload = (await res.json().catch(() => ({}))) as AppointmentPayload;
    if (signal?.aborted) return;
    if (!res.ok) throw new Error(payload.error || "Could not load appointment schedule.");
    setAvailableSlots(payload.availableSlots ?? []);
    setAppointment(payload.appointment ?? null);
    setSelectedSlot(payload.selectedSlot ?? null);
    setInterviews(payload.interviews ?? []);
  }, []);

  const loadNotes = useCallback(async (headers: { Authorization: string }, signal?: AbortSignal) => {
    setNotesLoading(true);
    try {
      const res = await fetch("/api/applicant-portal/notes", {
        headers,
        cache: "no-store",
        signal,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        notes?: ApplicantNote[];
        error?: string;
      };
      if (signal?.aborted) return;
      if (!res.ok) throw new Error(payload.error || "Could not load announcements.");
      setNotes(payload.notes ?? []);
    } finally {
      if (!signal?.aborted) setNotesLoading(false);
    }
  }, []);

  const loadAttendance = useCallback(async (headers: { Authorization: string }, signal?: AbortSignal) => {
    const res = await fetch("/api/applicant-portal/attendance", {
      headers,
      cache: "no-store",
      signal,
    });
    const payload = (await res.json().catch(() => ({}))) as AttendancePayload;
    if (signal?.aborted) return;
    if (!res.ok) throw new Error(payload.error || "Could not load attendance.");
    setTodayAttendance(payload.today ?? null);
    setActiveAttendance(payload.active ?? null);
    setRecentAttendance(payload.recent ?? []);
  }, []);

  useEffect(() => {
    if (!sessionReady || !session) return;
    const controller = new AbortController();
    setError(null);
    const calendarOnly =
      (activeTab === "schedule" && scheduleView === "calendar") ||
      activeTab === "attendance" ||
      activeTab === "corrections";
    setDataLoading(!calendarOnly);
    if (calendarOnly) return () => controller.abort();

    void (async () => {
      try {
        const headers = await authHeaders();
        if (!headers || controller.signal.aborted) return;
        if (activeTab === "notes") {
          await loadNotes(headers, controller.signal);
        } else if (activeTab === "timesheets") {
          await loadAttendance(headers, controller.signal);
        } else {
          await Promise.all([
            loadAppointments(headers, controller.signal),
            loadAttendance(headers, controller.signal),
          ]);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Could not load schedule.");
        }
      } finally {
        if (!controller.signal.aborted) setDataLoading(false);
      }
    })();
    return () => controller.abort();
  }, [
    authHeaders,
    session,
    sessionReady,
    activeTab,
    scheduleView,
    loadAppointments,
    loadNotes,
    loadAttendance,
  ]);

  async function handleRequestSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSlotId) return;

    setRequestingSchedule(true);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");

      const res = await fetch("/api/applicant-portal/appointments", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ slotId: selectedSlotId }),
      });
      const payload = (await res.json().catch(() => ({}))) as AppointmentPayload;
      if (!res.ok) throw new Error(payload.error || "Could not request schedule.");

      setAvailableSlots(payload.availableSlots ?? []);
      setAppointment(payload.appointment ?? null);
      setSelectedSlot(payload.selectedSlot ?? null);
      setSelectedSlotId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not request schedule.");
    } finally {
      setRequestingSchedule(false);
    }
  }

  async function handleRequestReschedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!appointment?.id || !rescheduleReason.trim()) return;

    setRequestingReschedule(true);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");

      const res = await fetch("/api/applicant-portal/appointments", {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: appointment.id, reason: rescheduleReason }),
      });
      const payload = (await res.json().catch(() => ({}))) as AppointmentPayload;
      if (!res.ok) throw new Error(payload.error || "Could not request reschedule.");

      setAvailableSlots(payload.availableSlots ?? []);
      setAppointment(payload.appointment ?? null);
      setSelectedSlot(payload.selectedSlot ?? null);
      setRescheduleReason("");
      setShowRescheduleReason(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not request reschedule.");
    } finally {
      setRequestingReschedule(false);
    }
  }

  async function getVerifiedLocation(): Promise<BrowserLocation> {
    if (!("geolocation" in navigator)) {
      throw new Error(
        "We could not verify your location or network information. Please try again or contact the tenant/recruiter.",
      );
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            timestamp: new Date(position.timestamp).toISOString(),
            permissionStatus: "granted",
          });
        },
        (geoError) => {
          if (geoError.code === geoError.PERMISSION_DENIED) {
            reject(
              new Error(
                "Location access is required to verify your attendance. Please enable location permissions and try again.",
              ),
            );
            return;
          }
          reject(
            new Error(
              "We could not verify your location or network information. Please try again or contact the tenant/recruiter.",
            ),
          );
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    });
  }

  async function handleAttendanceAction(action: "clock_in" | "clock_out" | "break_start" | "break_end") {
    setAttendanceSubmitting(true);
    setError(null);
    try {
      const headers = await authHeaders();
      if (!headers) throw new Error("You need to sign in again.");

      const needsLocation = action === "clock_in" || action === "clock_out";
      const location = needsLocation ? await getVerifiedLocation() : undefined;

      const res = await fetch("/api/applicant-portal/attendance", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action, location }),
      });
      const payload = (await res.json().catch(() => ({}))) as AttendancePayload;
      if (!res.ok) {
        if (res.status === 409 && action === "clock_in") {
          await loadAttendance(headers);
        }
        throw new Error(payload.error || "Could not update attendance.");
      }

      setTodayAttendance(payload.today ?? null);
      setActiveAttendance(payload.active ?? null);
      setRecentAttendance(payload.recent ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update attendance.");
    } finally {
      setAttendanceSubmitting(false);
    }
  }

  if (!session) return null;

  const showCalendarSchedule = activeTab === "schedule" && scheduleView === "calendar";

  return (
    <>
      {error && !showCalendarSchedule ? (
        <div className="mx-4 mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 min-[1000px]:mx-8">
          {error}
        </div>
      ) : null}

      {showCalendarSchedule ? (
        <WorkerScheduleCalendarView
          initialTimeOff={searchParams.get("section") === "timeoff"}
          initialRequest={searchParams.get("request") === "1"}
          userName={session.applicant.name}
          tenant={searchParams.get("tenant")}
        />
      ) : (
        <>
          <ApplicantPortalTabs activeTab={activeTab} onChange={handleTabChange} />
          {activeTab === "attendance" ? (
            <WorkerAttendanceHistory />
          ) : activeTab === "corrections" ? (
            <WorkerCorrections />
          ) : dataLoading && activeTab !== "notes" ? (
            <div
              role="status"
              aria-label="Loading selected tab"
              className="m-4 h-40 animate-pulse rounded-xl bg-slate-100"
            />
          ) : activeTab === "schedule" ? (
            <ApplicantScheduleTab shifts={shifts.events} shiftsFailed={shifts.failed}
              todayAttendance={todayAttendance}
              activeAttendance={activeAttendance}
              recentAttendance={recentAttendance}
              appointment={appointment}
              selectedSlot={selectedSlot}
              availableSlots={availableSlots}
              interviews={interviews}
              selectedSlotId={selectedSlotId}
              rescheduleReason={rescheduleReason}
              showRescheduleReason={showRescheduleReason}
              requestingSchedule={requestingSchedule}
              requestingReschedule={requestingReschedule}
              attendanceSubmitting={attendanceSubmitting}
              onSelectedSlotIdChange={setSelectedSlotId}
              onRescheduleReasonChange={setRescheduleReason}
              onShowRescheduleReasonChange={setShowRescheduleReason}
              onRequestSchedule={handleRequestSchedule}
              onRequestReschedule={handleRequestReschedule}
              onAttendanceAction={handleAttendanceAction}
              scheduleView={scheduleView}
            />
          ) : activeTab === "timesheets" ? (
            <ApplicantTimesheetsTab
              workDate={searchParams.get("workDate")}
              reviewEnabled
              todayAttendance={todayAttendance}
              recentAttendance={recentAttendance}
            />
          ) : (
            <ApplicantNotesTab notes={notes} loading={notesLoading} />
          )}
        </>
      )}
    </>
  );
}
