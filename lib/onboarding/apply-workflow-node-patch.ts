import type { WorkflowNodeData } from "@/app/components/workflow-builder/types";
import { isAlwaysOptionalStep } from "@/lib/onboarding/reference-verification";
import {
  dayFromDatePriority,
  normalizeWorkflowNodeSettings,
} from "@/lib/onboarding/normalize-workflow-settings";

/** Apply a settings-panel patch and keep `required`, `day`, and `settings` aligned. */
export function applyWorkflowNodeDataPatch(
  data: WorkflowNodeData,
  patch: Partial<WorkflowNodeData>
): WorkflowNodeData {
  const alwaysOptional = isAlwaysOptionalStep({ stepType: data.stepId });
  const required = alwaysOptional ? false : (patch.required ?? data.required);

  let settings = data.settings;
  if (patch.settings) {
    settings = normalizeWorkflowNodeSettings(
      { ...data.settings, ...patch.settings },
      {
        required,
        ...(patch.day !== undefined ? { day: patch.day } : {}),
      }
    );
  } else if (patch.required !== undefined || patch.day !== undefined || alwaysOptional) {
    settings = normalizeWorkflowNodeSettings(data.settings, {
      required,
      ...(patch.day !== undefined ? { day: patch.day } : {}),
    });
  }

  const resolvedDay = dayFromDatePriority(settings.datePriority);

  return {
    ...data,
    ...patch,
    label: patch.label !== undefined ? patch.label : data.label,
    description: patch.description !== undefined ? patch.description : data.description,
    required: alwaysOptional ? false : settings.required,
    day: resolvedDay,
    settings: alwaysOptional ? { ...settings, required: false } : settings,
  };
}
