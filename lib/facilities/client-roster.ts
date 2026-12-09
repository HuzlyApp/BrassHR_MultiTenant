import type { SupabaseClient } from "@supabase/supabase-js";
import type { FacilityWorkspace, RosterPerson } from "./workspace-types";

/** Enrich only facilities returned by the actor-validated workspace RPC. */
export async function loadClientFacilityRoster(sb: SupabaseClient, tenantId: string, workspace: FacilityWorkspace, facilityId?: string): Promise<FacilityWorkspace> {
  const ids = workspace.facilities.filter(f => !facilityId || f.id === facilityId).map(f => f.id);
  if (!ids.length) return { ...workspace, people: [], managers: [], activity: [] };
  const [assignments, grants] = await Promise.all([
    sb.from("facility_people").select("id,facility_id,applicant_id,worker_id,assigned_at").eq("tenant_id", tenantId).in("facility_id", ids),
    sb.from("facility_manager_facilities").select("user_id,facility_id,assigned_at").eq("tenant_id", tenantId).in("facility_id", ids),
  ]);
  if (assignments.error) throw assignments.error;
  if (grants.error) throw grants.error;
  const applicantIds = [...new Set((assignments.data ?? []).flatMap(a => a.applicant_id ? [a.applicant_id as string] : []))];
  const workerIds = [...new Set((assignments.data ?? []).flatMap(a => a.worker_id ? [a.worker_id as string] : []))];
  const managerIds = [...new Set((grants.data ?? []).map(g => g.user_id as string))];
  const [applicants, workers, memberships, users] = await Promise.all([
    applicantIds.length ? sb.from("worker").select("id,first_name,last_name,job_role,status,city,state").eq("tenant_id", tenantId).in("id", applicantIds) : Promise.resolve({ data: [], error: null }),
    workerIds.length ? sb.from("workers").select("id,first_name,last_name,job_role,status,location").eq("tenant_id", tenantId).in("id", workerIds).is("archived_at", null) : Promise.resolve({ data: [], error: null }),
    managerIds.length ? sb.from("user_roles").select("user_id").eq("tenant_id", tenantId).eq("role", "facility_manager").eq("is_active", true).in("user_id", managerIds) : Promise.resolve({ data: [], error: null }),
    managerIds.length ? sb.from("users").select("id,first_name,last_name").eq("tenant_id", tenantId).eq("is_active", true).in("id", managerIds) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const result of [applicants, workers, memberships, users]) if (result.error) throw result.error;
  const people: RosterPerson[] = [];
  for (const a of assignments.data ?? []) {
    const applicant = a.applicant_id ? applicants.data?.find(p => p.id === a.applicant_id) : undefined;
    const worker = a.worker_id ? workers.data?.find(p => p.id === a.worker_id) : undefined;
    const person = applicant || worker;
    if (!person) continue;
    people.push({ id: a.id, facility_id: a.facility_id, person_id: person.id, kind: applicant ? "applicant" : "worker",
      first_name: person.first_name, last_name: person.last_name, job_role: person.job_role, status: person.status,
      location: applicant ? [applicant.city, applicant.state].filter(Boolean).join(", ") : worker?.location ?? null,
      assigned_at: a.assigned_at, assignment_status: "assigned" });
  }
  const managers: FacilityWorkspace["managers"] = [];
  for (const g of grants.data ?? []) {
    const user = users.data?.find(u => u.id === g.user_id);
    if (!user || !memberships.data?.some(m => m.user_id === g.user_id)) continue;
    managers.push({ user_id: user.id, facility_id: g.facility_id, first_name: user.first_name, last_name: user.last_name, can_manage_assignments: false, assigned_at: g.assigned_at });
  }
  return { ...workspace, people, managers, activity: [], clientUsers: [], facilities: workspace.facilities.map(f => ({ ...f, can_manage_assignments: false })) };
}
