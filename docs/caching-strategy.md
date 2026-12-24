# Application caching audit and rollout

## Audit before implementation

The application already uses TanStack Query v5 in the root layout, Redis/Upstash
with memory fallback in `lib/cache.ts`, project-prefixed server keys,
`getOrSetCache` request coalescing, Server-Timing instrumentation, staff list
session caches, and detail hover prefetching. No new dependency is needed.

Observed gaps:

- Global query defaults disable focus and reconnect synchronization.
- Dashboard, clients and facilities use component-local fetch effects. Revisiting
  remounts them and repeats requests and initial loading indicators.
- Effective tenant resolution independently fetches the same branding endpoint.
- Server memory has no entry bound. Invalidation can race an in-flight loader,
  allowing its old result to repopulate a deleted entry.
- List and detail caches have different lifecycles. Some legacy query keys are
  not scoped by user; logout and scope changes must purge these too.
- Existing benchmark scripts measure HTTP endpoints, not authenticated browser
  navigation. No production before/after timing is inferred from source review.

## Safety contract

Database authorization runs before server cache access. Browser caches are a UX
optimization, never an authorization decision. Scope includes tenant, user, role
and an access revision; facility restrictions belong in that revision. Never
persist protected query payloads to localStorage or share them over a channel.
Transactions, attendance writes, signing, documents and signed URLs require
explicit endpoint review before enabling any response caching.

Use existing Next Link prefetching and narrowly targeted data prefetching. Never
crawl all protected routes or prefetch reports/documents speculatively.

## Implementation and adoption

`lib/caching/policy.ts` owns the client defaults and resource dependency map.
The existing root QueryClient now retains inactive queries for 15 minutes, uses
a 30-second default freshness window, and refreshes stale queries on focus and
reconnect. Existing hook-specific policies still take precedence.

`ApplicationCacheScope` receives server-validated tenant/user/role/module grants.
Its query keys partition these dimensions; live staff grant revisions reset the
partition and discard previous data/UI state. Missing scope disables protected
reads. Facility-scoped consumers must include their facility restrictions in
`accessRevision`; the facility-manager workspace has deliberately not adopted
this data cache. API authorization still runs on every request.

| Area | Current coverage |
| --- | --- |
| Dashboard overview | Scoped query cache, SWR, visible-tab polling, scroll restoration |
| Clients list/detail | Scoped queries, filters/sort/page state, hover/focus detail and next-page prefetch, targeted mutation invalidation |
| Facilities list/assignments | Scoped queries, selection/filter/view state, scroll restoration, dependent mutation invalidation |
| Worker directory/departments/map search | Scoped queries, filter/sort/pagination state, read-only POST search deduplication, mutation invalidation and scroll restoration |
| Applicants/jobs/worker details | Existing list/detail caches retained; benefit from auth cleanup, no blanket request interception |
| Header/branding/onboarding/settings/communications using TanStack | Root defaults apply; effective tenant lookup now shares the branding request |
| Attendance/timesheets/signing/documents | Existing fresh/transactional paths retained; no new response cache |
| Other component-local fetch pages, reports and portals | Require explicit migration/review; root defaults alone do not cache raw fetch calls |

The audit counted 114 staff page routes and 444 API routes. This change is a
central foundation plus the above integrations, **not a completed per-route
migration** of those routes. No new database indexes were added without query
plans or verified production bottlenecks.

For a new read, use `useApplicationQuery<T>(resource, url)` under a validated
scope. It forwards cancellation to fetch, deduplicates by full scope + URL,
keeps usable data during background refresh failures, hides revoked/deleted
representations on 401/403/404/410, and polls once a minute only in visible tabs.
Use `isLoading` for initial loading and `isFetching` for an optional small refresh
indicator. Do not hide usable data on `isFetching`.

Explicit read-only POST searches may supply the optional `read(signal)` loader;
their key must include every request input. Never put a write into a query loader.
The worker map search previously launched a request in both its submit callback
and a fetch effect. It now updates the search key once; the query owns the request.

After a successful write, await `useInvalidateApplicationResource(resource)()`.
It cancels old reads, invalidates the resource and listed dependencies, refetches
active observers, and tells same-user/same-access tabs to invalidate. The
BroadcastChannel carries only the scope and resource, never query payloads.
An opaque client identifier prevents a tab from handling its own invalidation
again and issuing a duplicate refresh.
Other users' updates arrive through polling/focus; critical transactional views
continue to require fresh server reads. New mutation paths must explicitly call
the invalidator; raw fetch mutations are not intercepted globally.

