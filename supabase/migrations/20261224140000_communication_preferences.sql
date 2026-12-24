-- Private communication preferences, deferred notices, and scheduled outgoing sends.
-- Additive. Does not drop legacy columns, rewrite Messages, or backfill production records.
-- Authenticated parents may read their own scheduled rows. Mutations go through the service role.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS sending_delay_minutes integer NOT NULL DEFAULT 0;

DO LANGUAGE plpgsql $comm_prefs_delay$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_sending_delay_minutes_check'
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_sending_delay_minutes_check
      CHECK (sending_delay_minutes IN (0, 5, 15, 30, 60));
  END IF;
END
$comm_prefs_delay$;

ALTER TABLE public.parent_notifications
  ADD COLUMN IF NOT EXISTS deferred_until timestamptz;

ALTER TABLE public.parent_notifications
  ADD COLUMN IF NOT EXISTS hold_reason text;

ALTER TABLE public.parent_notifications
  ADD COLUMN IF NOT EXISTS email_pending boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_parent_notifications_deferred
  ON public.parent_notifications (user_id, deferred_until)
  WHERE deferred_until IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.scheduled_outgoing_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  sage_item_id uuid,
  proposal_index integer,
  proposal_id text,
  approved_text text NOT NULL,
  approved_text_hash text NOT NULL,
  recipient_email text NOT NULL,
  routing_email text,
  subject text,
  conversation_id uuid,
  email_thread_id text,
  sending_channel text,
  communication_platform text,
  send_attempt_id text NOT NULL,
  review_receipt text,
  review_status text NOT NULL,
  approval_source text NOT NULL,
  approved_at timestamptz NOT NULL,
  urgent boolean NOT NULL DEFAULT false,
  scheduled_for timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled',
  hold_reason text,
  last_error text,
  result_message_id uuid,
  claimed_at timestamptz,
  claim_token text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scheduled_outgoing_sends_status_check
    CHECK (status IN ('scheduled', 'held', 'sending', 'sent', 'cancelled', 'failed', 'uncertain', 'superseded')),
  CONSTRAINT scheduled_outgoing_sends_review_status_check
    CHECK (review_status IN ('reviewed', 'review_unavailable', 'unavailable_acknowledged', 'edited_unreviewed_acknowledged')),
  CONSTRAINT scheduled_outgoing_sends_approval_source_check
    CHECK (approval_source IN ('sage', 'messages'))
);

ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS approved_text_hash text;
ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS review_receipt text;
ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS review_status text;
ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS approval_source text;
ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE public.scheduled_outgoing_sends
  ADD COLUMN IF NOT EXISTS claim_token text;

CREATE UNIQUE INDEX IF NOT EXISTS scheduled_outgoing_sends_one_open_proposal
  ON public.scheduled_outgoing_sends (user_id, sage_item_id, proposal_index)
  WHERE status IN ('scheduled', 'held', 'sending')
    AND sage_item_id IS NOT NULL
    AND proposal_index IS NOT NULL;

DROP INDEX IF EXISTS public.scheduled_outgoing_sends_one_open_attempt;
CREATE UNIQUE INDEX IF NOT EXISTS scheduled_outgoing_sends_attempt_once
  ON public.scheduled_outgoing_sends (user_id, send_attempt_id);

CREATE INDEX IF NOT EXISTS idx_scheduled_outgoing_sends_due
  ON public.scheduled_outgoing_sends (status, scheduled_for);

CREATE INDEX IF NOT EXISTS idx_scheduled_outgoing_sends_sending
  ON public.scheduled_outgoing_sends (status, claimed_at)
  WHERE status = 'sending';

CREATE OR REPLACE FUNCTION public.scheduled_outgoing_sends_protect_snapshot()
RETURNS trigger
AS $protect_snapshot$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.case_id IS DISTINCT FROM OLD.case_id
      OR NEW.sage_item_id IS DISTINCT FROM OLD.sage_item_id
      OR NEW.proposal_index IS DISTINCT FROM OLD.proposal_index
      OR NEW.proposal_id IS DISTINCT FROM OLD.proposal_id
      OR NEW.approved_text IS DISTINCT FROM OLD.approved_text
      OR NEW.approved_text_hash IS DISTINCT FROM OLD.approved_text_hash
      OR NEW.recipient_email IS DISTINCT FROM OLD.recipient_email
      OR NEW.routing_email IS DISTINCT FROM OLD.routing_email
      OR NEW.sending_channel IS DISTINCT FROM OLD.sending_channel
      OR NEW.communication_platform IS DISTINCT FROM OLD.communication_platform
      OR NEW.send_attempt_id IS DISTINCT FROM OLD.send_attempt_id
      OR NEW.review_receipt IS DISTINCT FROM OLD.review_receipt
      OR NEW.review_status IS DISTINCT FROM OLD.review_status
      OR NEW.approval_source IS DISTINCT FROM OLD.approval_source
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
      OR NEW.subject IS DISTINCT FROM OLD.subject
      OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
      OR NEW.email_thread_id IS DISTINCT FROM OLD.email_thread_id
      OR NEW.urgent IS DISTINCT FROM OLD.urgent
    THEN
      RAISE EXCEPTION 'Approved scheduled-send fields cannot be changed';
    END IF;
    IF OLD.status = 'uncertain' AND NEW.status NOT IN ('uncertain', 'sent') THEN
      RAISE EXCEPTION 'An uncertain scheduled send can only be reconciled as sent';
    END IF;
    IF OLD.status IN ('cancelled', 'superseded', 'sent')
      AND NEW.status IS DISTINCT FROM OLD.status
    THEN
      RAISE EXCEPTION 'A completed or cancelled scheduled send cannot change status';
    END IF;
    IF OLD.status = 'cancelled' AND NEW.status = 'sending' THEN
      RAISE EXCEPTION 'A cancelled scheduled send cannot be claimed';
    END IF;
  END IF;
  RETURN NEW;
