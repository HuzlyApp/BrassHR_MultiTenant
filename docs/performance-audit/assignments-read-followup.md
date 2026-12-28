# Assignments read scheduling follow-up

Base: staging `4b0ec48fff5070a7fd5673438de7e0b909584c5a` (#455, independently verified READY in iad1). Production/test source: `b1867c31`.

The preceding Admin route pass observed a 10,678 ms assignments API response. The list service serialized edition detection before its independent tenant-scoped queries, then waited for the entire query batch before reading shifts, and finally loaded location departments. This change starts edition lookup alongside list reads and starts shifts and location departments as soon as their own source rows arrive. It adds no database queries, caching, schema changes or writes. Existing tenant predicates, query columns/limits/order, missing-column fallbacks, optional-credential handling and edition fallback remain.

Two held-promise regression tests failed before the fix: list reads did not start during edition lookup, and dependent shift/location reads did not start while an unrelated client query was pending. Both pass after the change. Additional cases preserve tenant filters, active-location selection, shift IDs, empty-shift behavior, edition fallback, optional missing credentials and fatal query errors. All 39 focused assignment/facility/edition tests pass. Changed-source lint has zero errors.

The complete suite and production build/TypeScript are running on this source. The release must remain draft until they pass. Live before/after samples are observations rather than stable usability percentiles; expired-session HTTP 401 samples are excluded.

No remaining Supabase policy/index notice is represented as fixed by this scheduling change. The broader role, RLS/lifecycle, mutation and latency acceptance gaps remain recorded in cache-refresh-followup.md and PR #433.
