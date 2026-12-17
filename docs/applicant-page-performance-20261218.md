# Applicant page performance — December 18, 2026

Scope: recruiter Applicants (`/admin_recruiter/applications`), its paginated API and metric cards.

## Findings

- The largest tenant has 35,960 application rows. The list already uses server pagination; returning every applicant was not the primary table-loading problem.
- Metrics ran `staff_application_list_page` again merely to obtain its total. Supabase query statistics showed 441 calls averaging 2,992 ms, with a 7,932 ms maximum. The normal list query had 180 calls averaging 710 ms, with a 7,918 ms maximum. These are historical database execution statistics, not browser timings.
- A fresh `EXPLAIN (ANALYZE, BUFFERS)` of the default list SQL measured 2,454 ms, with temporary-file reads from materializing and sorting tenant-wide data.
- Metrics also downloaded application/worker rows and counted in JavaScript. That unpaginated REST read could stop at Supabase's row limit, undercounting timeframes and status categories.
- The job dropdown called the full jobs dashboard API, including its application metrics and candidate counts, although a lightweight reference endpoint already existed.
- Hydrated page details waited for history, recruiter information and requirement counts sequentially. Loading status options also restarted an otherwise identical list request. Client-only owner/client filter changes could restart the server query unnecessarily.
- Recent Postgres timeout events were present. Logs alone do not identify every timed-out statement as this page.

## Changes

- Added `staff_application_metrics`, a stable security-invoker function callable only by `service_role`. The API still authenticates staff and resolves the tenant on the server. Every tenant relation is scoped explicitly.
- Aggregate all six timeframes in Postgres. Group category timestamps once per person, avoiding repeated DISTINCT sorts and eliminating the REST row limit and applicant-record transfer.
- Preserve the cards' existing email / phone-and-name identity rules and the All tab's separate list identity, representative selection, conversion exclusion and archived-applicant rule. The all-time total continues to match the default list; other cards retain their existing category semantics.
- Use `/api/admin/jobs?fields=reference` for job options, load independent page decorations concurrently, and make list fetching depend on resolved request values. Role filtering now also updates when job options arrive.
- Added API regression coverage for authentication, server tenant scope, job validation, aggregate failures and results above the REST row cap; added a pending-promise test proving details load concurrently while retaining tenant filters.

No table normalization or extra indexes were justified by this investigation. The relevant join/filter indexes already exist; the avoidable work came from duplicated aggregation and request sequencing.

## Verification and limits

- 16 tests passed across the focused applicant API, list loader and list-query suites.
- Changed-source ESLint completed with zero errors; existing applicant page and jobs service warnings remain. The existing source-only TypeScript check (`output/qa/bugs-performance-tsconfig.json`) passed. The broad default check was stopped because it also traverses generated artifacts.
- Applied `applicant_page_performance` to the configured BrassHR Supabase project. Verified the function is not security-definer, denies anon/authenticated execution, grants service-role execution, and has no new security-advisor finding.
- Live totals matched the existing list for all three populated tenants and six job scopes. An empty tenant returned all six zeroed timeframes. Read-only fixtures covered duplicate applications, category-specific date windows, archived representatives, converted workers, withdrawals and phone/name identities.
- The final aggregate SQL measured 1,376 ms in an expanded execution-plan check; the deployed function measured 774 ms. These are individual database measurements with different planning/cache conditions, not a controlled browser speedup. An earlier 517 ms prototype did not yet preserve the archived representative rule and is not the final result.
- The default table query still performs tenant-wide identity grouping and facet aggregation. This change removes its duplicate execution by metrics, but does not eliminate that remaining cost.
- Application changes are local and require the normal deployment. End-to-end signed-in page loading was not timed in a browser.

## Staging release adaptation

The current staging branch already includes server-rendered initial applicant rows, debounced search, resolved status dependencies and parallel detail loading. Those newer implementations were retained. The remaining changes are the database metrics aggregate, lightweight job references and request dependencies based on the resolved role job.

Staging metrics use the newest application per email/worker/application identity, excluding converted candidates and archived/withdrawn representatives. A follow-up migration preserves those semantics rather than restoring the earlier checkout's category-across-all-applications behavior. The All-tab total still uses the list's analyzed-first representative. Read-only fixtures verified the distinction; the adapted SQL measured 683 ms on the largest tenant.

Staging-focused validation: 11 tests passed, including server-seed preservation and concurrent details. Lint completed with no errors and existing warnings. Browser verification and deployment results are recorded separately after release.