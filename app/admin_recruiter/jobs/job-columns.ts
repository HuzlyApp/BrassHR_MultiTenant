export type JobColumnId =
  | "jobTitle"
  | "jobId"
  | "sourceJobId"
  | "contractGroup"
  | "candidates"
  | "datePosted"
  | "assignee"
  | "jobStatus"
  | "payRate"
  | "commissionFee"
  | "location"
  | "placementType"
  | "employmentType"
  | "jobType"
  | "profession"
  | "specialty"
  | "workflow"
  | "createdDate"
  | "applicationDeadline"
  | "actions"

export const JOB_COLUMN_OPTIONS: { id: JobColumnId; label: string }[] = [
  { id: "jobTitle", label: "Job Title" },
  // { id: "jobId", label: "Job Id" }, // Job ID hidden for now
  { id: "sourceJobId", label: "MSP Source Job ID" },
  { id: "contractGroup", label: "MSP/Client" },
  { id: "candidates", label: "Applicants" },
  { id: "datePosted", label: "Date Posted" },
  /** Shows Created By (job.createdBy) — not assigned recruiter. */
  { id: "assignee", label: "Created By" },
  { id: "jobStatus", label: "Job Status" },
  { id: "payRate", label: "Pay Rate" },
  { id: "commissionFee", label: "Commission Fee" },
  { id: "location", label: "Location" },
  { id: "placementType", label: "Placement type" },
  { id: "employmentType", label: "W2 / 1099" },
  { id: "jobType", label: "Employment Type" },
  { id: "profession", label: "Profession" },
  { id: "specialty", label: "Specialty" },
  { id: "workflow", label: "Assigned Workflow" },
  { id: "createdDate", label: "Created Date" },
  { id: "applicationDeadline", label: "Application Deadline" },
  { id: "actions", label: "Actions" },
]

export const DEFAULT_JOB_COLUMNS: JobColumnId[] = [
  "jobTitle",
  "contractGroup",
  "sourceJobId",
  "location",
  "placementType",
  "candidates",
  "jobStatus",
  "payRate",
  "datePosted",
  "assignee",
  "actions",
]

/** FSD: MSP/Client column id (job form Contract Group / Client → msp_name). */
export const MSP_DEFAULT_END_CLIENT_COLUMN: JobColumnId = "contractGroup"

export type JobListSourceTab =
  | "all"
  | "internal"
  | "msp"
  | "draft"
  | "open"
  | "closed"
  | "hot"
  | "archived"

function ensureMspClientColumn(columns: JobColumnId[]): JobColumnId[] {
  if (columns.includes("contractGroup")) return columns
  const locationIdx = columns.indexOf("location")
  if (locationIdx >= 0) {
    columns.splice(locationIdx + 1, 0, "contractGroup")
    return columns
  }
  const titleIdx = columns.indexOf("jobTitle")
  if (titleIdx >= 0) {
    columns.splice(titleIdx + 1, 0, "contractGroup")
    return columns
  }
  columns.unshift("contractGroup")
  return columns
}

/** Placement type stays visible for SMB (FSD J5) with Remote / Hybrid / On-site values only. */
export const SMB_HIDDEN_JOB_COLUMNS = new Set<JobColumnId>([
  "contractGroup",
  "sourceJobId",
  "commissionFee",
])

export function filterJobColumnsForEdition(
  columns: JobColumnId[],
  isSmb: boolean
): JobColumnId[] {
  if (!isSmb) return columns
  return columns.filter((id) => !SMB_HIDDEN_JOB_COLUMNS.has(id))
}

/**
 * SMB Edition FSD J5: the jobs list shows the Employment Type (full-time, part-time, ...)
 * column. Inserted after Placement type (or Location) when a layout does not have it yet.
 */
function ensureSmbEmploymentTypeColumn(columns: JobColumnId[]): JobColumnId[] {
  if (columns.includes("jobType")) return columns
  const next = [...columns]
  const anchor = next.includes("placementType") ? "placementType" : "location"
  const anchorIdx = next.indexOf(anchor)
  if (anchorIdx >= 0) next.splice(anchorIdx + 1, 0, "jobType")
  else {
    const actionsIdx = next.indexOf("actions")
    next.splice(actionsIdx >= 0 ? actionsIdx : next.length, 0, "jobType")
  }
  return next
}

/** Columns an SMB tenant sees for a saved layout: Staffing-only columns removed, Employment Type added. */
export function smbJobColumns(columns: JobColumnId[]): JobColumnId[] {
  return ensureSmbEmploymentTypeColumn(filterJobColumnsForEdition(columns, true))
}

/**
 * - SMB hides MSP/Client, MSP Source Job ID, and Commission Fee
 * - Internal tab hides MSP/Client
 * - All / MSP / Hot / status tabs default MSP/Client after Location when missing
 */
