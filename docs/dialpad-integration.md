# Dialpad: two-way calls, texts, and AI call logs

Settings → Call uses Dialpad's native embedded dialer for outbound/inbound voice and two-way SMS. Calls are answered, muted, and ended in that panel; texts are composed and read there too. The browser must stay open and signed in to receive calls in BrassHR. Use Chrome and allow microphone access when prompted. The native panel remains usable when API history is unavailable.

The previous custom call screen sent answer/mute/hangup messages that are not listed in Dialpad's public CTI contract and inferred connection from ringing stopping. This integration uses the native controls instead of reporting an unconfirmed call state. The documented postMessage commands used by BrassHR are `enable_current_tab` and `initiate_call`; authentication events are accepted only from the embedded frame and Dialpad origin.

The Call page is available at `/admin_recruiter/account/call`. Its sandbox allows user-activated storage access for the embedded sign-in flow. If the panel is blank or blocked, use **Sign in to Dialpad**, then **Reload dialer**. Allow third-party cookies for Dialpad; in Brave, review Shields for the site or use Chrome. Reloading clears BrassHR's dialer authentication state until Dialpad confirms sign-in again. These browser steps do not configure tenant API history; that requires the server credentials below.

## Tenant credentials

Set the server-only `BRASSHR_DIALPAD_TENANTS` environment variable to a JSON object:

```json
{
  "<tenant UUID>": {
    "apiKey": "<Dialpad company API key>",
    "webhookSecret": "<unique random shared secret for this tenant>"
  }
}
```

Each entry must use credentials for a Dialpad company dedicated to that BrassHR tenant. Do not map a shared company-wide key to multiple tenants; a key with access to several tenants' conversations cannot provide isolation. This version does not partition one shared Dialpad company by office/user. Staff must sign in to their company's Dialpad account in the embedded panel; its session is maintained by Dialpad separately from the BrassHR session.

The old `BRASSHR_DIALPAD_API` global variable is no longer read. Move its value to the correct tenant entry; unmapped tenants cannot read company history or capture AI data. No credentials go to the browser. Staff API requests resolve the effective tenant on the server, including validated God Admin view-as context.

For call history, enable `calls:list` and user-list access. Transcript retrieval requires `transcripts:read`. AI must be enabled for the company and active during the call. AI Recaps must be available/enabled to produce recap events. For company-wide SMS content, create/update the SMS subscription with a credential that has `message_content_export:all` (API key setting: **Message content export**). Adding the scope later alone does not change an existing subscription's content setting.

## Database

Apply `supabase/migrations/20261207153547_dialpad_events.sql` to the intended environment before enabling subscriptions. The new `dialpad_events` table has RLS enabled and no direct anonymous/authenticated access. Server routes use the service-role client only after staff tenant resolution or webhook signature verification; every read includes `tenant_id`. `SUPABASE_SERVICE_ROLE_KEY` is required on the server.

Distinct events are retained rather than overwriting the entire call: late hangup events cannot erase recap summaries/action items. Identical payload deliveries are ignored by a tenant-scoped hash. Int64 call/message identifiers are kept as strings. Stored payloads contain private message/call content; include this table in your existing tenant data retention/deletion process. Tenant deletion cascades to these records.

The migration and SQL security assertions (`supabase/tests/dialpad_events.sql`) must be run against the deployment database. Creating these files does not apply the schema remotely.

## Dialpad webhook registration

Use the matching tenant's company admin API key for these requests. Make the deployed endpoint reachable over HTTPS:

`POST https://<BrassHR host>/api/webhooks/dialpad/<tenant UUID>`

1. Create a webhook with `POST https://dialpad.com/api/v2/webhooks`:

   ```json
   {
     "hook_url": "https://<BrassHR host>/api/webhooks/dialpad/<tenant UUID>",
     "secret": "<same webhookSecret as tenant config>"
   }
   ```

   Use Bearer authorization and JSON content type for all Dialpad API registration requests. Save the returned webhook ID. Each tenant needs its own secret and endpoint. Plain unsigned JSON is rejected; signed deliveries are HS256 compact JWT request bodies.

2. Create the call subscription with `POST https://dialpad.com/api/v2/subscriptions/call`:

   ```json
   {
     "endpoint_id": 123456789,
     "enabled": true,
     "call_states": ["hangup", "missed", "voicemail_uploaded", "recording", "call_transcription", "recap_summary", "recap_outcome", "recap_purposes", "recap_action_items"]
   }
   ```

   Replace `123456789` with the actual webhook ID, preserving its numeric value. `transcription` means voicemail transcription; `call_transcription` signals the AI call transcript. AI events can arrive separately and after hangup.

3. Create the SMS subscription with `POST https://dialpad.com/api/v2/subscriptions/sms`:

   ```json
   {
     "endpoint_id": 123456789,
     "enabled": true,
     "direction": "all",
     "status": true,
     "include_internal": false
   }
   ```

   `direction: all` captures outbound and inbound texts. `status: true` captures delivery updates. Message content requires the export scope when creating/updating this subscription. The UI preserves captured content when a later status event omits it, and orders status updates by the provider's event timestamp.

