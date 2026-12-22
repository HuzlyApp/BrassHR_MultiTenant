# Staging performance release

Latest continuation: see [continuation-results.md](continuation-results.md) for the additional tab optimizations, 5,208 passing tests, final production build, 158 administrator runtime cases, two additional staging migrations, and remaining acceptance gaps. The figures below describe the earlier release.

This release is based on current staging (8b6b515d6), not the original checkout, which was 873 commits behind. It preserves upstream route-module fixes, direct-only messaging behavior, preloaded roles, and current candidate/profile implementations.

Included: active applicant schedule dataset loading with cancellation; lazy account/settings/workflow bundles; Settings permission loading boundary; mutation-only workflow-library hooks; hidden workflow Settings unmounting; Group-only worker-chat reads with cancellation; hidden-document facility polling pause; closed candidate-modal location-query guard; idempotent branding-head writes; staff detail-cache invalidation at existing account/tenant transition resets; four reviewed staging database migrations and SQL helper regression tests.

The four migrations were already individually applied and verified on Supabase staging qowirmiicsrglehiaoil. Production database avhdoifnsnoeavqxnwwm is unchanged. Latest advisor totals: staging 776; production 842. Preserve this environment distinction when promoting.

The broader audit is incomplete. Candidate/profile/activity optimizations from the original dirty checkout require further reconciliation with newer staging changes and are not represented as shipped by this release. Static inventory covers 214 pages/451 handlers; all-route runtime review remains pending. This release does not claim otherwise.

Validation: 53 feature regression tests passed across 10 suites; 62 security tests passed with 23 live-environment cases skipped. Candidate-import suite passes all 15 tests on current staging. Secret-scan assertions remain unchanged, with a 60-second filesystem timeout. Build/type validation and live deployment verification are recorded after completion. Manual database rollback scripts are included beside this report.
