"use client";

import {
  Children,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

type MobileCollapsibleMetricsProps = {
  children: ReactNode;
  /** Extra content revealed with the same View more control (e.g. status KPI rows). */
  expandedContent?: ReactNode;
  /** Grid/layout classes for the metrics row (desktop unchanged). */
  className?: string;
  /** Optional aria label for the region. */
  "aria-label"?: string;
};

/**
 * Summary metric cards + optional expanded content behind View more / View less.
 *
 * - Mobile (&lt; sm): first card only; View more reveals remaining cards + expandedContent.
 * - Desktop (sm+): all summary cards always visible; when expandedContent is set,
 *   it stays collapsed until View more (same single control — no duplicate buttons).
 */
export function MobileCollapsibleMetrics({
  children,
  expandedContent = null,
  className,
  "aria-label": ariaLabel = "Summary metrics",
}: MobileCollapsibleMetricsProps) {
  const [expanded, setExpanded] = useState(false);
  const items = Children.toArray(children).filter(Boolean) as ReactElement[];
  const hasExtra = expandedContent != null && expandedContent !== false;
  const canCollapseMobile = items.length > 1 || hasExtra;
  const canCollapseDesktop = hasExtra;
  const canCollapse = canCollapseMobile || canCollapseDesktop;

  return (
    <div className="flex w-full min-w-0 flex-col gap-3" aria-label={ariaLabel}>
      <div className={className}>
        {items.map((child, index) => (
          <div
            key={child.key ?? index}
            className={
              index === 0 || expanded || !canCollapseMobile
                ? "min-w-0"
                : "min-w-0 max-sm:hidden"
            }
          >
            {child}
          </div>
        ))}
      </div>

      {hasExtra ? (
        <div className={expanded ? "min-w-0" : "hidden"}>{expandedContent}</div>
      ) : null}

      {canCollapse ? (
        <div
          className={`flex justify-end ${canCollapseDesktop ? "" : "sm:hidden"}`}
        >
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="inline-flex items-center gap-1 text-sm font-semibold text-[color:var(--brand-primary)] transition hover:brightness-95"
            aria-expanded={expanded}
          >
            {expanded ? "View less" : "View more"}
            {expanded ? (
              <ChevronUp className="size-4 shrink-0" aria-hidden />
            ) : (
              <ChevronDown className="size-4 shrink-0" aria-hidden />
            )}
          </button>
        </div>
      ) : null}
    </div>
  );
}