END;
$protect_snapshot$
LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS scheduled_outgoing_sends_protect_snapshot ON public.scheduled_outgoing_sends;
CREATE TRIGGER scheduled_outgoing_sends_protect_snapshot
  BEFORE UPDATE ON public.scheduled_outgoing_sends
  FOR EACH ROW
  EXECUTE FUNCTION public.scheduled_outgoing_sends_protect_snapshot();

CREATE OR REPLACE FUNCTION public.claim_scheduled_outgoing_send(p_id uuid, p_claim_token text, p_now timestamptz)
RETURNS SETOF public.scheduled_outgoing_sends
AS $claim_scheduled_send$
BEGIN
  RETURN QUERY
  UPDATE public.scheduled_outgoing_sends
  SET status = 'sending',
      claimed_at = p_now,
      claim_token = p_claim_token,
      updated_at = p_now
  WHERE id = p_id
    AND status = 'scheduled'
    AND scheduled_for <= p_now
  RETURNING *;
END;
$claim_scheduled_send$
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public;

CREATE OR REPLACE FUNCTION public.cancel_scheduled_outgoing_send(p_id uuid, p_user_id uuid, p_now timestamptz)
RETURNS SETOF public.scheduled_outgoing_sends
AS $cancel_scheduled_send$
BEGIN
  RETURN QUERY
  UPDATE public.scheduled_outgoing_sends
  SET status = 'cancelled',
      updated_at = p_now
  WHERE id = p_id
    AND user_id = p_user_id
    AND status IN ('scheduled', 'held')
  RETURNING *;
END;
$cancel_scheduled_send$
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public;

REVOKE ALL ON FUNCTION public.claim_scheduled_outgoing_send(uuid, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_scheduled_outgoing_send(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_scheduled_outgoing_send(uuid, text, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION public.cancel_scheduled_outgoing_send(uuid, uuid, timestamptz) FROM anon;
REVOKE ALL ON FUNCTION public.claim_scheduled_outgoing_send(uuid, text, timestamptz) FROM authenticated;
REVOKE ALL ON FUNCTION public.cancel_scheduled_outgoing_send(uuid, uuid, timestamptz) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.claim_scheduled_outgoing_send(uuid, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_scheduled_outgoing_send(uuid, uuid, timestamptz) TO service_role;

DO LANGUAGE plpgsql $comm_prefs_privs$
DECLARE
  claim_sig text := 'public.claim_scheduled_outgoing_send(uuid, text, timestamptz)';
  cancel_sig text := 'public.cancel_scheduled_outgoing_send(uuid, uuid, timestamptz)';
  public_execute boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
    WHERE n.nspname = 'public'
      AND p.proname IN ('claim_scheduled_outgoing_send', 'cancel_scheduled_outgoing_send')
      AND a.grantee = 0
      AND a.privilege_type = 'EXECUTE'
  ) INTO public_execute;

  IF public_execute
    OR has_function_privilege('anon', claim_sig, 'EXECUTE')
    OR has_function_privilege('authenticated', claim_sig, 'EXECUTE')
    OR has_function_privilege('anon', cancel_sig, 'EXECUTE')
    OR has_function_privilege('authenticated', cancel_sig, 'EXECUTE')
  THEN
    RAISE EXCEPTION 'claim and cancel scheduled-send functions must not be executable by PUBLIC, anon, or authenticated';
  END IF;
  IF NOT has_function_privilege('service_role', claim_sig, 'EXECUTE')
    OR NOT has_function_privilege('service_role', cancel_sig, 'EXECUTE')
  THEN
    RAISE EXCEPTION 'claim and cancel scheduled-send functions must be executable by service_role';
  END IF;
END
$comm_prefs_privs$;

ALTER TABLE public.scheduled_outgoing_sends ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scheduled_outgoing_sends_owner ON public.scheduled_outgoing_sends;
DROP POLICY IF EXISTS scheduled_outgoing_sends_owner_select ON public.scheduled_outgoing_sends;
CREATE POLICY scheduled_outgoing_sends_owner_select ON public.scheduled_outgoing_sends
  FOR SELECT
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.case_members
      WHERE case_members.case_id = scheduled_outgoing_sends.case_id
        AND case_members.user_id = auth.uid()
        AND case_members.role = 'parent'
        AND COALESCE(case_members.membership_status, 'active') = 'active'
    )
  );

REVOKE ALL ON public.scheduled_outgoing_sends FROM authenticated;
GRANT SELECT ON public.scheduled_outgoing_sends TO authenticated;
GRANT ALL ON public.scheduled_outgoing_sends TO service_role;

NOTIFY pgrst, 'reload schema';
