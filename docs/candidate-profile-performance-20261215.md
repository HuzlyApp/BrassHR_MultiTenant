# Candidate profile performance — December 15, 2026

Source: [QA Performance tab, row 12](https://docs.google.com/spreadsheets/d/1nEj2t_e_IApcvw0q7_SKGUs2Xl_kNi8GveVrBU4_qq8/edit#gid=1736839310&range=J12:AR12), read December 15, 2026. The R10 candidate profile average is 5.88 seconds (yellow); the notes retain a 3.6-second target for BUG-305. These are historical measurements, not a new baseline for this checkout.

`loadCandidateProfile()` waits for `listWorkerResumesForApplicant()`. When a linked resume lacks its joined job title, that service previously completed the fallback application lookup before starting uploader metadata reads. The two enrichments now run concurrently and merge by resume ID. This removes their serial dependency while preserving title, uploader, original filename, application binding and list order. The staff uploader lookup also explicitly filters by the resolved tenant.

Validation: 21 tests passed across the resume service, application list and candidate profile view suites. The new regression holds the title request pending and verifies staff uploader reads start before it completes, checks both results survive the merge, and checks tenant filters on all queried tables.

The latency reduction applies when the fallback title lookup is needed and overlaps with uploader reads. No production or signed-in browser timings were collected, no spreadsheet timings or QA statuses were changed. Branch publication is recorded separately in the release notes. Retest the same candidate profile action in three signed-in passes before claiming the target is met.
