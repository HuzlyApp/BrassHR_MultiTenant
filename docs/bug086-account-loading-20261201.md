# Account loading and applicant location repair — Carl, 2026-12-01

BUG-086: the shared account loader awaited profile, avatar, role catalog, organization, settings, checklist read and checklist write in sequence. Independent identity-scoped profile/settings/checklist/catalog reads now overlap, followed by parallel avatar/organization resolution. An unchanged checklist returns its existing row without a write, preserving its original completion timestamp. Changed flags still persist, and losing required fields clears completion. Authentication and user/organization filters remain in place.

The deterministic latency regression completes two 100 ms network stages in 200 ms and verifies every expected owner/organization filter. Existing account identity-switch and account save tests remain covered. This proves removal of the account-loading waterfall; it does not establish broad signed-in page timing or resolution of intermittent client connection failures. BUG-086 remains In Progress pending that acceptance.

BUG-406: Add Applicant's job-location request previously had no deadline. It now cancels after 15 seconds, including response-body consumption, cancels on job changes/unmount, and displays a worksite confirmation message on failure. Existing job-location fallback/manual entry remains available. Tests stall both response headers and JSON bodies and confirm that loading ends and Upload is enabled with valid identity and fallback assignment fields. The résumé's home address remains separate from the job worksite, per the user's decision for BUG-484.

No schema migration, persistent data repair or messaging is included. Verification and deployment results are recorded in the bug tracker after release.
