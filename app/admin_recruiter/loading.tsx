"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { CachedRouteContent } from "@/lib/caching/cached-route";

export default function AdminRecruiterLoading() {
  const pathname = usePathname();
  const search = useSearchParams()?.toString();
  return (
    <CachedRouteContent
      route={`${pathname}${search ? `?${search}` : ""}`}
      fallback={
        <div
          className="flex-1 px-4 py-6 sm:px-6"
          aria-busy="true"
          aria-live="polite"
        >
          <span className="sr-only">Loading page</span>
          <div className="h-8 w-48 rounded bg-white motion-safe:animate-pulse" />
          <div className="mt-4 h-40 rounded-lg bg-white motion-safe:animate-pulse" />
          <div className="mt-4 h-24 rounded-lg bg-white motion-safe:animate-pulse" />
        </div>
      }
    />
  );
}
