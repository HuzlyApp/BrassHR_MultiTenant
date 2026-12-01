import { EMPLOYMENT_TYPES, type EmploymentType } from "@/lib/jobs/types";

/** Employment types allowed on workflow mapping rules (includes MSP EOR placements). */
export const WORKFLOW_MAPPING_EMPLOYMENT_TYPES = [
  ...EMPLOYMENT_TYPES,
  "EOR",
] as const;

export type WorkflowMappingEmploymentType = (typeof WORKFLOW_MAPPING_EMPLOYMENT_TYPES)[number];

export function workflowMappingEmploymentLabel(type: string): string {
  if (type === "Contract") return "RNR";
  if (type === "EOR") return "EOR";
  return type;
}

export function isWorkflowMappingEmploymentType(
  value: string | null | undefined
): value is WorkflowMappingEmploymentType {
  const normalized = String(value ?? "").trim();
  return (WORKFLOW_MAPPING_EMPLOYMENT_TYPES as readonly string[]).includes(normalized);
}

export function normalizeWorkflowMappingEmploymentType(
  value: string | null | undefined
): WorkflowMappingEmploymentType {
  if (value === "EOR") return "EOR";
  if (value === "W2" || value === "1099" || value === "Contract") return value;
  return "W2";
}

export type { EmploymentType };