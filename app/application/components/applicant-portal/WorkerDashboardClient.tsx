"use client";
import { useState } from "react";
import { addEasternDays, easternDateString } from "@/lib/datetime/eastern";
import type { WorkerMonthSchedulePayload } from "@/lib/applicant-portal/load-worker-month-schedule";
import { useApplicantPortal } from "./ApplicantPortalProvider";
import { WorkerDashboardOverview } from "./WorkerDashboardOverview";
import { getCurrentWeekBounds } from "./worker-dashboard-utils";
import { useWorkerPortalData } from "./useWorkerPortalData";
import type { ApplicantNote, Appointment, AppointmentSlot, AttendanceLog } from "./types";

type Attendance = { recent: AttendanceLog[]; active?: AttendanceLog | null };
type Credential = { license_name: string; expiry_date: string | null; status: string };

export function WorkerDashboardClient() {
  const { session } = useApplicantPortal();
  const today = easternDateString(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [year, number] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  const { start } = getCurrentWeekBounds();
  const weekStart = easternDateString(start);
  const weekEnd = easternDateString(addEasternDays(new Date(), 6));
  const current = month === today.slice(0, 7);
  const from = current && weekStart < month + "-01" ? weekStart : month + "-01";
  const through = current && weekEnd > lastDay ? weekEnd : lastDay;
  const range = "?start=" + from + "&end=" + through;
  const weekly = "?start=" + weekStart + "&end=" + weekEnd;
  const appointments = useWorkerPortalData<{
    appointment: Appointment | null;
    selectedSlot: AppointmentSlot | null;
  }>("appointments");
  const notes = useWorkerPortalData<{ notes: ApplicantNote[] }>("notes");
  const credentials = useWorkerPortalData<{ credentials: Credential[] }>("credentials");
  const calendar = useWorkerPortalData<WorkerMonthSchedulePayload>("schedule" + range);
  const attendance = useWorkerPortalData<Attendance>("attendance" + range);
  const weekSchedule = useWorkerPortalData<WorkerMonthSchedulePayload>("schedule" + weekly, !current);
  const weekAttendance = useWorkerPortalData<Attendance>("attendance" + weekly, !current);
  const schedule = current ? calendar : weekSchedule;
  const logs = current ? attendance : weekAttendance;
  const deadline = easternDateString(addEasternDays(new Date(), 30));
  const attention = credentials.data?.credentials?.find(
    (c) =>
      c.status === "rejected" ||
      c.status === "needs_revision" ||
      (c.expiry_date && c.expiry_date <= deadline),
  );
  const failed = [appointments, notes, credentials, calendar, attendance, schedule, logs].filter(
    (q) => q.isError,
  );
  if (!session) return null;
  return (
    <>
      {failed.length > 0 && (
        <div role="alert" className="mx-4 mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Some dashboard information is unavailable.{" "}
          <button
            type="button"
            className="font-semibold underline"
            onClick={() => new Set(failed.map((q) => q.refetch)).forEach((refresh) => void refresh())}
          >
            Retry
          </button>
        </div>
      )}
      <WorkerDashboardOverview
        userName={session.applicant.name}
        appointment={appointments.data?.appointment ?? null}
        selectedSlot={appointments.data?.selectedSlot ?? null}
        notes={notes.data?.notes ?? []}
        notesLoading={notes.isPending}
        recentAttendance={attendance.data?.recent ?? []}
        attendanceMonth={month}
        setAttendanceMonth={setMonth}
        calendar={calendar.data}
        weekSchedule={schedule.data}
        weekLogs={logs.data?.recent}
        active={logs.data?.active}
        loadingWeek={schedule.isPending || logs.isPending}
        loadingAttendance={attendance.isPending || calendar.isPending}
        attendanceReady={!!attendance.data && !!calendar.data}
        credentialNotice={
          attention
            ? attention.license_name +
              (attention.status === "rejected" || attention.status === "needs_revision"
                ? " needs a replacement"
                : (attention.expiry_date! < today ? " expired on " : " expires on ") + attention.expiry_date)
            : null
        }
      />
    </>
  );
}