export function visibleJobColumnsForTab(
  savedOrder: JobColumnId[] | null | undefined,
  tab: JobListSourceTab,
  isSmb = false
): JobColumnId[] {
  const base =
    savedOrder && savedOrder.length > 0 ? [...savedOrder] : [...DEFAULT_JOB_COLUMNS]

  if (isSmb) {
    return smbJobColumns(base)
  }

  if (tab === "internal") {
    return base.filter((id) => id !== "contractGroup")
  }

  return ensureMspClientColumn(base)
}

const STORAGE_KEY = "nexus-jobs-list-columns"
/** Bump when default visible columns change (Figma Client listing defaults). */
const COLUMN_MIGRATION_KEY = "nexus-jobs-list-columns-v9-created-by"

/** Columns added after initial release — inject into saved layouts once. */
const ENSURE_VISIBLE_COLUMNS: { id: JobColumnId; after?: JobColumnId }[] = [
  // Default MSP/Client after Location for All / MSP / Hot layouts.
  { id: "contractGroup", after: "location" },
  { id: "sourceJobId", after: "contractGroup" },
  { id: "assignee", after: "datePosted" },
]

export function loadJobColumnOrder(): JobColumnId[] {
  if (typeof window === "undefined") return [...DEFAULT_JOB_COLUMNS]
  try {
    const migrated = localStorage.getItem(COLUMN_MIGRATION_KEY) === "1"
    if (!migrated) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_JOB_COLUMNS))
        localStorage.setItem(COLUMN_MIGRATION_KEY, "1")
      } catch {
        /* ignore quota */
      }
      return [...DEFAULT_JOB_COLUMNS]
    }

    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return [...DEFAULT_JOB_COLUMNS]
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length === 0) return [...DEFAULT_JOB_COLUMNS]
    const allowed = new Set(JOB_COLUMN_OPTIONS.map((c) => c.id))
    const cleaned = parsed.filter(
      (id): id is JobColumnId => typeof id === "string" && allowed.has(id as JobColumnId)
    )
    if (!cleaned.length) return [...DEFAULT_JOB_COLUMNS]

    for (const { id, after } of ENSURE_VISIBLE_COLUMNS) {
      if (cleaned.includes(id)) continue
      const afterIdx = after ? cleaned.indexOf(after) : -1
      if (afterIdx >= 0) cleaned.splice(afterIdx + 1, 0, id)
      else cleaned.push(id)
    }

    return cleaned
  } catch {
    return [...DEFAULT_JOB_COLUMNS]
  }
}

export function saveJobColumnOrder(order: JobColumnId[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(order))
  } catch {
    /* ignore quota */
  }
}

export function jobColumnLabel(id: JobColumnId): string {
  return JOB_COLUMN_OPTIONS.find((c) => c.id === id)?.label ?? id
}

export type JobSortField = Exclude<JobColumnId, "actions">

export function isSortableJobColumn(colId: JobColumnId): colId is JobSortField {
  return colId !== "actions"
}

export function isCenterAlignedJobColumn(colId: JobColumnId): boolean {
  return CENTER_ALIGNED_COLUMNS.has(colId)
}

const CENTER_ALIGNED_COLUMNS = new Set<JobColumnId>([
  "sourceJobId",
  "contractGroup",
  "candidates",
  "datePosted",
  "assignee",
  "jobStatus",
  "payRate",
  "commissionFee",
  "location",
  "placementType",
  "employmentType",
  "jobType",
  "profession",
  "specialty",
  "workflow",
  "createdDate",
  "applicationDeadline",
  "actions",
])

export function jobListColumnClassName(colId: JobColumnId): string {
  const center = CENTER_ALIGNED_COLUMNS.has(colId) ? " text-center" : ""
  const nowrap = " whitespace-nowrap"

  switch (colId) {
    case "jobTitle":
      return `min-w-[260px]${nowrap}`
    // case "jobId":
    //   return `min-w-[100px]${nowrap}${center}`
    case "sourceJobId":
      return `min-w-[150px]${nowrap}${center}`
    case "contractGroup":
      return `min-w-[150px]${nowrap}${center}`
    case "candidates":
      return `w-[300px] min-w-[300px]${nowrap}${center}`
    case "datePosted":
    case "createdDate":
      return `min-w-[140px]${nowrap}${center}`
    case "applicationDeadline":
      return `min-w-[170px]${nowrap}${center}`
    case "assignee":
      return `min-w-[140px]${nowrap}${center}`.trim()
    case "jobStatus":
      return `min-w-[120px] w-[1%]${nowrap}${center}`.trim()
    case "payRate":
      return `min-w-[140px]${nowrap}${center}`.trim()
    case "commissionFee":
      return `min-w-[150px]${nowrap}${center}`.trim()
    case "placementType":
    case "jobType":
    case "employmentType":
      return `min-w-[140px]${nowrap}${center}`
    case "profession":
      return `min-w-[120px]${nowrap}${center}`
    case "specialty":
      return `min-w-[120px]${nowrap}${center}`
    case "workflow":
      return `min-w-[160px]${nowrap}${center}`
    case "location":
      return `min-w-[120px]${nowrap}${center}`
    case "actions":
      return `min-w-[180px] w-[1%]${nowrap}${center}`
    default:
      return `${nowrap}${center}`.trim()
  }
}
