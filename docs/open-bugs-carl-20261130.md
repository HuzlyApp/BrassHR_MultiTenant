# Open bug priority review — Carl, 30 November 2026

Source: BrassHR Dev (Zippy Corp) Functional Testing Bug Log, current Status column M. Read 510 bug rows: 137 Open, Reopened, In Progress or Blocked entries. There are no Critical Open/Reopened rows. The five High Open/Reopened entries are BUG-306, BUG-405, BUG-422, BUG-461 and BUG-485. The other unresolved entries are not declared fixed by this review.

## Changes on codex/open-bugs-carl-20261130

Based on local development c96818e1. The original checkout's uncommitted candidate-portal work is preserved.

- BUG-405: Add Candidate resumes above 4 MiB go directly to Storage using the existing signed-upload utility. Preview and submission carry a small object-path field instead of the file body. Both server routes re-check the current staff member's tenant/user path, stored size and downloaded size before running the existing content parser. The staged copy is removed after a successful create; unsuccessful or abandoned uploads can leave a private staged copy. No new database migration is required for this change.
- BUG-418 / BUG-463: the agreed 5 MB rule is represented as 5,242,880 bytes, inclusive. Shared resume validation and the touched upload routes use this limit; public apply, Add Candidate and candidate-portal upload copy says 5 MB. The unconfirmed 4 MB proposal was not substituted for the agreed limit. This does not claim a direct-upload repair for the candidate-portal multipart endpoint.
- BUG-485: Carl explicitly chose to retain the service-area restrictions. Staff Add Candidate preview and import errors now explain platform restrictions, including their applicability to remote jobs, and suggest an enabled work location or administrator review. Public copy and all platform/location enforcement remain intact. This resolves the requested error clarification; IL/NYC remain restricted by design.

## Prepared security patch, separate rollout

The existing identity-session-documents-20261128 worktree at 73546034 contains the prepared first-application session and candidate-document scope changes for BUG-306 and BUG-422, also addressing the identity reuse behind BUG-461. They depend on supabase/migrations/20261127174154_candidate_document_scope_and_staff_session_activity.sql. This review does not deploy or alter that migration.

Fresh checks: 43 focused session, access, returning-applicant UI and candidate-label isolation tests passed. The isolated PostgreSQL verification script passed migration parsing, session/expiry/replay boundaries, candidate-role label isolation and the eight-field repair rehearsal preserving 15 uploads. Shared-project and deployed browser verification remain pending.

The prior release record reports an automatic approval-review rejection for the shared database rollout because restrictive policies affect applicant tables and Storage across the service. It requires explicit rollout approval. See the separate prepared patch's docs/priority-bugs-306-380-422-20261128.md for exact files and sequence.

## Verification and tracker rules

New changes: full Vitest suite passed (3,525 passed, zero failed, 22 skipped); the final focused upload/copy/UI checks passed (30 tests). Source TypeScript passed. Scoped ESLint found zero errors and one existing hook-dependency warning. Full-suite evidence is in output/qa/carl-20261130-vitest.json.

Developer columns P–S record implementation, date, evidence and Fixed by Carl / Validated by Carl. Tester column M and historical R5–R7 verdicts are preserved: these changes have not been deployed or verified in the live application. No production data or shared database changes were made.
