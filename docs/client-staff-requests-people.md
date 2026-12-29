# Client Staff Requests and People

Implemented on `codex/client-staff-requests-people`, based on upstream `origin/main` at `74fdfaeca`.

The original checkout is the older `heneralpepito/remaining26-performance-20261126` branch with substantial pre-existing edits. This feature uses a separate worktree at `output/worktrees/client-staff-requests-people`; none of those edits were merged, reset, or overwritten.

## Screens

- Staff Requests: `/admin_recruiter/clients/portal/staff-requests`. Create, list, view, edit, and confirm cancellation. Fields are position, worker count, facility/location, start/end dates, and notes. Filled and cancelled requests are terminal.
- People: `/admin_recruiter/clients/portal/people`. Candidates and Existing Staff tabs, search, facility filtering, and request/job filtering for candidates. Existing roster profiles reuse the current authorized profile component.
- Old Candidates and Assignments bookmarks redirect to People and its appropriate tab.
- No pay or bill rates are accepted or returned by these modules.
- User role management remains separate. Client Time now has Clock-ins, Timesheets and Approvals with current individual facility grants; see the continuation status below.

December 28 continuation: submitted and matched candidates open the same restricted profile as roster members, with fresh People-relationship authorization for profile/file requests and exact facility matching. Hidden-page polling pauses until the document becomes visible. Agency timesheets support rejection with a required reason. Client Time is implemented: Client Admins review within assigned facilities; Managers view by default and need an explicit per-facility review grant. Staging migrations and rollback-only hosted review checks passed. Production migrations and application deployment remain pending. See [current status and database verification](client-visibility-time-status-20261228.md).

## Reuse and schema

Reuses client/facility grants, staff sessions, staffing-edition gating, the shared client portal and branding, facility roster/profile components, candidate records in `worker`, employment records in `workers`, `job_applications`, and `job_requisitions`.

Migration: `supabase/migrations/20261223175401_client_staff_requests_people.sql`.

Adds:
- `client_staff_requests`: client-owned intake, optional existing requisition link, four statuses, dates/notes, optimistic version checks, and audit actors/timestamps.
- `client_staff_request_candidates`: submitted/matched links to existing candidates for requests that do not yet have a recruiting application.
- `job_requisitions.client_portal_client_id`: immutable client ownership snapshot, captured from the job's facility. This prevents job candidates from becoming visible to a different client after a facility transfer.
- A trusted server RPC, input/ownership guards, explicit response projections, and job-status synchronization.

Existing unarchived open/published/paused/filled facility jobs are backfilled as linked requests. Ordinary closed jobs and job drafts are not reinterpreted as client submissions. Legacy requests may lack a start date; editing requires providing one. Existing job descriptions/internal notes are not copied into client notes.

Linked recruiting status changes update active requests to in-progress/filled, or cancelled for explicitly cancelled jobs. Terminal requests are not reopened. Cancelling an intake request preserves history and does not change worker assignments or automatically close the recruiting job.

## HTTP interface

All paths below are relative to `/api/admin/facility-portal`.

| Path | Method | Caller |
| --- | --- | --- |
| `/staff-requests` | GET, POST | Client list/create |
| `/staff-requests/[id]` | GET, PATCH | Client detail/edit |
| `/staff-requests/[id]/cancel` | POST | Client cancellation; requires version |
| `/people?view=candidates` | GET | Client candidates |
| `/people?view=existing-staff` | GET | Client assigned employment workers |
| `/staff-requests/[id]/process` | PATCH | Internal staff with Organization edit access |
| `/staff-requests/[id]/candidates` | POST, DELETE | Internal staff with Organization edit access |

Processing accepts `{ version, status, jobId? }`; status is in_progress, filled, or cancelled. Candidate submission accepts `{ candidateId, relation }` where relation is submitted or matched; removal accepts `{ candidateId }`. These internal handlers support staffing operations without granting client accounts internal module access.

## Isolation and deployment

Apply the new migration before deploying this application change. It depends on the upstream facility-manager and client-access migrations from December 8 and 9. No live database migration or deployment was performed.

Client identity, tenant, and individual facility grants are checked on every call. Reads and writes are reauthorized in the database transaction; membership/grant locks protect mutations against revocation races. JSON cannot supply tenant/client/actor IDs or financial fields. Requests retain their original client ownership after a facility moves.

RLS is enabled on both new tables with no raw authenticated/anonymous table policies or privileges. The RPC is callable only by service_role and rechecks the verified actor. Existing external-role raw Data API denial remains enabled. New module loaders discard earlier roster data and use only the newly authorized transaction's client, facilities, and people. Responses use private, no-store.

## Verification

- Final combined facilities, module permission, UI flow, and repository security run: **298 passed, 23 skipped** across 34 test files. Skipped checks require live-environment credentials.
- New embedded Postgres isolation suite: **22 passed**. It applies the real existing facility/client access migrations and the new migration, then exercises actual service-role and authenticated-role SQL.
- Coverage includes create/list/detail/edit/cancel, terminal states, optimistic conflicts, staff-only processing, cross-tenant/client/facility denial, candidate links, job matches, grant revocation, suspension, facility transfers, immutable ownership, raw RLS, RPC privileges, safe projections, and job-status synchronization.
- `npx tsc --noEmit`: **passed**.
- All 23 changed/new TypeScript files: **0 lint errors, 0 warnings**.
- `npm run lint` for the entire upstream repository: **84 errors** in 37 unrelated files. Git object hashes verified all 37 error-bearing files are identical to upstream HEAD. Full repository lint remains blocked by that baseline; lint rules were not disabled.
