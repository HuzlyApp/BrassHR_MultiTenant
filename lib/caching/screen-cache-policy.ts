/** Resources used by page caching and successful-write invalidation. */
export function screenResourceForApi(path: string): string | null {
  if (/\/(?:auth|access|session|otp|mfa)(?:\/|$)/.test(path)) return null;
  if (/timesheets/.test(path)) return "timesheets";
  if (/attendance/.test(path)) return "attendance";
  if (/scheduling|worker-requests|shifts|appointments/.test(path))
    return "scheduling";
  if (/employment-workers|\/managers/.test(path)) return "workers";
  if (/assignments/.test(path) && !/facility/.test(path)) return "assignments";
  if (/facility|facilities/.test(path)) return "facilities";
  if (/\/clients(?:\/|$)/.test(path)) return "clients";
  if (
    /job-applications|worker-profile|worker-checklist|worker-notes|\/workers(?:\/|$)|\/candidates(?:\/|$)/.test(
      path,
    )
  )
    return "candidates";
  if (/\/jobs(?:\/|$)/.test(path)) return "jobs";
  if (/reports/.test(path)) return "reports";
  if (/messages|conversations|communications|\/mail(?:\/|$)/.test(path))
    return "communications";
  if (/support-tickets|\/faqs(?:\/|$)/.test(path)) return "support";
  if (/onboarding|workflow/.test(path)) return "workflows";
  if (/templates|legal-documents/.test(path)) return "templates";
  if (/\/admin\//.test(path)) return "settings";
  return null;
}
export function isFreshScreen(route: string): boolean {
  return /\/(?:roles|user-management|integrations|billing|api-keys|account-security|security|signing|compose)(?:\/|\?|$)|\/new\/(?:agreement|authorization|attachments|licenses|skill-assessments|final-approval|checklist)(?:\/|$)/i.test(
    route,
  );
}
function reportRefreshFailure() {
  // The server already committed the write; never encourage a duplicate retry.
  console.warn("[cache] Background refresh failed after a successful write.");
}

/** Observe successful writes only; never cache, transform or inspect their payloads. */
export function observeScreenMutations(
  invalidate: (resource: string, path: string) => Promise<unknown>,
) {
  const original = window.fetch;
  const wrapped: typeof fetch = async (input, init) => {
    const response = await original.call(window, input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(raw, window.location.origin);
    if (
      response.ok &&
      !["GET", "HEAD", "OPTIONS"].includes(method) &&
      url.origin === window.location.origin &&
      url.pathname.startsWith("/api/") &&
      ![
        "/api/search-workers",
        "/api/admin/reports/team-productivity/sessions",
      ].includes(url.pathname)
    ) {
      const resource = screenResourceForApi(url.pathname);
      if (resource) {
        // Start synchronously so generation fences advance before callers can
        // launch new reads. Refetches must not delay or reject the committed write.
        try {
          void invalidate(resource, url.pathname).catch(reportRefreshFailure);
        } catch {
          reportRefreshFailure();
        }
      }
    }
    return response;
  };
  window.fetch = wrapped;
  return () => {
    if (window.fetch === wrapped) window.fetch = original;
  };
}
