"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { recordClientNavigation } from "@/lib/caching/client-metrics";

/** Click/back to route commit + animation frame. Data readiness is measured separately. */
export default function NavigationPerformance() {
  const pathname = usePathname();
  const started = useRef<number | null>(null);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor =
        event.target instanceof Element ? event.target.closest("a") : null;
      if (!anchor || anchor.target || anchor.hasAttribute("download")) return;
      const target = new URL(anchor.href);
      if (
        target.origin === location.origin &&
        target.pathname !== location.pathname
      )
        started.current = performance.now();
    };
    const onBack = () => {
      started.current = performance.now();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onBack);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onBack);
    };
  }, []);
  useEffect(() => {
    const start = started.current;
    started.current = null;
    if (start === null) return;
    const frame = requestAnimationFrame(() =>
      recordClientNavigation(performance.now() - start),
    );
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  return null;
}
