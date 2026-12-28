# BrassHR performance audit status

This is the current entry point. The comprehensive audit is **open**. Earlier reports preserve historical measurements; their counts and test totals are not current results.

## Verified releases and checks

PR #455 is merged into staging as `4b0ec48fff5070a7fd5673438de7e0b909584c5a`. Vercel independently confirmed this exact commit READY in `iad1`. Its source passed 5,385 tests with zero failures and 23 explicitly gated live RLS cases. Build and TypeScript passed.

PR #456 addresses the Assignments read waterfall. Its production build and TypeScript passed (425 static pages), changed-source lint has zero errors, and all 39 focused tests pass. The full suite passed 5,389 tests, zero failures, with 23 live RLS cases gated (891 files). Draft main-promotion PR #433 remains unmerged.

## Coverage and evidence

- [All 218 page routes](current-route-runtime-coverage.json): 179 browser cases map to 126 distinct page routes, including 159 Admin cases, nine targeted rechecks and 11 public cases. Every route has an observation or an explicit remaining fixture/role requirement. HTTP 200 alone is not a functional pass.
- [All 67 historical tab surfaces](current-tab-delta-review.json): 45 unchanged and 22 reviewed for source changes since #437. Current normalized fingerprints and existing limitations are recorded. This does not certify all interactions, transitive dependencies or other roles.
- [437 API handlers and page dependencies](current-route-source-evidence.json): source dependency inventory, supplemented by [query-shape evidence](current-query-shapes.json). These heuristics do not constitute a manual security proof for every handler.
- [Runtime observations](cache-followup-runtime.json), [public/assignment samples](assignments-followup-runtime.json), [cache validation](cache-followup-validation.json), and [previous verified implementations](continuation-results.md).

## Root causes and measured outcomes

| Page/Tab | Before | After | Requests Before | Requests After | Improvement | Status |
|---|---|---|---|---|---|---|
| Compact Candidate header | 1,474-byte payload; signed resume returned | 736 bytes; no signed resume in three samples | Not a paired count | No requirement/resume reads or signing in header implementation | About 50% smaller payload | Deployed; latency target unproven |
| Candidate applications projection | 10,919-byte full Candidate sample | 1,953-byte applications sample | Not a paired count | Projection-specific read | About 82% smaller payload | Deployed; API samples remain around 2-4 seconds |
| Successful saves | Committed response waited for dependent cache refetch; refresh failure could reject save | Invalidation starts immediately; background failure handled separately | Existing write and refresh | Same | Removes proven blocking/rejection behavior | #455 deployed; stalled/rejected/throwing regression tests pass |
| Assignments | Edition, main query batch, shifts and location departments serialized | Independent reads overlap; dependencies start when their inputs arrive | Existing tenant-scoped reads | Same reads | Proven waits removed; live comparison pending | #456 verified; deployment comparison pending |
| Static Notes/Resume shells | Final path segment treated as Candidate ID | Zero worker-profile requests | Unnecessary profile request | Zero profile requests in rechecks | Removes erroneous lookup | Deployed; legacy placeholder UI remains |

Assignments pre-change samples on #455: 3,088 / 3,121 / 2,915 ms, HTTP 200, 14,869 bytes, three assignments and 19 locations. Expired-session 401s and a discarded incorrect-path harness probe are excluded. Sparse samples and mixed diagnostic navigation waits are not usability p95 measurements.

## Supabase findings and query evidence

| Performance finding | Historical production | Current staging | Latest production observation |
|---|---:|---:|---:|
| FK index notices | 286 | 309 | 290 |
| Auth initplan notices | 48 | 0 | 48 |
| Multiple permissive policies | 133 | 154 | 133 |
| Unused indexes | 368 | 348 | 341 |
| Duplicate indexes | 6 | 0 | 6 |
| Auth allocation | 1 | 1 | 1 |
| Total | 842 | 812 | 819 |

These are different snapshots and scopes; changes cannot all be attributed to this audit. [Every staging notice](current-staging-findings.json) has a fixed/retained/investigation disposition. Small FK tables, unknown index statistics horizons and deadline-sensitive policy helpers do not justify blanket index/policy removal. [Twelve new policy overlaps](current-new-policy-review.json) require role and expiry-boundary proof. Broad consolidation was rejected by automatic approval review over tenant-isolation risk and was not applied.

Earlier staging-only migrations include 27 focused relationship indexes, 28 unchanged SECURITY INVOKER search-path pins, auth.uid initplans and verified duplicate-index removal. #455/#456 apply no DDL. No production database changes were made in these follow-ups. Preserve the adjacent rollback SQL as reviewed migration-specific material; never run it indiscriminately.

[Ranked cumulative queries](current-query-ranking-refresh.json) and [the representative inner SELECT plan](current-inner-list-plan.json) distinguish application reads from administrative and infrastructure work. The staging inner read took 156.246 ms execution and 22.764 ms planning for a 2,595-row base with no temporary spill. This is not a paired production comparison. The original production 2.03-second query and top-ten production improvement claims remain unproven.

## Regions, connections and branch health

Supabase branch listing confirms production and staging in `us-east-1`; the deployed staging application is in `iad1`. No region change was justified. Application database clients use Supabase's HTTP Data API; no replacement direct PostgreSQL pool was introduced. Per-function execution-region/RTT measurements and administrative connection settings remain unverified.

Staging reports database `ACTIVE_HEALTHY` but branch `MIGRATIONS_FAILED`; its applied history lists 554 migrations through `20261228141946`. No branch reset or migration-history repair was attempted.

## Remaining acceptance and rollback

Completion still requires positive Worker/Client Portal/Facility Manager/God Admin scenarios, isolated live RLS/lifecycle fixtures, remaining policy equivalence/expiry checks, representative slow-query remediation, route mutation coverage, tenant/concurrent workloads, and comparable cold/warm median/p95 usability measurements. The local Docker Linux engine is unavailable, so 23 live RLS cases are gated. Existing Admin access does not establish these other roles. The 1-2 second all-route target is not met by the evidence.

Application rollback is a revert of the relevant release commit. The Assignments change affects read scheduling only, and the cache fix affects post-write refresh observation; neither needs a database rollback. Main and production database rollout remain separate from the authorized staging merges.
