import type { TenantCategory } from "@/lib/tenant/tenant-category";

function titleCasePlan(plan: string): string {
  const trimmed = plan.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

export function formatSubscriptionPlanLabel(
  plan: string | null | undefined,
  edition: TenantCategory | string | null | undefined
): string {
  const planPart = plan?.trim() ? titleCasePlan(plan) : "Plan not set";
  const editionPart = typeof edition === "string" ? edition.trim() : "";
  if (!editionPart) return planPart;
  return `${planPart} · ${editionPart} edition`;
}