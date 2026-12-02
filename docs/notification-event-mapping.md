# Recruiter notification mapping

Preferences are stored in `notification_preferences` by tenant and user. The staff API resolves both identities on the server, validates every checkbox/switch, and persists daily/weekly digest frequency. The old shared browser-local preferences are not imported because they cannot identify their owning tenant/account.

## Event sources

| Preference | Source and trigger |
| --- | --- |
| New application | `job_applications.submitted_at` becomes non-null; drafts do not notify |
| Application status changed | A changed status is inserted into `application_status_history` |
| Interview scheduled | `interview_schedules` insert |
| Interview rescheduled/canceled | Interview date/time changes or status becomes rescheduled/cancelled |
| Offer sent | Successful `sendPlacementOfferEmail` delivery |
| Offer accepted / declined | Recorded `worker_onboarding_step_progress.data.offer_decision` transition |
| Candidate withdrawn | `job_applications.status` becomes withdrawn |
| New worker onboarded | `workers.conversion_status` becomes converted |
| Assignment start/end | `worker_shift_assignments` insert/status change, plus scheduled start/end-date notices |
| Schedule updates | `employee_schedule_shifts` insert/content change |
| Clock-in/out | `applicant_attendance_logs` insert/clock-out |
| Time off requests | `worker_requests` insert with request_type=time_off |
| No show / late | Scheduled shift and attendance comparison: 15-minute late threshold; 60-minute no-show threshold |
| Certification expiring | `worker_license_records.expires_at` / `worker_credentials.expiry_date`, within 30 days |
| Document expiring | `worker_profession_document_uploads.expiry_date`, within 30 days; existing expired-document notices also map here |
| New client | `clients` insert |
| New job order | `job_requisitions` insert |
| Job order status update | Requisition status change |
| Facility updates | `facility` insert/content change |
| Job order filled | Requisition status becomes filled; status-update and filled preferences are independent |
| Job order canceled | Explicit **Cancel job** action records `cancelled_at` and reason, then closes the requisition. Automatic expiry/ordinary closure does not generate a cancellation |
| Client message | Inbound email in `candidate_communications` or client chat in `applicant_messages`, each with a validated `client_id` |
| Contract/agreement updates | Existing signed-agreement producer, plus published `legal_documents` changes |
| Certification expiring soon | Same credential sources, within 7 days; independent Compliance preference |
| Background check completed | Background `compliance_checks` status becomes passed/failed |
| Compliance document uploaded | Inserts in `worker_credentials`, `worker_portal_documents`, `worker_profession_document_uploads` |
| I-9 verification completed | Staff completes an I-9 step review in `applicant_workflow_step_records`. Candidate acknowledgement alone does not notify |

The scheduler uses the same America/New_York wall clock as attendance. Stable event keys prevent repeated scans from duplicating expiry, assignment and attendance notices.

Client threads extend the existing email/chat stores. A database scope trigger rejects a client from another tenant. The signed Resend inbound handler accepts a client email only when it resolves to one unambiguous active client contact.

## Delivery

- `notifications` records independent in-app, push, and desktop delivery decisions. Header/dashboard reads and inbox mutations are scoped to tenant and user.
- `notification_push_subscriptions` holds connected devices. Subscription APIs bind identity on the server and permit only known HTTPS push-provider endpoints. The service worker displays generic update text to keep HR details off locked devices.
- `notification_delivery_jobs` durably queues push/digest delivery. Service-role-only functions claim work atomically; transient failures retry, expired endpoints are removed, and overlapping runs do not claim the same work.
- `/api/cron/notifications` runs every five minutes, requires `CRON_SECRET`, schedules events and processes deliveries. Background push can take up to one scheduler interval plus provider latency.
- Digests run at 8 AM in the account timezone, daily or on Monday for weekly summaries. Sends use a stable idempotency key. Turning off email or removing staff membership prevents pending sends.
- Quiet hours use the account timezone and defer non-critical external deliveries. The inbox retains updates. Critical security alerts bypass quiet hours.
- Foreground polling supports desktop alerts for browsers without a push subscription; subscribed devices use the service worker to avoid duplicate banners.

## Deployment and verification

Apply both migrations before deploying:

1. `20261202134414_notification_preferences.sql`
2. `20261202145120_notification_delivery_completion.sql`

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, and `CRON_SECRET`; retain existing Resend configuration. Deploy `resend-inbound` with webhook-signature verification and JWT verification disabled for provider callbacks. No secrets belong in source control.

Local PostgreSQL tests execute both real migrations using the pinned PGlite development dependency. They cover all 28 preferences, source classifiers, scheduling/deduplication, independent push/desktop delivery, atomic claims, RLS and restricted worker access.

Component/API/dispatch tests cover both tabs, save/reload, cancel, category/global switches, digest frequency, validation/failure recovery, tenant-owned identities, unsafe push endpoints, quiet hours, permission revocation, retries and expired subscriptions.

Browser verification uses isolated synthetic staging tenants and a real signed-in staff session. Delivery integration uses hosted Supabase tables and captures provider calls with real Web Push encryption. Captured provider calls do not establish receipt on every physical device. Temporary users/tenants are removed after verification.
