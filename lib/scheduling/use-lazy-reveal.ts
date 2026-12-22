"use client";

import { useEffect, useRef, useState } from "react";

/** Reveal the next page of week-view rows when the sentinel enters the schedule scroller. */
export function useLazyReveal(total: number, pageSize: number, resetKey: string) {
  const [visibleCount, setVisibleCount] = useState(pageSize);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleCount(pageSize);
  }, [pageSize, resetKey]);

  useEffect(() => {
    if (total <= 0 || visibleCount >= total) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisibleCount(total);
      return;
    }
    const node = sentinelRef.current;
    if (!node) return;
    const root = node.closest(".schedule-calendar-scroll");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((current) => Math.min(total, current + pageSize));
        }
      },
      { root: root instanceof Element ? root : null, rootMargin: "280px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [pageSize, total, visibleCount]);

  return {
    visibleCount: total <= 0 ? 0 : Math.min(Math.max(visibleCount, pageSize), total),
    sentinelRef,
    hasMore: visibleCount < total,
  };
}

export function takeVisibleLocations<T extends { locations: unknown[] }>(groups: T[], limit: number): T[] {
  let remaining = limit;
  const next: T[] = [];
  for (const group of groups) {
    if (remaining <= 0) break;
    const locations = group.locations.slice(0, remaining);
    remaining -= locations.length;
    if (locations.length > 0) next.push({ ...group, locations });
  }
  return next;
}
