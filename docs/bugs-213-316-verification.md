# BUG-213 and BUG-316

BUG-316: add an exact temporary redirect from `/jobs/new` to `/admin_recruiter/jobs/new`. Query parameters are forwarded by Next.js. The destination retains staff authentication and permissions. Real public `/jobs/[token]` links keep their existing routing.

BUG-213: use the existing shared normalization and renderer for editor hydration, plain text conversion, Review and previews, admin details, public job details/board, and candidate job display. Decode legacy nested entities in text before re-escaping it. Preserve HTML allowlisting; encoded tags remain text. Existing saved descriptions are corrected when displayed without rewriting database content.

Regression cases cover raw ampersands, named/numeric entities, repeated escaping, leading nonbreaking spaces, normalization idempotence, editor emission/reopen, Review/shared display, public formatting, and inert encoded markup. The exact redirect is tested against the actual Next.js configuration.

Local verification: 667 tests passed across 94 jobs/editor/public/candidate/integration test files. Source TypeScript and changed-file ESLint passed. These are local regressions, not hosted staging acceptance.

Staging acceptance is required before marking either bug fixed. Verify both short paths (`/jobs/new`, `/jobs/new?step=setup`) signed in and signed out, query/tenant preservation, the canonical wizard, a genuine public token, editor save/reopen, Review, post preview, admin details, public board/detail, and candidate job display. Use synthetic QA data only.

Staging browser verification is blocked: automatic approval review refused to open the staging tab because the workspace is out of credits. The action was not executed. Do not mark either bug Fixed or claim staging acceptance until the workspace owner restores credits and this verification completes.
