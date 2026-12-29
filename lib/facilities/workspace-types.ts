export type RosterPerson = {
  request_id?: string | null; job_id?: string | null; request_title?: string | null;
  id: string; facility_id: string; person_id: string; kind: "applicant" | "worker";
  first_name: string | null; last_name: string | null; job_role: string | null;
  status: string | null; location: string | null; assigned_at: string; assignment_status: string;
};
export type FacilityPersonDetail = {
  profile: {
    first_name: string | null; last_name: string | null; email: string | null; phone: string | null;
    address1: string | null; address2: string | null; city: string | null; state: string | null;
    zip: string | null; job_role: string | null; status: string | null;
  };
  files: { id: string; name: string; kind: "resume" | "document" }[];
};
export type WorkspaceFacility = { id: string; client_id: string; name: string; address: string | null; phone: string | null; can_manage_assignments: boolean };
export type FacilityWorkspace = {
  clientCapabilities?: string[];
  facilities: WorkspaceFacility[]; people: RosterPerson[]; isManager: boolean; isClient?: boolean;
  managers: { facility_id?: string; user_id: string; first_name: string | null; last_name: string | null; can_manage_assignments: boolean; assigned_at: string }[];
  client?: { id: string; name: string } | null;
  clientUsers?: FacilityWorkspace["managers"];
  activity: { id: string; facility_id: string; occurred_at: string; action: string }[];
};
export type FacilityAccess = {
  clientId: string | null;
  facilities: { facilityId: string; canManageAssignments: boolean; canApproveTimesheets?: boolean }[];
  clients: { id: string; name: string }[];
  availableFacilities: { id: string; name: string; clientId: string }[];
};
