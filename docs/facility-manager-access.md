# Facility management and Facility Manager access

## Data and permissions

The existing hierarchy is `tenants → clients → facility`. Applicants are `public.worker`; converted employment workers are `public.workers`. Shift assignments remain scheduling records. They do not grant external access.

The new migration adds:

| Table | Purpose |
| --- | --- |
| `facility_people` | Explicit applicant or employment-worker membership of a facility, with assignment date and actor. Unique constraints prevent duplicates. |
| `facility_manager_accounts` | One client per manager within a tenant. |
| `facility_manager_facilities` | Explicit facilities for that individual manager; optional `can_manage_assignments` per facility, default false. |
| `facility_access_events` | Immutable-to-browser audit history of person assignments, client associations, and facility permission changes. |

Composite foreign keys enforce tenant and client consistency even for writes outside the application. Assigning a person never copies or changes the applicant or employment record. Removing a person assignment immediately removes that facility's access to the person. A person still assigned to another authorized facility remains visible through that other assignment.

The role is seeded into the existing `staff_roles` and `tenant_roles` catalogs, so it appears in User Management and Roles & Permissions. Its internal module grants are forced off at the database level. Individual facility grants are managed through **User Management → Actions → Manage facility access**, including when inviting or changing a user to Facility Manager. A manager with no facilities sees no records. Client membership alone grants nothing. Suspending, removing, or changing the manager's tenant membership clears facility grants; reactivation requires assigning facilities again.

## Interfaces

Internal users use **Facilities → Facility roster** for separate Applicants, Workers, and Facility Managers tabs. Organization View permits reads, Edit permits assignments, and Delete permits unassignment. Existing shift assignments remain visible separately and do not establish roster access.

Facility Managers land on the existing **Facilities** route (`/admin_recruiter/facilities`) using the shared app header, sidebar, tenant branding, facility cards, and roster. The legacy `/my-facilities` route redirects there. Navigation shows only Facilities; unavailable global search, messaging, notifications, settings, and admin actions remain hidden. The manager screen uses the scoped facility portal API, and the shared chrome uses only server-provided public branding and minimal self identity; it does not request internal header or account data. They can search/filter approved records and export the filtered list. Optional assignment permission allows moving an already authorized person into another authorized facility or unassigning them. It never enables browsing the tenant-wide people directory or assigning a guessed ID for someone outside their authorized records. Internal staff must introduce new people to the roster.

The list shows names, job role, person status, city/state or employment location, assignment status/date, and facility name/address/phone. Clicking an assigned applicant or worker opens a read-only detail view with exactly **Main Profile**, **Resume**, and **Documents** tabs. Main Profile includes name, email, phone, address, role, and status. Employment workers resolve their original candidate profile within the same tenant. Profile responses omit birth dates, government identifiers, recruitment notes, payroll, financial data, and internal activity metadata. Manager activity shows current assignment events only, so removed people are not retained in historical results.

The dedicated GET endpoint `/api/admin/facility-portal/people/{applicant|worker}/{personId}` reruns the existing workspace authorization for every profile and file request, checks the exact person kind and roster membership, and scopes all related queries to the verified tenant. It never opens general internal profile APIs. File references stay on the server; the `file` parameter selects only a file belonging to the authorized person. File links reauthorize before redirecting, with new storage signatures lasting 60 seconds. Already issued links remain usable until expiry; legacy public/external file URLs retain their existing access behavior. Profile views refresh on focus and every 30 seconds and clear on access errors. No additional migration is required for the profile tabs.

## Enforcement

- `authorizeStaffHttpAccess` admits only the manager portal, its Facilities and login landing pages, and session access endpoint for this role. Internal dashboards, search, headers, exports, settings, and general applicant/worker detail URLs are denied regardless of internal module grants.
- The proxy checks cookie and bearer identities on legacy APIs too. The identity lookup includes disabled external memberships so a suspended account cannot fall through into a different portal. Only the specific identity/bootstrap and public branding endpoints needed for login are exempt.
- `facility_workspace` is callable only by the server's service role. It revalidates the verified actor, active database membership, tenant, resource permission, client, facility, person, and individual grant inside the database transaction. The server supplies actor/tenant from the session and validates IDs and mutation inputs with Zod.
- Restrictive RLS policies deny managers raw access to existing RLS-protected public/storage tables. The tenant staff SQL helper explicitly excludes Facility Managers. Browser roles have no privileges on the new assignment/audit tables or workspace function.
- `facility_private.api_guard`, installed as PostgREST's pre-request hook, denies direct manager Data API requests, including views and security-definer RPCs that could otherwise bypass RLS. The existing hook is never silently overwritten: migration aborts if a different role-level hook is configured.
- Reads use `private, no-store` and do not cache assignment authorization. Exports fetch fresh authorized data before generating a file. Open pages refresh on focus and every 30 seconds. Revocation applies to the next backend request immediately; previously displayed or downloaded information cannot be recalled.