Existing candidate/job list invalidators now publish a resource event, so their
current mutation callers also invalidate the shared dependencies. Shared
invalidation clears the relevant legacy list/detail entries without publishing
another event, avoiding loops. Candidate KPI mutations and principal job writes
also invalidate the affected tenant's server dashboard caches. Cron-driven and
other uncovered write paths still rely on their existing TTLs until reviewed.

Use `useCachedPageState` for filters, pagination and tabs, and `usePageScroll`
for window scroll restoration once usable data exists. These new caches are
memory-only. The pre-existing staff list sessionStorage cache remains separate.
Auth rejection, remote sign-out, user updates and exiting impersonation now also
clear the QueryClient. Scope changes erase old scoped query/state partitions.

## Server behavior and practical limits

The existing `getOrSetCache` now coalesces the cache lookup and loader into one
in-flight request. Invalidation detaches old flights so a loader that finishes
later cannot repopulate its invalidated entry. Memory fallback is bounded to 500
entries and the existing payload size limit; configured Redis outages cap local
fallback retention at five seconds. Invalid/nonpositive TTLs are rejected.

With Redis available, do not mirror writes in a process-local cache: a mutation
on another replica cannot invalidate that mirror. Existing server TTL buckets
remain unchanged (60-second search, 120-second dashboard, 300-second lists,
900-second tenant config, 3600-second references). Organization mutations clear
the affected tenant's dashboard caches after database success. The dashboard
overview key now includes user and role explicitly.

Coalescing and in-flight fencing are process-local. There is no distributed
lease/fencing guarantee across replicas, and failed Redis invalidations remain
bounded by TTL. Therefore these helpers are unsuitable for access revocation,
balances, assignment availability, signing status or other correctness-critical
transactions without an independent fresh authorization/transaction check.
Do not treat this cache as a distributed lock.

Protected admin/applicant/client portal APIs receive `private, no-store` defaults.
Public branding supports weak ETags and conditional 304 responses. Its errors
are no-store. Validators reduce payload transfer, not authorization or database
work by themselves. CDN behavior and existing Next header precedence require
deployment verification.

## Measurement and verification

`getCacheMetrics()` exposes process-local hit/miss/load/coalesced/error counters
and memory size. `getClientCacheMetrics()` exposes aggregate lookup hit rate,
request count/duration/error count and mean navigation commit time. No payloads,
URLs, tenant IDs or search text are included in these counters. Navigation timing
measures same-origin click/back to pathname commit + animation frame; it does
not claim full data readiness, query-only navigation, or programmatic navigation.
Connect these getters to an authenticated internal metrics sink if aggregation
across workers/tabs is needed. Existing Server-Timing remains in use.
Client request counters cover the shared `fetchQueryJson` transport; raw fetch
and Supabase SDK traffic still require network tracing or endpoint instrumentation.

Regression tests verify concurrent deduplication, cached remounts with no initial
loading state, stale background refresh, scoped invalidation, permission/tenant
changes, revoked responses, state reset on cache clear, server invalidation races,
memory bounds, Redis authority and ETags. A 50-caller burst asserts one cache read
and one loader call. Two observers plus a fresh revisit assert one HTTP request.
These are deterministic request-count checks, not production latency claims.

Validation of the release port against staging `18af64a9e`:

- 194 targeted tests passed across 41 files, including existing cache, security,
  worker, organization and job mutation regressions.
- The cache-hook tests also passed after extending the missing-scope case to
  cover an explicit `refetch()` call. A disabled query cannot bypass the scope
  guard, including when a custom read loader is supplied.
- Full `tsc --noEmit --incremental false` passed in the clean staging worktree.
  The earlier dirty workspace's generated route-validator errors are not part
  of this release branch.
- Server-loaded initial workers and dashboard data are preserved; the existing
  no-duplicate-startup-request regressions passed. Split client components,
  current portal routing, client edit conflict checks and location management
  controls are retained from current staging.
- No dependency manifest, lockfile or database migration changed.