4. Review existing subscriptions before registering new ones so you do not create overlapping duplicate subscriptions.

## Capture and recovery

The webhook verifies HS256 using the secret mapped to its URL tenant; tenant IDs in the payload never select storage scope. An invalid signature returns 401; a database write failure returns 503 for Dialpad to retry. The handler acknowledges only after saving the event. Dialpad's default webhook timeout is five seconds, so transcript fetching runs after the response.

When `call_transcription` arrives, BrassHR fetches `GET /api/v2/transcripts/{call_id}` and saves the returned lines. If background retrieval fails, the durable readiness event remains. Using **Refresh AI log** explicitly retries retrieval for that captured tenant call. There is no scheduled transcript retry worker in this version. Recap fields are saved directly from their respective webhook events.

Settings → Call reads call history, captured call details, and captured SMS from the database. **Sync Dialpad** imports up to 40 calls from the last 14 days and saves each result before displaying it. Opening the page or viewing an AI log never calls the Dialpad API. The initial captured history is limited to the latest 200 event payloads; individual AI detail requests load up to 200 events for that call. Click **Sync Dialpad** after a call; reload the page for webhook-delivered messages. click **Refresh AI log** for delayed AI processing. Capture begins after subscriptions are enabled; historical calls/messages are not automatically imported.

Dialpad retries 5xx call deliveries three times (approximately 2/4/8 seconds); SMS deliveries have a longer retry schedule. 4xx, including 429, do not trigger scheduled retries. Monitor failed deliveries and re-deliver missed events using your operational process. Durable readiness events plus an explicit AI-log refresh handle failed transcript retrieval; they do not recover events that never reached BrassHR.

## Verification before enabling for staff

- Sign in to Dialpad in Settings → Call, allow the microphone, make an outbound call, and answer an inbound call. Verify mute/audio/end using Dialpad's controls.
- Send a text from the embedded panel and reply from the receiving phone. Refresh BrassHR and confirm both directions and delivery status appear.
- Complete an AI-enabled call. Verify the signed recap events and `call_transcription` are delivered, then check summary, action items, and speaker transcript in **View AI log**.
- Switch to another tenant and confirm it cannot read these captures or request the first tenant's call ID.
- Run the focused Vitest tests and database security assertions. Automated mocks do not verify live Dialpad account permissions or device support.

## Official references (checked December 7, 2026)

- [Mini dialer: calling, messaging, embed, and supported JavaScript methods](https://developers.dialpad.com/docs/dialpad-mini-dialer)
- [Initiate via ring: REST alternative for ringing a user's devices](https://developers.dialpad.com/reference/callinitiate)
- [Send SMS: REST alternative for a custom composer](https://developers.dialpad.com/reference/smssend)
- [Call events: recap fields and transcript-ready state](https://developers.dialpad.com/docs/call-events)
- [Get AI transcript](https://developers.dialpad.com/reference/transcriptsget)
- [SMS events and message-content permissions](https://developers.dialpad.com/docs/sms-events)
- [Create signed webhook](https://developers.dialpad.com/reference/webhookscreate)
- [Create call subscription](https://developers.dialpad.com/reference/webhook_call_event_subscriptioncreate)
- [Create SMS subscription](https://developers.dialpad.com/reference/webhook_sms_event_subscriptioncreate)
- [Webhook delivery timeout and retries](https://developers.dialpad.com/docs/webhook-delivery-failures)

## Applicant and worker links (December 10, 2026)

Apply `supabase/migrations/20261210141900_dialpad_contact_links.sql` and `supabase/migrations/20261210142807_dialpad_contact_link_permissions.sql` after the events migration. Search the canonical `worker` directory by name, email, or phone; converted workers retain this candidate ID. Selecting a person saves a tenant-scoped E.164 phone link, prefills the dialer, and filters saved calls, SMS, and AI events. Past and future events at that number resolve through the saved link. Calls share links with transcripts/recaps by call ID; SMS status updates share links with their message ID. An existing number cannot be reassigned by selecting someone else; shared-number conflicts require correcting the contact records. Selection requires a valid phone number on the person.

The contact-link table has RLS enabled, no anonymous/authenticated grants, and server-only SELECT/INSERT access. Routes validate staff tenant scope and validate person ownership before inserting a link. All reads include tenant scope.

The page also offers **Use separate Dialpad window** for browsers blocking embedded sign-in. **Open Dialpad** signs in directly; **Call in Dialpad app** uses the documented desktop protocol and requires the installed app. Embedded authentication is still accepted only from the Dialpad iframe. CSP permits Dialpad subdomain frame navigation; browser cookie/extension restrictions can still require the separate window. Verify live sign-in and calls with the tenant account before release.
