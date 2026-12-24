/** Sample Client requests data from the BrassHR admin prototype. Fictional only. */

export type ClientRequestStatus =
  | "draft"
  | "pending"
  | "returned"
  | "rejected"
  | "approved"
  | "approved_sa"
  | "in_fulfillment"
  | "filled"
  | "cancelled"
  | "closed";

export type ClientRequestTab = "src" | "prog" | "wait" | "done" | "all";
export type ClientRequestView = "grouped" | "flat";
export type CandidateStatus = "submitted" | "interview" | "interviewed" | "approved" | "declined";
export type ScreeningState = "Cleared" | "In progress";

export type ClientRequestHistory = {
  who: string;
  action: string;
  on: string;
};

export type ClientRequestCandidate = {
  id: string;
  requestId: string;
  name: string;
  classification: string;
  experience: string;
  qualifications: string[];
  submittedOn: string;
  status: CandidateStatus;
  screening: { bg: ScreeningState; drug: ScreeningState; cred: ScreeningState };
  feedback: string[];
  declinedReason?: string;
  interview?: string;
};

export type ClientRequestRecord = {
  id: string;
  clientId: string;
  clientName: string;
  locationId: string;
  locationName: string;
  department: string;
  classification: string;
  headcount: number;
  filled: number;
  start: string;
  end: string;
  hoursPerWeek: number;
  shifts: string;
  category: string;
  why: string;
  urgent: boolean;
  urgentReason?: string;
  standingAuth?: string;
  status: ClientRequestStatus;
  submittedBy: string;
  submittedOn: string;
  returnedReason?: string;
  decisionNote?: string;
  history: ClientRequestHistory[];
};

export const CLIENT_REQUEST_TABS: Array<{ key: ClientRequestTab; label: string }> = [
  { key: "src", label: "Needs sourcing" },
  { key: "prog", label: "In progress" },
  { key: "wait", label: "Awaiting client approval" },
  { key: "done", label: "Closed" },
  { key: "all", label: "All" },
];

export const CLIENT_REQUEST_STATUS: Record<ClientRequestStatus, { label: string; tone: StatusTone }> = {
  draft: { label: "Draft", tone: "muted" },
  pending: { label: "Submitted", tone: "gold" },
  returned: { label: "Returned for changes", tone: "amber" },
  rejected: { label: "Rejected", tone: "red" },
  approved: { label: "Sourcing", tone: "blue" },
  approved_sa: { label: "Sourcing · auto-approved", tone: "blue" },
  in_fulfillment: { label: "Partially filled", tone: "amber" },
  filled: { label: "Filled", tone: "green" },
  cancelled: { label: "Cancelled", tone: "muted" },
  closed: { label: "Closed", tone: "muted" },
};

export type StatusTone = "gold" | "amber" | "red" | "blue" | "green" | "muted";

export const CANDIDATE_STATUS_LABEL: Record<CandidateStatus, string> = {
  submitted: "Submitted",
  interview: "Interview requested",
  interviewed: "Interviewed",
  approved: "Approved",
  declined: "Declined",
};

