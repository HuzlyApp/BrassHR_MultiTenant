import type { SupabaseClient } from "@supabase/supabase-js";

type Slot = { facility_id: string | null; department_id: string | null; start_time: string; end_time: string };
type Assignment = { shift_id: string; facility_id: string | null; shifts: { department_id: string | null; facility_id: string | null } };

export function resolveClockAssignment(slots: Slot[], assignments: Assignment[], time: string) {
  const current = slots.filter(s => s.start_time <= time && time < s.end_time);
  const slot = current.length === 1 ? current[0] : slots.length === 1 ? slots[0] : null;
  const matching = assignments.filter(a => !slot?.facility_id || a.shifts.facility_id === slot.facility_id);
  // Schedule row IDs and staffing shift IDs belong to different tables.
  const assigned = matching.length === 1 && (slot || !slots.length) ? matching[0] : null;
  return {
    facility_id: slot?.facility_id ?? assigned?.shifts.facility_id ?? null,
    department_id: slot?.department_id ?? assigned?.shifts.department_id ?? null,
    shift_id: assigned?.shift_id ?? null,
  };
}

export async function clockAssignment(sb: SupabaseClient, tenant: string, candidate: string, date: string, now: Date) {
  const { data: worker, error } = await sb.from("workers").select("id")
    .eq("tenant_id", tenant).eq("candidate_id", candidate).is("archived_at", null).maybeSingle();
  if (error) throw error;
  if (!worker) return {};
  const [slots, assignments] = await Promise.all([
    sb.from("employee_schedule_shifts").select("facility_id,department_id,start_time,end_time")
      .eq("tenant_id", tenant).eq("worker_id", worker.id).eq("work_date", date)
      .eq("is_published", true).is("cancelled_at", null).neq("status", "callout"),
    sb.from("worker_shift_assignments")
      .select("shift_id,facility_id,shifts!inner(facility_id,department_id)")
      .eq("tenant_id", tenant).eq("shifts.tenant_id", tenant).eq("worker_id", candidate)
      .eq("status", "confirmed").lte("start_date", date).gte("end_date", date),
  ]);
  if (slots.error || assignments.error) throw slots.error ?? assignments.error;
  const time = now.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hourCycle: "h23" });
  return resolveClockAssignment(slots.data, assignments.data as unknown as Assignment[], time);
}