Legacy candidate/job list writes now carry an invalidation generation so late
network results cannot refill cleared entries. Storage failures no longer prevent
in-memory invalidation. Scope refs are synchronized in layout effects so React's
compiler does not have to skip those components for writes during render.

For environment measurements, use the existing `scripts/perf-benchmark.mjs` with
`PERF_CLEAR_CACHE=false` and read-only mode, using dedicated test-user credentials
supplied outside source control. Capture the same tenant, role, data size and
routes before/after. In browser DevTools compare cold navigation, repeated visit,
background refresh, request counts, and Server-Timing. Repeat with two authorized
users, permission removal, tenant switch and logout. No authenticated browser
navigation or database EXPLAIN timings were available in this implementation
session; those measurements remain outstanding.

## Cached sidebar route fallback

The staff loading boundary can render an already visited Clients, Locations or
People directory while the server route is resolving. Each directory registers
its component and exact active read key through `useRememberCachedRoute`;
`CachedRouteContent` reads the existing query entry rather than storing data
again or eagerly importing every page. It preserves the selected query, filters
and pagination through the existing scoped page-state hooks.

Render descriptors live only in the same tab's QueryClient, use the same
tenant/user/role/access revision partition, and are cleared on scope changes and
auth cleanup. An absent exact read, expired data, rejected authorization/not-found
response, unregistered route or missing scope retains the ordinary loading
fallback. Server role routing and API authorization still run. No global RSC
stale period or shared HTTP cache for protected pages is enabled.

This makes cached directory data visible during the route fallback; the normal
server page still takes over when ready. It does not keep every page mounted or
preserve unsaved modal/form drafts across that handoff.

## Shared staff-screen rollout

`withScreenCache` now connects the staff page entry components and shared
pipeline/settings views to the same scope and route fallback. `useScreenState`
retains audited read-model fields and navigation selectors in QueryClient;
read-model entries have active observers while mounted. Filter/search/page/tab
state and scroll positions survive sidebar revisits. Render descriptors contain
the original props and exact route; replay does not recursively re-register its
own renderer. No DOM snapshot, persistent browser storage or second data store
is used.

The legacy-loader adapter `useScreenFetch` caches only successful same-origin
JSON GET responses, deduplicates concurrent reads, and preserves each module's
existing mapping, error handling and real-time subscriptions. A repeat loader
call deliberately refreshes; remounts reuse fresh reads and refresh stale data
while mapped rows remain visible. `useScreenRefresh` refreshes audited loaders
on visible-tab focus, a visible 60-second interval and relevant invalidation.
Existing faster polling is retained. Scheduling/attendance/timesheet transport
reads always revalidate; their cached display is a previous read, never authority
for a transactional decision.

Successful same-origin writes are observed inside `ApplicationCacheScope` and
invalidate the affected resource graph locally and across tabs. Payloads are
neither inspected nor broadcast. The read-only worker-search POST is excluded.
The query generation advances before cancellation, so a mapped result from an
older loader cannot replace a newer edit. Late setters after unmount are ignored.
Rejected reads hide the affected cached screen, and scope/logout cleanup removes
read snapshots, route descriptors, denial and generation records. The database
and server-side authorization remain authoritative.

Coverage includes applicants/job review and pipeline lists, jobs and details,
assignments, attendance, timesheets, managers, interviews, scheduling and time-off
lists, both dashboards and analytics, reports, mail/chat lists, support and
knowledgebase, workflows/templates, legal-document lists and applicable settings
views. Shared components cover route aliases. The original client/location/worker
query integrations continue to use their existing cache hooks.

Security/role/user-management pages, billing, integrations, account security,
signing, compose, credential/compliance submission steps, exports/downloads,
uploads, drafts and non-JSON/external reads retain fresh transport or their
existing dedicated behavior. Unsaved form fields, mutation progress and secrets
are not migrated to shared state. Public/applicant signing flows and platform
God Admin controls are not made into shared staff-data caches. A Settings shell
may be reused while its sensitive child panel validates afresh.

For a new read view, use `useApplicationQuery` and `useCachedPageState` when
possible. Existing loaders can adopt the screen adapter explicitly: identify
read-model fields separately from form drafts and mutation flags, register a
primary loaded field, and wrap the page entry with the correct resource. Add
resource dependencies and keep the server API's authorization and tenant filters.
Do not apply caching by intercepting arbitrary GET traffic globally.
