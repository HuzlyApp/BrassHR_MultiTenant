export type FacilityFormInput = {
  clientId?: string;
  name: string;
  streetAddress: string;
  city: string;
  state: string;
  zipCode: string;
  mailingAddress?: string;
  facilityType?: string;
  phone?: string;
  email?: string;
  contactPerson?: string;
  notes?: string;
  timezone?: string;
  clockInRadiusMeters?: number;
  departments?: Array<{ name: string; positions: string[] }>;
  status?: "active" | "inactive";
};

export type FacilityListItem = {
  id: string;
  name: string;
  primaryAddress: string;
  secondaryAddress: string;
  distance: string;
  phone?: string | null;
  contactPerson?: string | null;
  facilityType?: string | null;
  assignedAt?: string | null;
  assignmentId?: string | null;
  assignmentStatus?: string | null;
};

export type FacilityAssignmentsResponse = {
  active: FacilityListItem[];
  potential: FacilityListItem[];
  recent: FacilityListItem[];
  meta: FacilityAssignmentsMeta;
};

export type FacilityAssignmentsMeta = {
  tenantId: string;
  assignedFacilityIds: string[];
  totalTenantFacilities: number;
  unassignedCount: number;
  assignedCount: number;
};

export type CreateFacilityResult = {
  facility: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    about: string | null;
    created_at: string;
  };
  assigned: boolean;
  assignmentId?: string;
};

export type DuplicateFacilityResult = {
  duplicate: true;
  facility: FacilityListItem;
};

export type FacilityManagementItem = {
  clientId?: string;
  clientName?: string | null;
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  facilityType: string | null;
  createdAt: string;
  assignedCount: number;
  timezone?: string | null;
  clockInRadiusMeters?: number | null;
  departmentCount?: number;
  departments?: Array<{ name: string; positions: string[] }>;
  archivedAt?: string | null;
  status?: "active" | "inactive";
};

export type FacilityAssignedWorker = {
  workerId: string;
  assignmentId: string;
  assignedAt: string;
  assignmentStatus: string;
  firstName: string | null;
  lastName: string | null;
  jobRole: string | null;
  status: string | null;
  city: string | null;
  state: string | null;
  location: string;
};

export type FacilityAssignableCandidate = {
  workerId: string;
  name: string;
  email: string | null;
  jobRole: string | null;
  status: string | null;
  location: string;
  hasLinkedAccount: boolean;
};

export type FacilitiesListResponse = {
  clients?: Array<{ id: string; name: string }>;
  facilities: FacilityManagementItem[];
  meta: { tenantId: string; total: number };
};

export type WorkerLocationsResponse = {
  locations: FacilityListItem[];
  total: number;
};
