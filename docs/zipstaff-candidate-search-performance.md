# Zipstaff candidate search investigation

The failing action was searching for `venkata rao` at `zipstaff.brasshr.com/admin_recruiter/applications`.

## Evidence

Read-only production diagnostics on December 15, 2026 UTC confirmed statement timeouts inside `staff_application_list_page`. Some log contexts identified `staff_search_norm` as the interrupted operation. Successful PostgREST list calls in query statistics reached about 7.8 seconds; the authenticator role has an eight-second statement timeout. The browser also has a separate 15-second deadline for the entire API request.

The inner execution plan built 35,178 scope rows, filtered them to seven matching applications, then deduplicated to one person. It normalized every row's combined name/contact/job/location text with two regex replacements through a SQL function. The materialized scope also spilled to disk (1,753 temporary blocks written and 10,518 read).

## Change

The new migration normalizes only the supplied search string, once. Because the normalizer retains only alphanumeric characters and collapses separators to a single space, replacing each normalized space with `[^[:alnum:]]+` gives an equivalent literal substring pattern over the lowercased document. User punctuation cannot become regex operators. The existing digit-only phone fallback, filters, tenant scope, applicant deduplication, ordering, counts, and permissions remain in the function.

The page displays a load failure with a retry action and suppresses the no-matches state on failure. Existing request timing infrastructure now separates list query, hydration, and row details. Main already debounces candidate-name input; this change retains it.

## Measurements

Three paired `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` executions against the same live Zipstaff data, alternating before/after order:

| Variant | Pass 1 | Pass 2 | Pass 3 | Average |
| --- | ---: | ---: | ---: | ---: |
| Existing query | 3702.305 ms | 3976.156 ms | 3617.680 ms | 3765.380 ms |
| Revised query | 2318.613 ms | 2249.690 ms | 2394.712 ms | 2321.005 ms |

Database execution time decreased by 38.4%. A read-only comparison of the revised inner query with the installed function returned identical full JSON, including IDs, ordering, applied-job counts, buckets, and metadata. The proposed function was not installed on production for this comparison.

The temporary disk spill remains. These are database timings, not authenticated browser or end-to-end API timings; production timeout resolution still requires a retest after rollout.

## Validation and rollout

The actual migration compiled and `supabase/tests/staff_candidate_search.sql` passed in a disposable PGlite/Postgres 19 runtime with minimal fixture tables. The tests cover 255 document/query combinations, punctuation and case, regex metacharacters, Unicode, digit-only phone fallback, job/location search, applicant-profile fallback, conversion exclusion, tenant isolation, deduplication, applied-job counts, pagination, and no matches. Read-only parity and timing checks ran on the production Postgres 17 database.

Fifteen focused Vitest tests passed; changed TypeScript files passed ESLint with existing warnings. Apply the new migration through the normal database release process and deploy the application changes, then retest the reported search and monitor `applicants-list-query`, `applicants-hydrate`, and `applicants-details` timings. No production schema or data was changed during this investigation.
