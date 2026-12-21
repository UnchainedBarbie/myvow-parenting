-- Distinguish approved outbound snapshots from transmitted original emails.

CREATE UNIQUE INDEX IF NOT EXISTS evidence_snapshots_message_uidx
  ON public.evidence_snapshots (message_id)
  WHERE message_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
