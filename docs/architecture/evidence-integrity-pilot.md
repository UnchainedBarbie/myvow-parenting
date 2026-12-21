# Evidence integrity and Gmail pilot

This note covers migration, deployment, and testing for the approved Evidence Integrity plan and the personal Gmail pilot. It does not authorize production data changes.

## What stays unchanged

- Existing Postmark inbound and outbound mail
- Direct MyVow messaging
- Civil Communicator registration
- Historical messages remain stored text. No reconstructed `.eml` is written or offered as an original email.

## Distinctions

- Stored message text is the complete `original_content`.
- An approved outbound snapshot is the parent-approved MIME saved before transmission.
- An original email is the transmitted or received source file.
- AI interpretations stay separate from original communications. Corrections append a version in `message_ai_interpretation_versions`.

## Migrations

Apply these additive files in order in the Supabase SQL editor. Do not apply them until you approve the production schema change.

1. `supabase/migrations/20261220180000_evidence_integrity_and_gmail.sql`
2. `supabase/migrations/20261220190000_evidence_phase1_clarifications.sql`
3. `supabase/migrations/20261220200000_evidence_repository_distinction.sql`
4. `supabase/migrations/20261220210000_communication_channel_settings.sql`

The first file installs message guards, the evidence repository, Gmail tables, and the private evidence bucket. The second file adds provenance immutability, case isolation, append-only evidence history, SHA-256 requirements for new uploads, and storage protection limited to official evidence and linked official attachments. Ordinary non-evidence documents can still be deleted. The third file keeps one approved snapshot per message. The fourth file stores notification preferences, with outstanding-item summaries disabled by default, and records whether Gmail or the current case ingest email is the selected outbound channel.

If migration 2 failed, run this read-only status query before rerunning the corrected second file. That file is safe to rerun.

```sql
WITH migration_2_objects AS (
  SELECT 'table' AS kind, 'public.message_ai_interpretation_versions' AS name,
         to_regclass('public.message_ai_interpretation_versions') IS NOT NULL AS present
  UNION ALL
  SELECT 'function', p.proname, true
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'record_ai_interpretation_version',
      'prevent_conversation_delete_with_messages',
      'prevent_official_document_delete',
      'prevent_evidence_delete',
      'prevent_message_document_unlink',
      'is_sha256_hex',
      'restrict_document_evidence_update',
      'require_uploaded_document_hash',
      'restrict_evidence_record_update',
      'restrict_evidence_source_update',
      'restrict_evidence_snapshot_update',
      'prevent_evidence_row_update',
      'storage_object_is_official',
      'prevent_official_storage_mutation',
      'enforce_evidence_case_isolation'
    )
  UNION ALL
  SELECT 'trigger', t.tgname, true
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT t.tgisinternal
    AND t.tgname IN (
      'trigger_record_ai_interpretation_insert',
      'trigger_record_ai_interpretation_update',
      'trigger_prevent_conversation_delete_with_messages',
      'trigger_prevent_official_document_delete',
      'trigger_no_evidence_records_delete',
      'trigger_no_evidence_sources_delete',
      'trigger_no_evidence_snapshots_delete',
      'trigger_no_evidence_attachments_delete',
      'trigger_no_ai_interpretation_delete',
      'trigger_no_evidence_parties_delete',
      'trigger_no_evidence_events_delete',
      'trigger_no_evidence_retention_delete',
      'trigger_prevent_message_document_unlink',
      'trigger_require_uploaded_document_hash',
      'trigger_restrict_document_evidence_update',
      'trigger_restrict_evidence_record_update',
      'trigger_restrict_evidence_source_update',
      'trigger_restrict_evidence_attachment_update',
      'trigger_restrict_evidence_party_update',
      'trigger_restrict_evidence_event_update',
      'trigger_restrict_evidence_retention_update',
      'trigger_restrict_ai_interpretation_update',
      'trigger_restrict_message_document_update',
      'trigger_restrict_evidence_snapshot_update',
      'trigger_prevent_official_storage_delete',
      'trigger_prevent_official_storage_update',
      'trigger_evidence_records_case',
      'trigger_evidence_sources_case',
      'trigger_evidence_snapshots_case',
      'trigger_evidence_attachments_case',
      'trigger_evidence_events_case',
      'trigger_evidence_retention_case',
      'trigger_message_documents_case',
      'trigger_evidence_parties_case',
      'trigger_ai_interpretation_case'
    )
)
SELECT
  CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM migration_2_objects WHERE present
    ) THEN 'rolled_back_completely'
    WHEN (
      SELECT count(*) FROM migration_2_objects WHERE kind = 'function' AND present
    ) = 15
    AND (
      SELECT count(*) FROM migration_2_objects WHERE kind = 'trigger' AND present
    ) = 35
    AND EXISTS (
      SELECT 1 FROM migration_2_objects
      WHERE name = 'public.message_ai_interpretation_versions' AND present
    ) THEN 'applied_completely'
    ELSE 'partially_applied'
  END AS migration_2_status,
  (SELECT count(*) FROM migration_2_objects WHERE kind = 'function' AND present) AS functions_present,
  (SELECT count(*) FROM migration_2_objects WHERE kind = 'trigger' AND present) AS triggers_present,
  to_regclass('public.message_ai_interpretation_versions') IS NOT NULL AS ai_versions_table_present,
  to_regclass('public.evidence_records') IS NOT NULL AS migration_1_evidence_records_present,
  EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'enforce_evidence_case_isolation'
      AND pg_get_functiondef(p.oid) LIKE '%TG_TABLE_NAME = ''evidence_attachments'' AND NEW.document_id%'
  ) AS broken_document_id_and_expression_present;
```

