import { z } from "zod";

export const STAFF_REQUEST_STATUSES = ["submitted", "in_progress", "filled", "cancelled"] as const;
export type StaffRequestStatus = typeof STAFF_REQUEST_STATUSES[number];
export const staffRequestStatusLabel = (status: StaffRequestStatus) => status === "in_progress" ? "In progress" : status[0].toUpperCase() + status.slice(1);
export const staffRequestInput = z.object({
  facilityId: z.uuid(),
  position: z.string().trim().min(1).max(200),
  workersCount: z.number().int().min(1).max(999),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable(),
  notes: z.string().trim().max(5000),
}).strict().refine(input => !input.endDate || input.endDate >= input.startDate, {
  message: "End date must be on or after start date.", path: ["endDate"],
});
export const staffRequestUpdate = z.object({ request: staffRequestInput, version: z.number().int().positive() }).strict();
export const staffRequestVersion = z.object({ version: z.number().int().positive() }).strict();
export const staffRequestProcess = z.object({
  version: z.number().int().positive(), status: z.enum(["in_progress", "filled", "cancelled"]),
  jobId: z.uuid().nullable().optional(),
}).strict();
export const staffRequestCandidate = z.object({
  candidateId: z.uuid(), relation: z.enum(["submitted", "matched"]),
}).strict();
export type StaffRequestInput = z.infer<typeof staffRequestInput>;
export type ClientStaffingRequest = {
  id: string; tenant_id: string; client_id: string; facility_id: string;
  position: string; workers_count: number; start_date: string | null; end_date: string | null;
  notes: string; status: StaffRequestStatus; job_requisition_id: string | null;
  version: number; created_at: string; updated_at: string;
};
