"use client";

import { useEffect, useMemo, useState } from "react";
import type { ServiceAreaAction, PublicServiceAreaDecision } from "@/lib/service-area/types";
import { serviceAreaMessage, staffServiceAreaMessage } from "@/lib/service-area/copy";

type LocationInput = {
  city?: string;
  state?: string;
  postalCode?: string;
  locationType: "onsite" | "hybrid" | "remote";
  relocateToJobSite?: boolean;
  remoteAllowedStates?: string[];
};

export function useServiceAreaPreview(
  location: LocationInput | null,
  action: ServiceAreaAction,
  options?: {
    jobId?: string | null;
    jobToken?: string | null;
    tenantSlug?: string | null;
    publicClient?: boolean;
    enabled?: boolean;
  }
) {
  const [decision, setDecision] = useState<PublicServiceAreaDecision | null>(null);
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const key = useMemo(
    () =>
      JSON.stringify({
        location,
        action,
        jobId: options?.jobId ?? null,
        jobToken: options?.jobToken ?? null,
        tenantSlug: options?.tenantSlug ?? null,
      }),
    [location, action, options?.jobId, options?.jobToken, options?.tenantSlug]
  );

  const shouldCheck = Boolean(
    options?.enabled !== false &&
      location &&
      (location.locationType === "remote" ? true : location.state && location.city)
  );

  useEffect(() => {
    if (!shouldCheck) {
      setDecision(null);
      setCheckedKey(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    // Clear any prior location decision immediately and mark loading before the debounce
    // so the caller doesn't flash a stale "location isn't available yet" warning while typing/switching.
    setDecision(null);
    setLoading(true);
    const timer = window.setTimeout(() => {
      void fetch("/api/service-area/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          public: options?.publicClient ?? (action === "apply" || action === "signup"),
          jobId: options?.jobId ?? undefined,
          jobToken: options?.jobToken ?? undefined,
          tenantSlug: options?.tenantSlug ?? undefined,
          location,
        }),
        signal: controller.signal,
      })
        .then(async (res) => {
          const payload = (await res.json().catch(() => ({}))) as PublicServiceAreaDecision;
          if (!controller.signal.aborted) {
            setDecision(payload);
            setCheckedKey(key);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setDecision(null);
            setCheckedKey(key);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 350);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [key, shouldCheck, options?.publicClient, action, location]);

  const effectiveLoading = loading || (shouldCheck && checkedKey !== key);
  const currentDecision = shouldCheck && checkedKey === key ? decision : null;
  const allowed = currentDecision?.allowed === true;
  const publicClient = options?.publicClient ?? (action === "apply" || action === "signup");
  const message =
    !effectiveLoading && currentDecision && !currentDecision.allowed
      ? (!publicClient ? staffServiceAreaMessage(currentDecision.reasonCode) : null) ||
        serviceAreaMessage(currentDecision.messageKey)
      : null;

  return { decision: currentDecision, loading: effectiveLoading, allowed, message };
}
