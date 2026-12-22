"use client";

import { Plus, X } from "lucide-react";
import { FIELD } from "@/app/admin_recruiter/account/components/account-form-fields";

export type LocationDepartmentDraft = {
  name: string;
  positions: string;
};

export function departmentsToDrafts(
  departments: Array<{ name: string; positions: string[] }> | undefined
): LocationDepartmentDraft[] {
  if (!departments?.length) return [{ name: "", positions: "" }];
  return departments.map((department) => ({
    name: department.name,
    positions: department.positions.join(", "),
  }));
}

export function draftsToDepartments(drafts: LocationDepartmentDraft[]) {
  return drafts
    .map((draft) => ({
      name: draft.name.trim(),
      positions: draft.positions.split(",").map((position) => position.trim()).filter(Boolean),
    }))
    .filter((department) => department.name);
}

export default function LocationDepartmentsEditor({
  value,
  onChange,
}: {
  value: LocationDepartmentDraft[];
  onChange: (next: LocationDepartmentDraft[]) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="text-sm font-medium text-[#374151]">Departments and positions</div>
      {value.map((department, index) => (
        <div key={`department-${index}`} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto]">
          <input
            aria-label={`Department ${index + 1}`}
            className={FIELD}
            placeholder="Department"
            value={department.name}
            onChange={(event) => {
              const next = value.map((item, itemIndex) =>
                itemIndex === index ? { ...item, name: event.target.value } : item
              );
              onChange(next);
            }}
          />
          <input
            aria-label={`Positions ${index + 1}`}
            className={FIELD}
            placeholder="Positions, comma separated"
            value={department.positions}
            onChange={(event) => {
              const next = value.map((item, itemIndex) =>
                itemIndex === index ? { ...item, positions: event.target.value } : item
              );
              onChange(next);
            }}
          />
          <button
            type="button"
            aria-label={`Remove department ${index + 1}`}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#64748B] hover:bg-[#F8FAFC]"
            onClick={() => onChange(value.length === 1 ? [{ name: "", positions: "" }] : value.filter((_, itemIndex) => itemIndex !== index))}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="inline-flex items-center gap-1 text-sm font-medium text-(--brand-primary)"
        onClick={() => onChange([...value, { name: "", positions: "" }])}
      >
        <Plus className="h-3.5 w-3.5" />
        Add department
      </button>
    </div>
  );
}