export const OPEN_CANDIDATE_STATUSES: CandidateStatus[] = ["submitted", "interview", "interviewed"];
export const WORKABLE_REQUEST_STATUSES: ClientRequestStatus[] = ["approved", "approved_sa", "in_fulfillment"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseIso(iso: string): Date {
  return new Date(`${iso}T12:00:00`);
}

export function formatShortDate(iso: string): string {
  const date = parseIso(iso);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

export function formatLongDate(iso: string): string {
  const date = parseIso(iso);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

export function formatDateRange(start: string, end: string): string {
  return `${formatShortDate(start)} – ${formatLongDate(end)}`;
}

export function weeksBetween(start: string, end: string): number {
  const diff = Math.round((parseIso(end).getTime() - parseIso(start).getTime()) / 864e5);
  return Math.max(1, Math.ceil((diff + 1) / 7));
}

export function isVisibleToAgency(request: ClientRequestRecord): boolean {
  return request.status !== "draft";
}

export function requestMatchesTab(request: ClientRequestRecord, tab: ClientRequestTab): boolean {
  if (!isVisibleToAgency(request)) return false;
  if (tab === "all") return true;
  if (tab === "src") return (request.status === "approved" || request.status === "approved_sa") && request.filled === 0;
  if (tab === "prog") {
    return request.status === "in_fulfillment" || ((request.status === "approved" || request.status === "approved_sa") && request.filled > 0);
  }
  if (tab === "wait") return request.status === "pending" || request.status === "returned";
  return ["filled", "closed", "cancelled", "rejected"].includes(request.status);
}

export function candidatesForRequest(
  candidates: ClientRequestCandidate[],
  requestId: string
): ClientRequestCandidate[] {
  return candidates.filter((candidate) => candidate.requestId === requestId);
}

export function openCandidateCount(candidates: ClientRequestCandidate[], requestId: string): number {
  return candidatesForRequest(candidates, requestId).filter((candidate) =>
    OPEN_CANDIDATE_STATUSES.includes(candidate.status)
  ).length;
}

export function statusSummary(requests: ClientRequestRecord[]): string {
  const counts = requests.reduce<Record<string, number>>((map, request) => {
    const label = CLIENT_REQUEST_STATUS[request.status].label;
    map[label] = (map[label] || 0) + 1;
    return map;
  }, {});
  return Object.entries(counts)
    .map(([label, count]) => `${label} ${count}`)
    .join(" · ");
}

export type ClientRequestLocationGroup = {
  locationId: string;
  locationName: string;
  requests: ClientRequestRecord[];
};

export type ClientRequestClientGroup = {
  clientId: string;
  clientName: string;
  locations: ClientRequestLocationGroup[];
  requests: ClientRequestRecord[];
};

export function groupRequestsByClientLocation(requests: ClientRequestRecord[]): ClientRequestClientGroup[] {
  const clients: ClientRequestClientGroup[] = [];
  for (const request of requests) {
    let client = clients.find((item) => item.clientId === request.clientId);
    if (!client) {
      client = { clientId: request.clientId, clientName: request.clientName, locations: [], requests: [] };
      clients.push(client);
    }
    client.requests.push(request);
    let location = client.locations.find((item) => item.locationId === request.locationId);
    if (!location) {
      location = { locationId: request.locationId, locationName: request.locationName, requests: [] };
      client.locations.push(location);
    }
    location.requests.push(request);
  }
  return clients;
}

const OAKRIDGE = {
  clientId: "ob",
  clientName: "Oakridge Regional Health",
};

export const MOCK_CLIENT_REQUESTS: ClientRequestRecord[] = [
  {
    ...OAKRIDGE,
    id: "R-2001",
    locationId: "rmc",
    locationName: "Raleigh Main Campus",
    department: "Med-Surg",
    classification: "RN",
    headcount: 2,
    filled: 1,
    start: "2027-01-11",
    end: "2027-04-09",
    hoursPerWeek: 36,
    shifts: "Nights, 7p–7a, 3 per week",
    category: "Vacancy",
    why: "Two RN vacancies on the unit after resignations; permanent recruiting is under way.",
    urgent: false,
    status: "in_fulfillment",
    submittedBy: "Marcus Lee",
    submittedOn: "Nov 30",
    history: [
      { who: "Marcus Lee", action: "Submitted", on: "Nov 30" },
      { who: "Dana Whitfield", action: "Approved: coordinate start dates with the unit", on: "Dec 1" },
      { who: "Triad Care Staffing", action: "1 of 2 filled", on: "Dec 7" },
    ],
  },
  {
    ...OAKRIDGE,
    id: "R-2002",
    locationId: "rmc",
    locationName: "Raleigh Main Campus",
    department: "ICU",
    classification: "RN",
    headcount: 1,
    filled: 0,
    start: "2027-01-04",
    end: "2027-03-26",
    hoursPerWeek: 36,
    shifts: "Days, 7a–7p, 3 per week",
    category: "Seasonal or census increase",
    why: "Winter census increase; ICU is running at 94% of staffed beds.",
    urgent: true,
    urgentReason: "Unit is below minimum staffing on two nights a week.",
    status: "pending",
    submittedBy: "Marcus Lee",
    submittedOn: "Dec 8",
    history: [{ who: "Marcus Lee", action: "Submitted (urgent)", on: "Dec 8" }],
  },
  {
    ...OAKRIDGE,
    id: "R-2003",
    locationId: "rmc",
    locationName: "Raleigh Main Campus",
    department: "Patient Access",
    classification: "Receptionist",
    headcount: 2,
    filled: 0,
    start: "2027-01-18",
    end: "2027-06-25",
    hoursPerWeek: 40,
    shifts: "Days, 8a–4:30p, Mon–Fri",
    category: "Leave coverage",
    why: "Two registration staff on extended leave; front desk wait times above target.",
    urgent: false,
    status: "pending",
    submittedBy: "Dana Whitfield",
    submittedOn: "Dec 9",
    history: [{ who: "Dana Whitfield", action: "Submitted", on: "Dec 9" }],
  },
  {
    ...OAKRIDGE,
    id: "R-2004",
    locationId: "gcc",
    locationName: "Garner Care Center",
    department: "Long-Term Care",
    classification: "CNA",
    headcount: 3,
    filled: 2,
    start: "2026-12-14",
    end: "2027-02-26",
    hoursPerWeek: 36,
    shifts: "Evenings, 3p–11p, 4 per week",
    category: "Seasonal or census increase",
    why: "Seasonal float pool.",
    urgent: false,
    standingAuth: "SA-01",
    status: "approved_sa",
    submittedBy: "Dana Whitfield",
    submittedOn: "Dec 2",
    history: [
      { who: "Dana Whitfield", action: "Submitted", on: "Dec 2" },
      { who: "System", action: "Approved under SA-01: within headcount, hours and spend limits", on: "Dec 2" },
      { who: "Triad Care Staffing", action: "2 of 3 filled", on: "Dec 8" },
    ],
  },
  {
    ...OAKRIDGE,
    id: "R-2005",
    locationId: "gcc",
    locationName: "Garner Care Center",
    department: "Med-Surg",
    classification: "LPN",
    headcount: 1,
    filled: 0,
    start: "2027-01-11",
    end: "2027-02-12",
    hoursPerWeek: 40,
    shifts: "Days, 3 shifts per week",
    category: "Vacancy",
    why: "Need coverage.",
    urgent: false,
    status: "returned",
    submittedBy: "Marcus Lee",
    submittedOn: "Dec 4",
    returnedReason: "Please add the vacancy reference and the reason the assignment is needed for only 4 weeks.",
    history: [
      { who: "Marcus Lee", action: "Submitted", on: "Dec 4" },
      { who: "Dana Whitfield", action: "Returned for changes: add the vacancy reference and the reason for the 4-week term", on: "Dec 5" },
    ],
  },
  {
    ...OAKRIDGE,
    id: "R-2006",
    locationId: "rmc",
    locationName: "Raleigh Main Campus",
    department: "ICU",
    classification: "CNA",
    headcount: 1,
    filled: 0,
    start: "2027-01-04",
    end: "2027-02-26",
    hoursPerWeek: 36,
    shifts: "Days, 3 shifts per week",
    category: "Other",
    why: "Extra hands during rounds.",
    urgent: false,
    status: "rejected",
    submittedBy: "Marcus Lee",
    submittedOn: "Nov 24",
    decisionNote: "Not funded this quarter; revisit in Q2.",
    history: [
      { who: "Marcus Lee", action: "Submitted", on: "Nov 24" },
      { who: "Dana Whitfield", action: "Rejected: not funded this quarter", on: "Nov 25" },
    ],
  },
  {
    ...OAKRIDGE,
    id: "R-2007",
    locationId: "rmc",
    locationName: "Raleigh Main Campus",
    department: "Med-Surg",
    classification: "RN",
    headcount: 1,
    filled: 0,
    start: "2027-02-01",
    end: "2027-04-30",
    hoursPerWeek: 36,
    shifts: "Days, 3 shifts per week",
    category: "Vacancy",
    why: "",
    urgent: false,
    status: "draft",
    submittedBy: "Marcus Lee",
    submittedOn: "Dec 9",
    history: [{ who: "Marcus Lee", action: "Draft saved", on: "Dec 9" }],
  },
  {
    ...OAKRIDGE,
    id: "R-1998",
    locationId: "gcc",
    locationName: "Garner Care Center",
    department: "Long-Term Care",
    classification: "LPN",
    headcount: 2,
    filled: 2,
    start: "2026-10-05",
    end: "2027-01-29",
    hoursPerWeek: 40,
    shifts: "Days, 3 shifts per week",
    category: "Vacancy",
    why: "Two LPN vacancies.",
    urgent: false,
    status: "filled",
    submittedBy: "Dana Whitfield",
    submittedOn: "Sep 21",
    history: [
      { who: "Dana Whitfield", action: "Submitted", on: "Sep 21" },
      { who: "Jordan Ellis", action: "Approved", on: "Sep 22" },
      { who: "Triad Care Staffing", action: "Filled 2 of 2", on: "Oct 2" },
    ],
  },
];

const cleared = { bg: "Cleared" as const, drug: "Cleared" as const, cred: "Cleared" as const };

export const MOCK_CLIENT_REQUEST_CANDIDATES: ClientRequestCandidate[] = [
  {
    id: "K-31",
    requestId: "R-2001",
    name: "Denise Whitcombe",
    classification: "RN",
    experience: "7 years, adult med-surg",
    qualifications: ["RN license (NC)", "BLS", "ACLS"],
    submittedOn: "Dec 7",
    status: "submitted",
    screening: cleared,
    feedback: ["Recommend"],
  },
  {
    id: "K-32",
    requestId: "R-2001",
    name: "Elias Park",
    classification: "RN",
    experience: "4 years, telemetry",
    qualifications: ["RN license (NC)", "BLS"],
    submittedOn: "Dec 8",
    status: "submitted",
    screening: { bg: "Cleared", drug: "In progress", cred: "Cleared" },
    feedback: [],
  },
  {
    id: "K-33",
    requestId: "R-2004",
    name: "Imani Brooks",
    classification: "CNA",
    experience: "3 years, long-term care",
    qualifications: ["CNA I (NC)", "BLS", "Dementia care"],
    submittedOn: "Dec 9",
    status: "submitted",
    screening: { bg: "In progress", drug: "In progress", cred: "Cleared" },
    feedback: [],
  },
  {
    id: "K-34",
    requestId: "R-2004",
    name: "Brett Sullivan",
    classification: "CNA",
    experience: "5 years, long-term care",
    qualifications: ["CNA I (NC)", "Dementia care"],
    submittedOn: "Dec 4",
    status: "approved",
    screening: cleared,
    feedback: [],
  },
  {
    id: "K-35",
    requestId: "R-2001",
    name: "Ryan Miller",
    classification: "RN",
    experience: "9 years, med-surg",
    qualifications: ["RN license (NC)", "BLS", "ACLS", "IV certified"],
    submittedOn: "Dec 1",
    status: "approved",
    screening: cleared,
    feedback: [],
  },
  {
    id: "K-36",
    requestId: "R-2002",
    name: "Derek Delacroix",
    classification: "RN",
    experience: "6 years, ICU",
    qualifications: ["RN license (NC)", "BLS", "ACLS", "CCRN"],
    submittedOn: "Dec 9",
    status: "declined",
    screening: cleared,
    feedback: [],
    declinedReason: "Schedule conflict with the unit pattern",
  },
  {
    id: "K-38",
    requestId: "R-2001",
    name: "Latoya Harris",
    classification: "RN",
    experience: "Returning worker, 6 years, med-surg and ICU",
    qualifications: ["RN license (NC)", "BLS", "ACLS"],
    submittedOn: "Dec 9",
    status: "submitted",
    screening: cleared,
    feedback: [],
  },
  {
    id: "K-39",
    requestId: "R-2004",
    name: "Travis Cooper",
    classification: "CNA",
    experience: "Existing staff, 4 years, long-term care",
    qualifications: ["CNA I (NC)"],
    submittedOn: "Dec 9",
    status: "submitted",
    screening: cleared,
    feedback: [],
  },
  {
    id: "K-40",
    requestId: "R-2004",
    name: "Megan Foster",
    classification: "CNA",
    experience: "Returning worker, 5 years, long-term care",
    qualifications: ["CNA I (NC)", "BLS"],
    submittedOn: "Dec 8",
    status: "submitted",
    screening: cleared,
    feedback: [],
  },
];
