> Historical report. See [current audit status](audit-status.md) for current counts, releases and remaining acceptance.

# Remaining performance work: verified staging continuation

Based on staging `54237118a5286a47d8484355930c639093119637`. The isolated release worktree preserves the original checkout's unrelated changes. This report supersedes stale test-failure and route-count statements in the earlier reports; it does not certify the comprehensive audit as complete.

## Implemented behavior

| Surface | Before | Verified result |
|---|---|---|
| Candidate profile | Full applications, files, activity, and resume text on every tab | Explicit Applications, Overview, Documents, and Activity projections; shared application summaries retained for header statistics; independent URL cache entries; obsolete responses ignored; navigation stays visible during tab loading |
| Candidate activity | Calls data and full profile loaded on Inbox/Interview | Direct Calls/Inbox/Interview URLs; call logs only on Calls / Recent Logs; history only on History; cached call-log revisits; mutation invalidation; current actor/detail rendering retained |
| Interview calendar | Candidate view requested Upcoming and Recent together and filtered after retrieval | Selected tab only; worker/legacy-applicant predicates before the 200-record limit; tenant-scoped enrichment; 30-second component-local return-tab cache; cancellation; direct Recent URL; mutation clears both cached tabs |
| Candidate section navigation | Disabled pipeline widgets could request profile, checklist, and workflow phases | Navigation renders without any of those reads; current links, context parameters, and accessibility preserved |
| Worker profile | Core profile waited for overview and employment requests | Core renders independently; optional summary uses a localized loading/error boundary and shared short-lived cache; obsolete results ignored |
| Staff messaging | Worker query started on direct Group/Support URL | Initial URL selects active dataset; Worker query disabled outside Worker; Group/Support abort on navigation; React Query passes its cancellation signal to fetch |
| Facility person | Main Profile read five file tables | Main Profile reads only profile; Resume and Documents request their own file families; every change passes the existing fresh roster authorization; file signing still occurs only after authorized file selection; revocation clears visible data |

Regression tests verify dataset selection, direct URLs, cached interview revisits, stale-response isolation, hidden-widget reads, nonblocking optional requests, and the facility authorization boundary.

## Validation

- Full final suite: **5,208 passed, zero failures, 23 skipped**, with two Vitest workers and no concurrent build. The skipped live adversarial cases require a local/dedicated test Supabase with explicit enablement; they were not represented as executed.
- Final production build passed, including TypeScript and generation of all routes, after the facility projection changes.
- Changed application sources passed ESLint with zero errors; existing unrelated warnings remain. Added facility/messaging sources and audit scripts also passed lint.
- Earlier simultaneous build/test run had two filesystem/PDF initialization timeouts. The source scanner now uses directory entries instead of per-file `stat`, preserving symlink traversal and all assertions/exclusions. The cold PDF extraction test has a 15-second budget. Focused rerun and the subsequent full suite passed.
- Six previously failing fixture files were reconciled with current behavior: UUID validation, facility availability changes, HTTPS provisioning, navigation trail truncation, location-settings persistence, and disabled invalid notification Save controls. Tenant and validation assertions remain.

## Database changes and evidence

Only Supabase staging `qowirmiicsrglehiaoil` changed. Production `avhdoifnsnoeavqxnwwm` was inspected read-only and remains at 842 performance findings.

| Performance advisor | Staging before continuation | After |
|---|---:|---:|
| Unindexed foreign keys | 313 | 287 |
| Unused indexes | 320 | 338 |
| Multiple permissive policies | 142 | 142 |
| Auth absolute allocation | 1 | 1 |
| Auth RLS initplan / duplicate indexes | 0 / 0 | 0 / 0 |
| Total | 776 | 768 |

Migration `20261222161018_audit_foreign_key_indexes.sql` adds 27 focused relationship indexes. All 27 are valid and ready; combined size at verification was 794,624 bytes. Existing covering btree indexes are skipped, including reordered equality keys. One advisor finding already has `(tenant_id,user_id)` coverage and is retained. The unused count rises because newly created indexes need workload observation; reducing a headline warning count is not the acceptance criterion.

A missing-worker lookup in `job_applications` used 25 index buffers before and two after, with estimated cost 49.46 versus 2.53. Individual execution samples were 20.562 ms and 0.079 ms; cache state differs and this is **not** a representative latency percentile or tenant-scoped page benchmark.

Migration `20261222160252_audit_function_search_paths.sql` pins 28 application functions to the empty search path. Catalog comparison verified all 28 bodies unchanged, all 28 remain SECURITY INVOKER, and all 28 have the pinned configuration. Security search-path findings fell from 31 to three. The three pure staff location SQL expressions intentionally remain inlineable, as established in the previous query-plan investigation; setting function configuration can inhibit SQL inlining.

`current-staging-findings.json` records every remaining performance finding: 626 retained with reasons and 142 policy findings requiring verification. Retention is not a claim that no future improvement is possible. Low-footprint/actor foreign keys require workload evidence; zero-scan indexes remain because the statistics horizon is unavailable and constraint/rare-workflow dependencies matter. Auth's fixed allocation remains: a snapshot showed five idle Auth connections, which does not establish saturation or justify a compute-allocation change.

