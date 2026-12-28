# Assignments read scheduling follow-up

Base: staging `4b0ec48fff5070a7fd5673438de7e0b909584c5a` (#455, independently verified READY in iad1). Production/test source: `b1867c31`.

The preceding Admin route pass observed a 10,678 ms assignments API response. The list service serialized edition detection before its independent tenant-scoped queries, then waited for the entire query batch before reading shifts, and finally loaded location departments. This change starts edition lookup alongside list reads and starts shifts and location departments as soon as their own source rows arrive. It adds no database queries, caching, schema changes or writes. Existing tenant predicates, query columns/limits/order, missing-column fallbacks, optional-credential handling and edition fallback remain.

Two held-promise regression tests failed before the fix: list reads did not start during edition lookup, and dependent shift/location reads did not start while an unrelated client query was pending. Both pass after the change. Additional cases preserve tenant filters, active-location selection, shift IDs, empty-shift behavior, edition fallback, optional missing credentials and fatal query errors. All 39 focused assignment/facility/edition tests pass. Changed-source lint has zero errors.

Production build and TypeScript passed (425 static pages); the complete suite passed 5,389 tests, zero failures, with 23 live RLS cases gated (891 files). Exact results are recorded in assignments-followup-validation.json. Three fresh authenticated baseline samples on deployed #455 returned HTTP 200 in 3,088 / 3,121 / 2,915 ms, each 14,869 bytes with three assignments and 19 locations. These replace the single earlier 10.7-second observation for before/after comparison. Expired-session HTTP 401 samples are excluded. Live samples are observations rather than stable usability percentiles.

No remaining Supabase policy/index notice is represented as fixed by this scheduling change. The broader role, RLS/lifecycle, mutation and latency acceptance gaps remain recorded in cache-refresh-followup.md and PR #433.

The current source delta review covers all 67 historical tab surfaces: 45 unchanged since #437 and 22 reviewed cache/state/fetch or integration changes. current-tab-delta-review.json records current normalized fingerprints, existing dispositions and per-surface review limits. This source review does not certify positive role scenarios or workflow mutations.


Eleven public cases (jobs, careers alias, published job detail, five legal pages and three error/waitlist surfaces) returned HTTP 200 without page errors or remaining loaders. The job-detail route used its observed public token. The harness now preserves single-item route lists instead of indexing a scalar string; its initial incorrect root-page probe is excluded. Together with existing Admin cases and targeted rechecks, 179 cases map to 126 distinct page routes. current-route-runtime-coverage.json lists every one of the 218 page routes and its observation or remaining fixture/role requirement; all 437 handlers have source dependency inventory, not comprehensive functional certification.
