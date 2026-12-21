# Gmail background synchronization

## Current behavior before this change

Gmail synchronization ran only when a parent clicked **Sync authorized mail**. The stored `history_id` was unused, so each manual sync searched the mailbox again.

## Pilot: Vercel scheduled synchronization

The pilot uses a Vercel Cron Job that calls `/api/cron/gmail-sync` every five minutes. The job uses the stored refresh token, so it runs when the parent is signed out or the app is closed.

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

| Plan | Five-minute cron | Notes |
| --- | --- | --- |
| Vercel Hobby | No | Cron can run only once per day. A `*/5 * * * *` schedule fails deployment. |
| Vercel Pro or Enterprise | Yes | Minimum interval is one minute. Function duration is sufficient for the pilot mailbox volume. |

The five-minute pilot schedule therefore requires a Vercel Pro or Enterprise project. Cron invocations count as ordinary Function usage.

If the project is still on Hobby, keep the same secured route and trigger it every five minutes from an external scheduler until the project is on Pro. Do not weaken `CRON_SECRET` checks.

## Required configuration

1. Apply `supabase/migrations/20261221020000_gmail_background_sync.sql`.
2. Apply `supabase/migrations/20261221010000_parent_notifications.sql` if that table is not already present, so reconnect and incoming notices can be stored.
3. Add `CRON_SECRET` in Vercel for Production. Use a header-safe random string of at least 16 characters.
4. Redeploy after setting `CRON_SECRET`. Vercel sends that value as `Authorization: Bearer …`.
5. Confirm the project plan can run a five-minute cron.
6. Existing Gmail environment variables remain required: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_TOKEN_ENCRYPTION_KEY`.

No new Google OAuth client is required for scheduled sync. The existing `gmail.readonly` scope is enough for `history.list`.

## Commercial scale: Gmail push plus scheduled fallback

For commercial volume, Gmail push notifications through Google Cloud Pub/Sub are the better primary path:

1. Create a Pub/Sub topic and a push subscription to a MyVow webhook.
2. Grant `gmail-api-push@system.gserviceaccount.com` publish rights on that topic.
3. Call `users.watch` for each connected mailbox, limited to `INBOX`.
4. On each notification, run the same history sync used by the pilot.
5. Renew each watch at least every seven days; daily renewal is safer.
6. Keep the five-minute or slower scheduled sync as a fallback when a notification is missed or history expires.

Pub/Sub costs are usually small at pilot volume, but they add Google Cloud configuration, a public webhook, watch renewal, and verification of push authenticity. Scheduled Vercel sync is enough for the current pilot.

## Costs

- Vercel: one Function invocation every five minutes, plus Gmail and Sage work when new mail exists.
- Gmail API: history listing is cheaper than repeated full mailbox searches. Quota is per Google Cloud project.
- Sage: existing incoming-message processing still runs only when a new authorized message is imported.
- Pub/Sub: additional Google Cloud usage only if push is enabled later.
