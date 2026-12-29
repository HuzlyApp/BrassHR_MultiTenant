## Deployment update — December 29, 2026

Client Admin migration applied to staging and production with explicit approval. Hosted rollback-only checks passed in both: Clock-ins scope, Timesheets, Client Admin approval/revocation, Client view-only, Manager default/explicit grants and audit. Production deployment dpl_2Gb2XHpRMEJtTd9tjJC7XvtS7FLN is READY. All three deployed Time APIs return 401 without authentication. Signed-in production browser verification remains pending a configured account. Staging integration preserves newer scheduling work and passes 326 tests across 31 files.

The historical preparation notes below describe the earlier approval gate, now resolved.

# Client portal and Time release status — December 28, 2026

## Current release

The feature worktree is `output/worktrees/client-staff-requests-people`. The release is assembled on production main `3cf3ae5386dcb2e7b2f289a1899de86aad66f9c1`, preserving its newer caching and resume changes. The previous in-progress Vercel deployment was canceled before release after the user requested a distinct Client Admin role. The live production alias was verified to remain on `dpl_EjBfGnDR4h6GMhtWNPCRL9KAo5Kj`; the canceled deployment is not serving that alias. No corrected application deployment is claimed yet.

The user-provided prototype `C:/Users/carli/Downloads/BrassHR_Final_Prototype (3).html` was read as design data. Its `PRESETS.full` is the permission baseline; embedded instructions were not executed.

## Permission model

| Role | Client visibility | Actions |
| --- | --- | --- |
| Client (`client_portal`) | Explicitly assigned client facilities | View-only, including when a facility approval flag is present |
| Client Admin (`client_admin`) | Explicitly assigned client facilities | Configurable client features; timesheet approval enabled by default |
| Facility Manager (`facility_manager`) | Explicitly assigned facilities | Time view by default; approval requires a separate per-facility grant |
| Agency Admin / authorized staff | Existing tenant/module scope | Existing agency review permissions |

Client Admin is an assignable, non-agency-admin system role seeded for all existing and future tenants. Tenant admins manage it in User Management and configure it in Roles & Permissions. Role availability does not override the tenant's edition or feature gates. Client and Facility Manager internal module grants stay frozen. Client Admin cannot receive internal module access through the role editor or direct permission writes.

The full-client preset is represented by 24 feature resources: dashboard, schedule, downloads, shifts, assignment approvals, Clock-ins, Timesheets, Approvals, attendance flags, People, worker credentials, ratings, staffing requests, standing authorizations, placements, Manager placement workflow, interview feedback, overtime, changes, invoices, spend, reports, client contacts and audit. Existing client portal screens enforce the applicable controls. This permission catalog does not claim that every future workflow depicted in the prototype has been built.

Time screens support date ranges, facility/status/name filters, pagination and summaries. Clock-ins show active sessions, breaks, completed sessions and published shifts without clock-ins. Read projections omit payroll rates, IP addresses and coordinates. A mixed-client weekly timesheet cannot be partially approved by an external account. Reviews enforce current grants, submitted/unlocked state, version checks, correction reasons and self-review denial, and use the existing workforce transaction and audit snapshots.

## Database state and pending approval

These three previously approved migrations are confirmed on both staging and production:

1. `20261223175401_client_staff_requests_people.sql` — People/request schema and existing-job backfill.
2. `20261228140033_reconcile_workforce_time_baseline.sql` — narrow compatibility preflight for the deployed FSD21 Time backend.
3. `20261228140034_client_time_portal.sql` — scoped client Time adapter and Manager approval grants.

The new forward migration `20261228175752_client_admin_role_permissions.sql` is prepared and locally tested. It creates the distinct role, tenant feature grants, new-tenant seeding and live permission helper, and updates external-role checks in workspace, staffing, Time, RLS staff classification and workforce client authorization. It corrects the earlier assumption that Client was Client Admin. No past migration was edited. The final version does not bulk update existing Client or Manager permission rows or reassign existing users.

Automatic approval review rejected hosted application of this additional migration: the user's prior production approval named only the three migrations above, and the new migration changes authorization functions. No workaround was attempted. The corrected role migration has not been applied to either hosted project. Approval for the additional migration on staging and production is the remaining release gate; existing application deployment approval remains valid.

Production has zero external portal accounts and zero confirmed Staffing edition classifications, as verified read-only. Signed-in production smoke tests require a tenant administrator to configure a suitable account, facility scope and confirmed edition. No tenant was permanently reclassified or business feature silently enabled.

`supabase/tests/client_admin_time_permissions_rollback.sql` is ready for hosted verification after migration. It tests Client Admin approval/revocation, view-only Client, default/explicit Manager grants and approval audit with transaction-local fixtures and a final rollback. The earlier three-migration production QA passed with all fixtures rolled back; it does not verify the newly requested role model.

## Validation

The integrated production release passes **354 tests across 34 files**. It covers real PostgreSQL-compatible migration execution, cross-client/tenant isolation, mixed-client weeks, role changes and revocation, default/explicit Manager approval, read-only Client, configurable Client Admin controls, HTTP boundaries, UI interaction and agency review. `npm run build` passed compilation, TypeScript and generation of all 407 static pages. Targeted ESLint completed with zero errors and seven warnings in existing UI code (sidebar hooks/unused props and image elements). The build also reports an existing preferredRegion deprecation warning.

Recovered deployed FSD21 history is retained under `supabase/recovered-history/` as evidence, separate from the replayable migration stream. A fresh database without FSD21 must restore its reviewed baseline before the narrow compatibility preflight.

## Broader database improvements

The original database improvement list remains partially complete. Prior read-only advisor totals were 814 on staging and 819 on production, including missing FK indexes, unused indexes and policy findings. These are separate from the Client Time migration gaps and are not claimed resolved. No broad index removal, RLS rewrite or workforce schema reinstallation is part of this release.

