import { z } from "zod";

export const CLIENT_TIME_VIEWS = ["clock-ins", "timesheets", "approvals"] as const;
export type ClientTimeView = typeof CLIENT_TIME_VIEWS[number];
export const isClientTimeView = (value: string): value is ClientTimeView => CLIENT_TIME_VIEWS.some(view => view === value);
export const clientTimeQuery = z.object({
  start: z.iso.date().optional(), end: z.iso.date().optional(), facilityId: z.uuid().optional(),
  id: z.uuid().optional(), search: z.string().trim().max(200).optional(),
  status: z.string().max(30).optional(), page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict().refine(input => !input.start || !input.end || (input.end >= input.start && Date.parse(input.end) - Date.parse(input.start) <= 366 * 86400000), "Choose a date range of at most 366 days.");
export const clientTimeReview = z.object({
  expectedUpdatedAt: z.iso.datetime({ offset: true }), notes: z.string().trim().max(4000).optional(),
}).strict();

export type ClientTimeFacility = { id: string; name: string; canApprove: boolean };
export type ClientClockRow = {
  id: string; facility_id: string; facility_name: string; worker_name: string; candidate_id: string;
  work_date: string; clock_in_at: string | null; clock_out_at: string | null;
  break_started_at: string | null; break_seconds: number; worked_seconds: number;
  status: "on_shift" | "on_break" | "completed" | "not_clocked_in";
};
export type ClientTimeEntry = { id: string; facilityName?: string; workDate: string; regularMinutes: number; overtimeMinutes: number; breakMinutes: number; clockIn: string | null; clockOut: string | null };
export type ClientTimesheetRow = {
  timesheet_id: string; facility_id: string; facility_name: string; worker_name: string; worker_id: string;
  period_start: string; period_end: string; status: "draft" | "submitted" | "approved" | "rejected";
  sheet_updated_at: string; locked_at: string | null; regular_minutes: number; overtime_minutes: number; break_minutes: number;
  can_review: boolean; full_review_scope: boolean; entries: ClientTimeEntry[]; review_entries: ClientTimeEntry[];
};
export type ClientTimeData = {
  facilities: ClientTimeFacility[]; records: Array<ClientClockRow | ClientTimesheetRow>;
  total: number; page: number; limit: number; start: string; end: string; role: "client_admin" | "client_viewer" | "manager";
  summary: { onShift?: number; onBreak?: number; completed?: number; notClockedIn?: number; regularMinutes?: number; overtimeMinutes?: number; submitted?: number; approved?: number };
};
