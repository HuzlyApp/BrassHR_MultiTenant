"use client";

import { useContext, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApplicationScopeContext } from "./application-query";
import { scopeKey } from "./policy";

/** Restore only once usable rows exist, so a loading skeleton cannot clamp scroll. */
export function usePageScroll(ready: boolean) {
  const client = useQueryClient();
  const scope = useContext(ApplicationScopeContext);
  useEffect(() => {
    if (!scope || !ready) return;
    const key = [
      "page-scroll",
      scopeKey(scope),
      window.location.pathname,
      window.location.search,
    ];
    const saved = client.getQueryData<{ x: number; y: number }>(key);
    const frame = requestAnimationFrame(() => {
      if (saved) window.scrollTo(saved.x, saved.y);
    });
    const save = () =>
      client.setQueryData(key, { x: window.scrollX, y: window.scrollY });
    window.addEventListener("scroll", save, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", save);
    };
  }, [client, scope, ready]);
}
