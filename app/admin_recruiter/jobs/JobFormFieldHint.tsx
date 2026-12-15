"use client";

import type { ReactNode } from "react";
import { HelpCircle } from "lucide-react";

/** SMB job form: where an admin adds Department / Location options (shown on hover or focus). */
export const SMB_DEPARTMENT_HINT =
  "Optional. An admin can add departments in Settings > Departments, and professions in Settings > Professions.";
export const SMB_LOCATION_HINT =
  "Optional. An admin can add locations from Work Sites in the left menu. The job's city comes from the chosen location, or from your company address when none is chosen.";

/**
 * Wraps a form field so hovering it, or focusing its control, shows a short hint above it.
 * The help icon next to the label marks that a hint is available.
 */
export function JobFormFieldHint({
  id,
  hint,
  label,
  children,
}: {
  id: string;
  hint: string;
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="group relative">
      <div className="flex items-center gap-1">
        {label}
        <HelpCircle className="mb-1.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]" strokeWidth={2} aria-hidden="true" />
      </div>
      <div
        id={id}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-20 mb-1 hidden w-72 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs leading-5 text-[#475569] shadow-lg group-focus-within:block group-hover:block"
      >
        {hint}
      </div>
      {children}
    </div>
  );
}