## Deployment and verification

Apply `supabase/migrations/20261208190513_facility_manager_access.sql` before deploying the application. It requires migration privileges to configure `authenticator`'s `pgrst.db_pre_request`. Preserve/compose any existing PostgREST hook rather than bypassing the migration's guard. Ensure the deployment has reloaded the PostgREST configuration. Applied to staging (`qowirmiicsrglehiaoil`) as migration `20261208190513` on December 9, 2026 (Asia/Manila).

The migration was executed in temporary embedded Postgres against fixtures matching the relevant existing columns. `supabase/tests/facility_manager_access.sql` exercises independent managers, default deny, cross-tenant/client/facility reads and writes, composite foreign keys, duplicate prevention, safe projections/counts/activity, optional assignment permissions, guessed IDs, person/facility/membership revocation, storage/RLS denial, audit records, function grants, and preservation of internal admin access. The SQL test rolls back its fixtures. The live staging SQL checks also passed with real workflow prerequisites, using rollback-only fixtures. The tenant-deletion regression was verified in embedded Postgres. Post-check queries confirmed that no fixture tenants remained.

Focused Vitest coverage includes the HTTP trust boundary, role and path checks, legacy API isolation, validation, read-only UI, filtered tabs, and export revocation. Existing facility, user-management, and role-editor tests remain relevant.

## Maintenance risks

Future API routes must retain the proxy boundary, and new staff policies must use the tenant staff helper. Preserve the PostgREST hook when changing API configuration. New database functions that expose data require an authorization review; RLS alone does not protect security-definer functions. See [Supabase RLS documentation](https://supabase.com/docs/guides/database/postgres/row-level-security).

An invitation configures facility access before sending email. Role changes and the existing invitation system span multiple service calls: if configuration fails after a role change, the manager remains denied until an administrator saves facility access. Database assignment/grant mutations and their audit entries are transactional. Platform administrators retain their existing elevated access.

Release validation: current development passed TypeScript checking, lint (no errors; one pre-existing image warning), and 118 focused Vitest cases across the release runs. The staging advisor reported the same pre-existing `spatial_ref_sys` RLS finding before and after this migration, with no new critical findings. Authenticated browser checks require a staging test login; staging secrets are masked by the hosting provider.


Administrators with Company Settings edit access can also open a facility’s **Facility Managers** tab and choose **Assign Facility Manager**. The form selects an existing active or pending manager account, defaults the selected facility to read-only, optionally permits assigning/unassigning people there, and preserves existing facility grants. It uses the existing User Management access API. It does not move managers between clients; client changes remain in User Management.


## Client logins and existing facilities

`client_portal` is the external **Client** role. The legacy `client` storage token continues to mean Recruiter and is never converted. Client logins reuse the explicit client/facility grant tables, with read-only facilities, assigned applicants and workers, and facility-manager names. Internal recruitment history and internal modules remain unavailable. Internal module grants are forced off; the same raw Data API/RLS boundary excludes Clients from internal staff access.

Invite a **Client** in User Management, select their client organization, and check the exact facilities they may see. An administrator with Company Settings edit access can also use a facility’s **Clients → Assign Client** action. Clients use the existing branded app layout with only **Dashboard → Assigned Facilities** navigation. Assignments never automatically expand to every facility in a client organization.

The staff Facilities screen also offers **Link existing facility**. A facility has one client organization. Linking it to another client requires an explicit move/revocation confirmation and the previously observed client ID. The server checks Organization edit permission, locks the facility, rejects stale or cross-tenant changes, removes previous manager/Client grants, and moves the existing roster rows atomically without changing their assignment IDs. New logins still require explicit facility grants after the move.

## Client credentials and dashboard

Administrators with User Management edit permission can enable **Create client login** while creating a client, entering a new email and a password that meets the shared password policy. The dedicated client-login endpoint validates the tenant and client, rate-limits provisioning, refuses existing accounts and existing client logins, and creates the existing `client_portal` role through the shared staff membership helper. Passwords go only to Supabase Auth and are never stored in public tables, returned, or logged. Account setup grants read-only access to that client's currently linked active facilities. Later facility access changes use User Management; client association alone does not grant access. Setup failures remove the newly created account; the creation form retries login setup without creating a duplicate company.

Client sign-in lands on a dashboard inspired by the supplied mockup, with real counts, assigned facility cards, and facility-manager names. Selecting a facility shows its assigned applicants, workers, and managers. People open the existing Main Profile, Resume, and Documents tabs. User-management and assignment mutations remain unavailable to client accounts.

The database workspace RPC still revalidates actor, membership, tenant, client, and explicit grants. For `client_portal` reads, the trusted server enriches only the facilities returned by that RPC. Every related query carries the verified tenant and authorized facility or person IDs, returns an allowlisted projection, and omits inactive facility managers. Direct profile and file requests rerun the same checks. No schema migration or direct Data API grant was added for this extension.
