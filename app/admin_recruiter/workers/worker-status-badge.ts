import type { CSSProperties } from "react";

/** Figma Success/400 — fixed teal; do not use remapped brand utilities. */
export const WORKER_STATUS_SUCCESS_400 = "#14B8A6";
const WORKER_STATUS_INACTIVE = "#94A3B8";

export function workerStatusBadgeStyle(status: string | null | undefined): CSSProperties {
  const statusLower = (status || "").toLowerCase();
  const isInactive = statusLower === "inactive" || statusLower === "terminated";
  return {
    backgroundColor: isInactive ? WORKER_STATUS_INACTIVE : WORKER_STATUS_SUCCESS_400,
    color: "#FFFFFF",
  };
}

export function workerStatusBadgeClassName(size: "table" | "card" = "table"): string {
  return size === "card"
    ? "inline-flex items-center justify-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap"
    : "inline-flex items-center justify-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
}
