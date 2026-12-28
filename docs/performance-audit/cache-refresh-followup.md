# Cache refresh follow-up

Current base: staging `80c515e94a22afd6f3ab23e1d2b693284c0b3603` (includes PR #454).

Successful writes previously awaited every dependent cache refetch in the global mutation observer. A stalled refetch delayed delivery of the already committed response; a rejected refetch incorrectly rejected the successful save. The observer now starts invalidation immediately, preserving synchronous generation fences, and handles background refresh failure independently. It never retries or alters the write, response payload, authorization or database policy.

The three new regression cases reproduced the blocking/rejection behavior before the fix. All 51 focused cache tests pass after it, including tenant/access partitioning, mutation invalidation and stale-response fences. Changed-source lint has zero errors. The full pre-#454 staging run with this fix passed 5,378 tests, zero failed, with 23 live RLS cases gated; this is historical evidence, not the result for the newer base. Final base validation is recorded separately.

The deployed #437 compact header was verified returning HTTP 200, 736 bytes and no signed resume in three samples. The applications projection was 1,953 bytes versus 10,919 for the full Candidate payload. Individual API requests still took about 2-4 seconds; there is no claim of all-route latency acceptance.

Current source inventory: 218 pages, 437 route handlers, 2,131 transitive modules and 2,599 table-query chains. Discovery is heuristic and does not certify authorization or each interaction. Twenty-two files in the historical 67-tab manifest changed with subsequent releases; historical fingerprints must not be mistaken for current certification. New schedule/portal surfaces expand the original scope.

A 159-case Admin route/direct-tab pass completed with no login redirects. Six visible-loading cases and one navigation timeout were selected for longer rechecks; their final dispositions are recorded in the runtime evidence. The nine portal routes unavailable to this Admin are not positive portal-role tests. The Post-Hire lock remains intact.

Staging currently reports 812 performance findings: 309 missing-FK-index notices, 348 unused-index notices, 154 multiple-policy notices and one Auth allocation notice. Every current notice is reconciled in current-staging-findings.json. Catalog inspection matched all 309 FK constraints; the 22 added FK notices were on tables at most 1 MiB, without demonstrated slow-join evidence. Index observations use an unknown statistics horizon (stats_reset null), so no blanket drops were justified. Twelve new identical SELECT/ALL policy predicates depend on a helper containing clock_timestamp-based access expiry; text equality is insufficient to remove evaluations without deadline/role checks. See current-new-policy-review.json. No schema/policy changes were applied in this follow-up.

The latest production observation was 819 findings (290 FK, 48 auth-initplan, 341 unused, 133 policy-overlap, six duplicate-index, one Auth allocation). This differs from the historical 842 snapshot due to external activity; no production database changes were made here. Supabase production was independently confirmed healthy in us-east-1; the branch project metadata lookup returned Not Found even though branch advisor/SQL access worked, so branch region metadata was not independently reconfirmed.

Remaining acceptance: live positive role scenarios, dedicated RLS/lifecycle fixtures, policy-equivalence and expiry tests, representative top-query remediation, all-route mutation coverage, concurrent tenant measurements and stable usability percentiles. Docker's local Linux engine remains unavailable. The comprehensive audit remains open.

All nine targeted rechecks completed against the #454 deployment with no login redirects, navigation errors or remaining visible loaders. Static Notes/Resume shells issued zero worker-profile requests. This verifies route matching, not the completeness of their legacy placeholder UI. Current staging deployment was confirmed READY at 80c515e9 in iad1. Runtime evidence is in cache-followup-runtime.json.