Do not run `/api/evidence/backfill-hashes` until you approve a production hash backfill. That route now requires `{ "confirm": true }`. New uploads already store SHA-256 of file bytes. Historical `pending` hashes remain until that controlled backfill.

## Storage and retention

Ordinary operations cannot delete or replace official evidence objects or files linked to official messages. Failed uploads and temporary inbox cleanup remain possible because those objects are not official evidence.

Authorized retention and account deletion will be a separate privileged procedure. It will require a recorded `evidence_retention_actions` row, a legal-hold check, and an explicit retention decision. Ordinary archive, disconnect, document delete, and account settings cannot perform that deletion.

## Environment

Vercel Production already has `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET`.

Also required on the server:

- `GMAIL_TOKEN_ENCRYPTION_KEY` — 32-byte hex or base64 key used to encrypt Gmail refresh tokens
- Optional `GMAIL_OAUTH_REDIRECT_URI`
- Optional `NEXT_PUBLIC_APP_URL` for notification deep links

Existing Postmark variables remain required for the current ingest path and neutral notices:

- `POSTMARK_SERVER_TOKEN`
- `POSTMARK_FROM_EMAIL`

Authorized redirect URIs:

- `https://myvow-parenting.vercel.app/api/gmail/oauth/callback`
- `http://localhost:3000/api/gmail/oauth/callback`

Authorized JavaScript origins are not required for this server-side authorization-code flow.

Local `.env.local` needs the same Gmail variables before Connect Gmail can start. Do not commit secrets.

## Deployment

1. Approve and apply the four migrations in the order above.
2. Set `GMAIL_TOKEN_ENCRYPTION_KEY` in Vercel Production and in local `.env.local`.
3. Deploy the application.
4. Confirm Settings → Communication Channels shows Connect Gmail.
5. Connect the dedicated parenting Gmail only after the migration is live.
6. Do not send live co-parent mail until you explicitly approve a send.

If Gmail is the selected channel and the connection is expired, disconnected, or otherwise unavailable, send stops and asks for reconnect or an explicit channel change. Postmark is used only when Gmail is not selected, or after the parent chooses Change to current case ingest email. Disconnecting Gmail keeps Gmail selected and does not switch sending to Postmark.

## Testing

Local checks that do not touch production data:

```bash
npx tsx lib/evidence/evidence-integrity.test.ts
npx tsx lib/communication/channels.test.ts
npx tsx lib/sage/original-message.test.ts
npx tsx lib/reports/communication-record.test.ts
npm run test:communication
npm run type-check
```

After the migration is applied, and only with approval:

1. Sign in and open Settings → Communication Channels.
2. Confirm Connect Gmail starts the Google consent screen.
3. Confirm archived conversations remain in the Communication Record.
4. Confirm a conversation with official messages cannot be deleted.
5. Confirm Documents delete cannot hide an official attachment.
6. Confirm an ordinary non-evidence document can still be deleted.
7. Confirm Download original email appears only when a captured source file exists.
8. Confirm Download approved snapshot is labeled separately from the original email.
9. Confirm an expired, disconnected, or failed Gmail connection does not send through Postmark while Gmail remains selected.
10. Sync authorized mail only after Gmail is connected. Do not send a live co-parent message unless you approve that send.

Ordinary deletion and archival never destroy official evidence. Authorized retention and account-deletion procedures will be handled separately.
