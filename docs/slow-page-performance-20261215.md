# Other slow pages — December 15, 2026

Source: [QA Performance tab](https://docs.google.com/spreadsheets/d/1nEj2t_e_IApcvw0q7_SKGUs2Xl_kNi8GveVrBU4_qq8/edit#gid=1736839310), read December 15, 2026. Measurements below are historical QA evidence; they are not current timings for this checkout.

| Area | Spreadsheet evidence | Change |
| --- | --- | --- |
| Public apply transitions | Row 40, BUG-476: approximately 10–15 seconds in R8, not a strict three-pass timing; not retimed in R10 | On a configuration cache miss, fetch the tenant version and active configuration concurrently, then fetch documents and assessments concurrently. Skip question reads when no assessments exist. This also benefits other callers of the shared onboarding configuration loader. |
| Resume upload API | Row 39, BUG-509: R10 average 5.256 seconds, minimum 4.102, maximum 5.956; yellow | Latest development already contains preflight validation, a short AI budget and accepted-response handling. Those newer fixes are preserved; the earlier local lookup change is superseded and excluded from this release. |
| Timesheets | Row 24: R8 single observation of an approximately 20-second stall followed by ERR_TIMED_OUT; not a three-pass timing and not retimed in R10 | Load at most two 100-ID metadata chunks per table concurrently, preserving merge order and the shared 15-second request deadline. This reduces lookup rounds for large weeks; it does not establish the cause of the historical timeout. |

No schema, cache lifetime or workflow write sequencing changes were made. Existing tenant filters, worker-facing assessment filters, configuration seeding and failure handling remain. Timesheet entry pagination still completes before metadata lookup; totals and approval identities are retained. Four metadata tables may each have up to two chunks in flight, for a maximum of eight concurrent lookup requests per timesheet load.

Validation on the isolated development release: 45 tests passed across nine suites, covering configuration, job workflows, progress, timesheets, candidate resume metadata, staff roles, user-management authorization, and the existing inbound resume budget. Pending-request tests prove independent reads overlap, preserve merged metadata, enforce tenant scope, skip empty assessment queries, bound concurrency and share cancellation.

Retest the same actions in a signed-in browser or authenticated API client for three passes, recording average/minimum/maximum and successful outcomes. Configuration changes matter on a cache miss; timesheet chunking matters above 100 unique lookup IDs. No live latency improvement, resolution of BUG-476/509/086, or new performance color is claimed. Spreadsheet measurements and statuses were left unchanged. Branch publication is recorded separately in the release notes.
