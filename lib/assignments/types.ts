export type AssignmentDisplayStatus =
  | "Active"
  | "Starting soon"
  | "Ending soon"
  | "Ended";

export type AssignmentSource =
  | "Placement"
  | "Redeployment"
  | "Hire"
  | "Transfer"
  | "Facility Assignment";

export type AssignmentRecord = {
  id: string;
  shiftId: string;
  workerId: string;
  employmentWorkerId: string | null;
  workerName: string;
  workerEmail: string | null;
  workerJobRole: string | null;
  clientId: string | null;
  clientName: string | null;
  facilityId: string;
  facilityName: string;
  facilityCity: string | null;
  departmentId: string | null;
  departmentName: string | null;
  position: string | null;
  startDate: string | null;
  endDate: string | null;
  shiftPattern: string | null;
  source: string;
  payRate: number | null;
  billRate: number | null;
  notes: string | null;
  rawStatus: string;
  displayStatus: AssignmentDisplayStatus;
  daysUntilEnd: number | null;
  daysUntilStart: number | null;
  assignedAt: string;
};

export type AssignmentCounts = {
  all: number;
  active: number;
  startingSoon: number;
  endingSoon: number;
  ended: number;
  becomingAvailable: number;
};

export type BecomingAvailableWorker = {
  workerId: string;
  employmentWorkerId: string | null;
  workerName: string;
  position: string | null;
  assignmentId: string;
  clientId: string | null;
  clientName: string | null;
  facilityId: string;
  facilityName: string;
  departmentId: string | null;
  departmentName: string | null;
  endDate: string;
  daysRemaining: number;
};

export type AssignmentClientOption = {
  id: string;
  name: string;
  locationCount: number;
};

export type AssignmentLocationDepartmentOption = {
  departmentId: string | null;
  name: string;
  positions: string[];
};

export type AssignmentLocationOption = {
  id: string;
  name: string;
  clientId: string | null;
  clientName: string | null;
  address: string | null;
  status: "active" | "inactive";
  departments: AssignmentLocationDepartmentOption[];
};

export type AssignmentDepartmentCatalogOption = {
  id: string;
  name: string;
};

export type AssignmentWorkerOption = {
  workerId: string;
  employmentWorkerId: string;
  name: string;
  email: string | null;
  primaryPosition: string | null;
  availableFrom: string | null;
  hasOngoingAssignment: boolean;
  activeAssignmentFacilityName: string | null;
  activeAssignmentEndDate: string | null;
  activeAssignmentId: string | null;
  missingCredentialsCount: number;
  missingCredentialNames: string[];
};

export type AssignmentsMetadataPayload = {
  clients: AssignmentClientOption[];
  locations: AssignmentLocationOption[];
  departments: AssignmentDepartmentCatalogOption[];
  positions: string[];
  workers: AssignmentWorkerOption[];
};

export type AssignmentsListResponse = {
  edition: "staffing" | "smb";
  today: string;
  assignments: AssignmentRecord[];
  counts: AssignmentCounts;
  becomingAvailable: BecomingAvailableWorker[];
  metadata: AssignmentsMetadataPayload;
};

export type CreateAssignmentInput = {
  workerId?: string | null;
  workerIds?: string[];
  clientId?: string | null;
  facilityId: string;
  departmentId?: string | null;
  departmentName?: string | null;
  position?: string | null;
  startDate: string;
  endDate?: string | null;
  shiftPattern?: string | null;
  source?: string | null;
  payRate?: number | null;
  billRate?: number | null;
  notes?: string | null;
  endPreviousAssignmentId?: string | null;
  endPreviousAssignmentIds?: string[];
};

export type UpdateAssignmentInput =
  | {
      action: "extend";
      endDate: string;
    }
  | {
      action: "end_today";
    }
  | {
      action: "cancel";
    }
  | {
      action: "update";
      departmentId?: string | null;
      departmentName?: string | null;
      position?: string;
      startDate?: string | null;
      endDate?: string | null;
      shiftPattern?: string | null;
      source?: string | null;
      payRate?: number | null;
      billRate?: number | null;
      notes?: string | null;
    };
