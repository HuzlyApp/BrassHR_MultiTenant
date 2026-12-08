import type { ReactNode } from "react";
import { Building2 } from "lucide-react";

export default function FacilityCard({ facility, selected, disabled, onClick, children }: {
  facility: { name: string; address: string | null }; selected: boolean; disabled?: boolean;
  onClick: () => void; children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`h-auto w-full rounded-xl border p-3.5 text-left transition sm:p-4 ${
        selected
          ? "border-(--brand-primary) bg-[#F0FDFA] shadow-[0_0_0_1px_var(--brand-primary)]"
          : "border-[#E5E7EB] bg-white hover:border-[#CBD5E1] hover:bg-[#FAFAFA]"
      }`}
                  >
      <div className="mb-3 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F2F4F7] text-(--brand-primary)">
          <Building2 className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold break-words text-[#111827]">{facility.name}</div>
          <div className="mt-1 text-sm leading-snug break-words text-[#6B7280]">
            {facility.address || "No address on file"}
          </div>
        </div>
      </div>
      <div className="flex flex-col items-start gap-2 text-xs text-[#64748B] sm:flex-row sm:flex-wrap sm:items-center">
        {children}
      </div>
    </button>
  );
}
