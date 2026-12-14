# Spreadsheet performance release — December 15, 2026

Source: [QA Performance tab](https://docs.google.com/spreadsheets/d/1nEj2t_e_IApcvw0q7_SKGUs2Xl_kNi8GveVrBU4_qq8/edit#gid=1736839310). Earlier rounds recorded slow role and user-management pages; R10 lists them at 2.97s and 2.78s respectively. These new changes reduce independent database round trips without claiming those pages currently fail QA.

- User management loads the directory and tenant role options concurrently after authentication, permission and tenant resolution. Optional role failures still return the directory with empty role options.
- Assignable roles load the system catalog and tenant custom catalog concurrently, retaining catalog order, tenant filters and error propagation.
- Candidate profiles overlap resume title and uploader metadata reads and merge title/application binding with uploader fields by resume ID.
- Onboarding configuration overlaps tenant/config and document/assessment reads; no question request is sent without assessments.
- Large timesheet weeks load up to two 100-ID metadata chunks per table concurrently, retaining ordering and the shared deadline.

The release is prepared in an isolated checkout based on development 058d5df82. Unrelated edits in the original checkout are excluded. Newer resume preflight, AI budgets, accepted responses, document MIME handling and approval-lookup behavior are preserved.

Validation: 45 regression tests passed across nine suites. Changed-file ESLint and the source TypeScript check (excluding generated Next.js types) passed. Production signed-in timings were not collected; original QA timings and statuses remain unchanged. No database migration is required.


Development publication: `ad7eafe2` pushed to `origin/development`.

Staging merge: preserves the newer SMB filtering, external-role flags, and department/location/job/profession pickers. Directory loading overlaps that complete metadata loader. The merged result passed 75 tests across 13 suites plus an added SMB/scope-picker regression (76 distinct passing tests total). Changed-file ESLint passed. A three-pass signed-in timing retest is still needed before changing QA statuses or claiming a measured speedup.
