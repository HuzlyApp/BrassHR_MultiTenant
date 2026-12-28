> Historical report. See [current audit status](audit-status.md) for current counts, releases and remaining acceptance.

# Available-access audit continuation

This pass completes the available Admin route inspection and records a current disposition for each of the 67 tab source surfaces. It does not certify every role, workflow mutation, route-handler authorization boundary, or the 1-2 second usability target.

## Verified implementation scope

- The existing worker `view=header` response no longer queries worker requirements, looks up application/legacy resumes, synchronizes a resume, or signs a resume URL. Worker authorization and tenant filters execute first. Header/resume worker reads now select their required columns; the default full view remains available.
- The two applications-only consumers request `view=applications`. Hover prefetch warms the same applications projection used by the default Candidate tab. The existing cache reset and invalidation behavior is preserved.
- Chat profile requests abort when the selected candidate changes or the component unmounts; late responses cannot replace the current candidate. The existing profile endpoint contract is retained.
- Static `/new/profile/notes` and `/new/profile/resume` shells are excluded from candidate-detail ID matching. Previously, the persistent header treated their final path segment as a candidate ID and rendered Candidate not found after an unnecessary API request. Valid candidate and nested profile routes retain their existing parsing.
- The security scanner uses bounded concurrent file reads, with the same exclusions, symbolic-link traversal and exposure assertions. This addresses a full-suite cold-filesystem timeout without omitting files.
- Local Supabase SMTP configuration uses the documented `local_smtp` section. CLI 3.8.0 now loads the configuration; the local test stack remains blocked by Docker's Linux-engine API returning 500. The Docker Desktop instance started for the attempt was stopped afterward. No hosted test fixtures were written.

Full-profile GETs can promote lifecycle status. Those callers were retained rather than silently removing that business behavior through a narrower read. Splitting the persistent header, review profile, facility roster and account overview still needs isolated workflow regression evidence.

## Coverage and runtime evidence

- Source inventory: 217 pages, 417 route handlers, 2,074 transitive modules and 2,392 table-query chains. These are dependency/query-shape evidence, not a completed manual security proof of each handler. Conditional wildcard selections remain visible in the audit heuristic (33 handler chains).
- All 67 legacy tab surfaces have explicit dispositions, current effects/requests and source fingerprints in `current-tab-source-evidence.json`.
- The deployed baseline at `8f6a77de30252c69b5c6ac2ff850175985495ce6` was visited through 158 Admin route/direct-tab fixtures. No initial login redirects or uncaught page errors were observed. Nine Client Portal routes returned Page not found to this Admin session and are not positive portal-role tests.
- All 28 routes initially observed loading were rechecked with visible-content waits. Ten rechecks invalidated by session expiry were discarded and repeated after OTP sign-in. No visible loaders remained at the end of the valid rechecks. The Post-Hire phase request returned its expected 403 for this candidate and redirected to Pre-Hire; the lock was preserved.
- The two static profile shells initially failed because of the route-matching bug fixed in this release. Their deployed fix must be verified against the release SHA.
- `current-admin-runtime.json` preserves responses, API status/timing and pending-request evidence. Its mixed diagnostic wait settings are not a comparable before/after time-to-usable benchmark. A page-level HTTP 200 alone is not a functional pass.

## Database findings and measurements

The latest staging performance snapshot contains **765** findings: 287 missing-FK-index notices, 335 unused-index notices, 142 overlapping-policy notices and one Auth allocation notice. Every remaining item is reconciled with its existing per-finding disposition in `current-staging-findings.json`: 623 retained with reasons and 142 requiring policy verification.

Three formerly unused indexes are now observed in use: `worker_phone_ilike_trgm_idx`, `agreements_tenant_user_idx` and `audit_fk_job_requisitions_f2d9d8d482`. This is additional evidence against indiscriminately dropping zero-scan indexes when the statistics horizon is unknown. The 287 remaining FK notices retain their workload/size/composite-coverage explanations. No schema, policy, privilege, Auth allocation or production database changes were made in this continuation.

Production still reports the original **842** findings; staging application merges do not apply its migrations. The previously rejected broad policy rewrite was not attempted again. Automatic approval review rejected that rewrite because replacing hundreds of RLS policies could change tenant isolation. Narrow policy changes still need positive and negative role evidence.

`current-query-ranking-refresh.json` ranks actual cumulative statements by total execution time, retaining database role, frequency, rows, shared reads and temporary-block usage. Administrative catalog work, the high-frequency authorization guard and notification writes are distinguished from interactive application reads. Live writers were not executed with EXPLAIN ANALYZE.

`current-inner-list-plan.json` contains the actual inner SELECT plan for the application-list function, with representative default tenant/sort/page parameters. This staging sample used 156.246 ms execution and 22.764 ms planning for a 2,595-row base, without temporary disk spill. Small table scans took fractions of a millisecond; no new index was justified by these scans. The route uses its existing authenticated and tenant-validated service-role client; this plan is not a positive RLS role test. Production's older 2.03-second mean is not directly comparable, and a paired production improvement is not claimed.

Sanitized API baseline measurements are recorded separately. In three same-session samples, the applications projection returned 1,953 bytes versus 10,919 bytes for the full Candidate payload (about 82% less). Both median request times were about two seconds, so payload reduction alone does not establish the requested latency target. The old header returned a signed resume in all three baseline samples; the release must return none.

## Validation and remaining acceptance work

`current-release-validation.json` records the latest complete test/build/lint results. Full build includes TypeScript and 413 generated static pages. Changed-source lint has zero errors; existing warnings are identified. Live RLS tests remain explicitly gated because the dedicated local database could not start; passing mocked/source tests does not substitute for those cases.

The comprehensive audit remains open for positive Worker/Client Portal/Facility Manager/God Admin sessions, isolated lifecycle/security fixtures, remaining policy-equivalence verification, representative top-query remediation, concurrent multi-tenant measurements and stable all-route interaction latency percentiles. The broad worker-profile GET's lifecycle coupling is a concrete reason further response splitting needs regression evidence. Read-only Admin navigation does not certify uploads, signing, notifications or other mutating workflows.

Application rollback is a revert of this release's application commit. This continuation requires no new database rollback. Earlier staging migration rollback material remains alongside `continuation-results.md` and must not be applied automatically.

Supabase local SMTP configuration reference: https://supabase.com/docs/guides/local-development/cli/config#local_smtpenabled
