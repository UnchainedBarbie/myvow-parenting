# Gmail background synchronization

## Current behavior before this change

Gmail synchronization ran only when a parent clicked **Sync authorized mail**. The stored `history_id` was unused, so each manual sync searched the mailbox again.

## Pilot: Vercel Schedules

The pilot uses a Vercel Schedule that calls `/api/cron/gmail-sync` every fifteen minutes. The job uses the stored refresh token, so it runs when the parent is signed out or the app is closed.

Vercel Cron Jobs are a legacy feature. A five-minute Cron Job cannot deploy on Hobby. Schedules are available on Hobby and can call the same secured route.

Each run:

1. Rejects requests that do not present `CRON_SECRET`.
2. Loads connected and expired Gmail connections.
3. Skips a connection if another sync already holds its lock.
4. Uses Gmail `history.list` after the first successful sync.
5. Falls back to the authorized-sender search only for the first sync or when Gmail reports that history has expired.
6. Applies the existing allowlist, evidence capture, duplicate checks, and shared Sage announcement path.
7. Retries temporary Gmail failures.
8. Marks expired authorization and notifies the parent when connection-failure notices are enabled.

Manual **Sync authorized mail** remains available as a troubleshooting action. Neither path sends outgoing co-parent mail.

## Hosting limits

| Plan | Schedule interval | Notes |
| --- | --- | --- |
| Vercel Hobby | Every 15 minutes | Fixed 15-minute jitter window. 5,000 schedule runs per team per billing period. |
| Vercel Pro or Enterprise | Every minute | Default jitter window is 1 minute. |

Hobby can run at most every 15 minutes. A `*/15 * * * *` schedule uses about 2,976 runs in a 31-day month, which stays under the 5,000-run Hobby limit. Function invocations also count against the ordinary Hobby allowance of 1 million per month. Hobby Functions may run up to 300 seconds, which matches the sync route.

Do not restore the legacy `crons` entry. On Hobby, a `*/5 * * * *` Cron Job fails deployment.

## Required configuration

1. Apply `supabase/migrations/20261221020000_gmail_background_sync.sql`.
2. Apply `supabase/migrations/20261221010000_parent_notifications.sql` if that table is not already present, so reconnect and incoming notices can be stored.
3. Add `CRON_SECRET` in Vercel for Production. Use a header-safe random string of at least 16 characters.
4. Redeploy after setting `CRON_SECRET`. Vercel sends that value as `Authorization: Bearer …`.
5. Confirm the production schedule `gmail-sync` appears under Observability, then Schedules.
6. Existing Gmail environment variables remain required: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_TOKEN_ENCRYPTION_KEY`.

No new Google OAuth client is required for scheduled sync. The existing `gmail.readonly` scope is enough for `history.list`.

The path schedule keeps the public `/api/cron/gmail-sync` route, so the `CRON_SECRET` check stays required. A later private function target can hide that URL, but it is not required for the pilot.

## Why not Supabase Cron or Gmail Pub/Sub for the pilot

Supabase Cron can call the same route every five minutes on the Free plan, but the HTTP call goes through `pg_net`. The default timeout is a few seconds unless raised, the scheduler records success when the request is queued, Free projects pause after a week of low activity, and the bearer secret has to live in Vault. That is more moving parts than a Hobby Schedule for a personal pilot.

Google OAuth apps in Testing mode expire refresh tokens after 7 days. When that happens, MyVow marks the connection expired, notifies the parent if connection-failure notices are enabled, and does not send from another identity. Production launch still requires Google verification and the applicable CASA assessment.

Gmail Pub/Sub push is the commercial primary path. It needs a Google Cloud topic, a push subscription, watch renewal at least every seven days, and verification of push authenticity. Keep a scheduled sync as fallback if push is added later.

## Commercial scale: Gmail push plus scheduled fallback

For commercial volume, Gmail push notifications through Google Cloud Pub/Sub are the better primary path:

1. Create a Pub/Sub topic and a push subscription to a MyVow webhook.
2. Grant `gmail-api-push@system.gserviceaccount.com` publish rights on that topic.
3. Call `users.watch` for each connected mailbox, limited to `INBOX`.
4. On each notification, run the same history sync used by the pilot.
5. Renew each watch at least every seven days; daily renewal is safer.
6. Keep the scheduled sync as a fallback when a notification is missed or history expires.

Pub/Sub costs are usually small at pilot volume, but they add Google Cloud configuration, a public webhook, watch renewal, and verification of push authenticity. A Hobby Schedule is enough for the current pilot. If the project later moves to Pro, the same schedule can run every five minutes or every minute without changing the sync route.

## Costs

- Vercel Schedules on Hobby: included within 5,000 runs per billing period. The fifteen-minute Gmail schedule uses about 3,000 of those runs.
- Vercel Functions: one invocation per schedule run, plus Gmail and Sage work when new mail exists.
- Gmail API: history listing is cheaper than repeated full mailbox searches. Quota is per Google Cloud project.
- Sage: existing incoming-message processing still runs only when a new authorized message is imported.
- Pub/Sub: additional Google Cloud usage only if push is enabled later.