The proposed broad policy consolidation was rejected by automatic approval review because replacing hundreds of policies could change tenant isolation. It was not executed. A complete positive/negative role matrix and reviewable narrow equivalence proof remain prerequisites. No policies were removed or weakened in this continuation.

Rollback SQL and read-only catalog checks are in `rollback-current-continuation.sql` and `supabase/tests/performance_current_continuation.sql`. Application rollback is a revert of this continuation's commit. Avoid running rollback scripts automatically or with CASCADE.

## Query and deployment observations

Fresh staging `staff_application_list_page` samples were 627.519, 217.569, and 210.144 ms; `job_list_application_metrics` samples were 40.358, 52.936, and 34.430 ms. These are post-change samples, not paired proof against the older production 2.03-second mean. See `current-query-plans.json`. Production's data, workload, and migration state differ; its slow query is still open. Earlier cumulative rankings remain in the prior reports, and the latest staging ranking is preserved separately.

The exact ready staging alias was verified against Vercel project `brasshr_development`, staging SHA `54237118a5286a47d8484355930c639093119637`, region `iad1`. `vercel.json` specifies `iad1`; Supabase is in `us-east-1`. No region change was justified. Source inspection found HTTP Supabase clients rather than application-created direct PostgreSQL pools. Per-function execution-region/RTT measurements and administrative connection configuration still need independent verification.

## Coverage and remaining acceptance work

- Current dependency inventory: **217 pages, 417 handlers**, with 2,074 transitively inspected source modules. Query-shape discovery inspected 2,392 table-query chains (649 directly in route handlers); this is heuristic evidence and not a completed manual or security review of each chain.
- Source effects/query behavior were reviewed for the legacy **67 tab files**; current staging extracted some implementations into `JobApplicationsClient.tsx` and `OnboardingFlowsPage.tsx`, which were also inspected. Route wrappers do not prove their imported children are optimized. Remaining broad API projections, client-side list filtering, account overview bundles, and role-specific flows still need runtime/performance follow-up.
- **158 administrator runtime cases** completed: 72 static routes plus 86 concrete dynamic/direct-tab cases. No login redirects or page HTTP failures occurred. A fixture used an application ID on a candidate-ID route and produced a worker-profile 404; this is recorded, not called a product regression, and needs corrected-fixture verification.
- The corrected-fixture retry occurred after the browser session expired and redirected to `/admin`; it does not count as successful authenticated coverage. Raw dependency/query-chain output is retained locally under `output/performance-audit-evidence`; the committed files contain compact manifests and per-source counts, and the scripts regenerate full evidence.
- Runtime logs are baseline evidence against the pre-release staging frontend after the database indexes had already been applied. Hard-navigation completion median was 5,285 ms and p95 5,780 ms, including a bounded network-idle wait. These are **not** time-to-usable metrics. The requested 1–2 second acceptance target has not been established.
- Streaming not-found/role-denial pages can return HTTP 200. The supplied Admin session cannot prove positive Worker, Facility Manager, Client Portal, or God Admin functionality. Existing sessions/accounts for those roles were requested; no password is needed in reports.
- All-route cold/warm usability, search/filter/pagination/export interactions, concurrent multi-tenant benchmarks, positive role coverage, top-ten query optimizations, post-deployment comparisons, and remaining policy equivalence review are still open. Static inventory and passing tests do not close them.

The verified continuation can be merged to staging and PR #433 updated; main must remain unmerged.

## Final integration follow-up

PR #435 merged into staging at `faaa48cd404425ff5d1e43fd93151eac33342d02` under HENERALPEPITO. The exact staging alias became READY at that SHA in `iad1`, deployment `dpl_GVRdrA6ZLvND45iwsHmQHW9XGSDR`; draft PR #433 was updated and remains unmerged.

A real post-deployment Documents check waited for the visible candidate tab navigation and received only the Documents profile projection (HTTP 200; one 2,179.8 ms API sample), rather than treating a partial network-idle sample as readiness. A live Documents → Applications → Documents → Applications interaction observed one request per uncached projection and zero profile requests on the cached return. However, first Applications selection took 4,935 ms and cached return took 2,388 ms: the server navigation itself still added latency.

The follow-up therefore changes only client-owned Candidate/Activity tab query updates to the installed Next.js native History API integration, preserving other query parameters and replacement-history behavior. It also invalidates all Candidate profile projections after document mutations, scopes the calendar tab cache by tenant, and connects that cache to the existing shared account/tenant reset boundary. Regression cases cover reset, tenant change, obsolete transport, mutation ordering, and preserved navigation context.

The complete suite with the cache-context fix passed **5,210 tests, zero failures, 23 skipped** across 865 files. Subsequent final native-history and mutation-invalidation edits passed **33 focused tests** across five suites; two added cases are included in that focused result, not claimed as part of the 5,210 full-run count. Changed follow-up sources pass ESLint with zero errors. The frozen follow-up production build is checked separately before staging merge. These results do not close the remaining full-audit/role-matrix gaps above.

## Latest available-access continuation

See `available-access-results.md`, `current-release-validation.json` and `current-admin-runtime.json` for the next source/route pass, lifecycle-safe optimizations, the 765-finding refresh and current validation. Historical samples above retain their original scope and are not a claim that remaining role, RLS or production-latency acceptance is complete.
