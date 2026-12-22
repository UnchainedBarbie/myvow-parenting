-- Co-parent identity, external participation, and historical replacement.
-- Additive. Does not delete evidence, send invitations, or rewrite stored communications.
-- Apply only after the read-only preflight queries succeed.

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS first_name text;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS last_name text;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS civil_communicator_author_name text;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS participation_kind text;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS membership_status text NOT NULL DEFAULT 'active';

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS historical_user_id uuid REFERENCES public.users(id);

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS replaced_at timestamptz;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS replaced_by_member_id uuid REFERENCES public.case_members(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'case_members_participation_kind_check'
  ) THEN
    ALTER TABLE public.case_members
      ADD CONSTRAINT case_members_participation_kind_check
      CHECK (participation_kind IS NULL OR participation_kind IN ('external', 'registered'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'case_members_membership_status_check'
  ) THEN
    ALTER TABLE public.case_members
      ADD CONSTRAINT case_members_membership_status_check
      CHECK (membership_status IN ('active', 'replaced'));
  END IF;
END $$;

-- One active unlinked co-parent per family.
-- Replaced co-parents stay outside this index because membership_status is replaced.
-- Other family member types stay outside this index because role is not parent.
-- Production may not have child_id yet. Kid rows stay outside the index when that column exists.
DROP INDEX IF EXISTS case_members_one_invited_coparent_per_case;
DROP INDEX IF EXISTS case_members_one_invited_per_case;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'case_members'
      AND column_name = 'child_id'
  ) THEN
    EXECUTE $index$
      CREATE UNIQUE INDEX IF NOT EXISTS case_members_one_active_unlinked_coparent_per_case
        ON public.case_members (case_id)
        WHERE user_id IS NULL
          AND child_id IS NULL
          AND role = 'parent'
          AND COALESCE(membership_status, 'active') = 'active'
    $index$;
  ELSE
    EXECUTE $index$
      CREATE UNIQUE INDEX IF NOT EXISTS case_members_one_active_unlinked_coparent_per_case
        ON public.case_members (case_id)
        WHERE user_id IS NULL
          AND role = 'parent'
          AND COALESCE(membership_status, 'active') = 'active'
    $index$;
  END IF;
END $$;

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS record_exclusion_reason text;

COMMENT ON COLUMN public.documents.record_exclusion_reason IS
  'Current official-report inclusion state. A non-empty value omits this file from official reports. The file and evidence stay stored. Historical exclusion and correction events are append-only.';

COMMENT ON COLUMN public.messages.record_exclusion_reason IS
  'Current official-report inclusion state. A non-empty value omits this communication from official reports. Original content, sender, recipient, and evidence stay stored. Historical exclusion and correction events are append-only.';

CREATE TABLE IF NOT EXISTS public.record_exclusion_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  record_kind text NOT NULL CHECK (record_kind IN ('message', 'document')),
  record_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('exclude', 'restore')),
  reason text NOT NULL,
  actor_user_id uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS record_exclusion_events_record_idx
  ON public.record_exclusion_events (case_id, record_kind, record_id, created_at);

COMMENT ON TABLE public.record_exclusion_events IS
  'Append-only history of official-report exclusions and corrections. Rows are never updated or deleted.';

ALTER TABLE public.record_exclusion_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.prevent_record_exclusion_event_change()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Record exclusion events cannot be changed or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_record_exclusion_event_update ON public.record_exclusion_events;
CREATE TRIGGER trigger_prevent_record_exclusion_event_update
  BEFORE UPDATE ON public.record_exclusion_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_record_exclusion_event_change();

DROP TRIGGER IF EXISTS trigger_prevent_record_exclusion_event_delete ON public.record_exclusion_events;
CREATE TRIGGER trigger_prevent_record_exclusion_event_delete
  BEFORE DELETE ON public.record_exclusion_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_record_exclusion_event_change();

-- Evidence integrity checks below match the deployed restrict_message_update()
-- from 20261220190000_evidence_phase1_clarifications.sql.
-- The only change is report-inclusion state: a first exclusion may be recorded,
-- and a confirmed test-record exclusion may be restored. Civil Communicator
-- notice exclusions stay frozen after they are first set. Original content,
-- sender, recipient, hashes, and evidence identifiers stay immutable.
CREATE OR REPLACE FUNCTION public.restrict_message_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Message identity cannot be modified.';
  END IF;
  IF NEW.case_id IS DISTINCT FROM OLD.case_id THEN
    RAISE EXCEPTION 'Message case association cannot be modified.';
  END IF;
  IF NEW.direction IS DISTINCT FROM OLD.direction THEN
    RAISE EXCEPTION 'Message direction cannot be modified.';
  END IF;
  IF NEW.sender_id IS DISTINCT FROM OLD.sender_id THEN
    RAISE EXCEPTION 'Message sender cannot be modified.';
  END IF;
  IF NEW.sender_external_email IS DISTINCT FROM OLD.sender_external_email THEN
    RAISE EXCEPTION 'Message sender address cannot be modified.';
  END IF;
  IF NEW.original_content IS DISTINCT FROM OLD.original_content THEN
    RAISE EXCEPTION 'Original message content cannot be modified.';
  END IF;
  IF NEW.content_hash IS DISTINCT FROM OLD.content_hash THEN
    RAISE EXCEPTION 'Original message hash cannot be modified.';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Message timestamp cannot be modified.';
  END IF;
  IF OLD.conversation_id IS NOT NULL AND NEW.conversation_id IS DISTINCT FROM OLD.conversation_id THEN
    RAISE EXCEPTION 'Message conversation association cannot be modified.';
  END IF;
  IF OLD.recipient_email IS NOT NULL AND NEW.recipient_email IS DISTINCT FROM OLD.recipient_email THEN
    RAISE EXCEPTION 'Message recipient cannot be modified.';
  END IF;
  IF OLD.recipient_cc IS NOT NULL AND NEW.recipient_cc IS DISTINCT FROM OLD.recipient_cc THEN
    RAISE EXCEPTION 'Message recipient copy list cannot be modified.';
  END IF;
  IF OLD.email_message_id IS NOT NULL AND NEW.email_message_id IS DISTINCT FROM OLD.email_message_id THEN
    RAISE EXCEPTION 'External communication identifier cannot be modified.';
  END IF;
  IF OLD.external_comm_id IS NOT NULL AND NEW.external_comm_id IS DISTINCT FROM OLD.external_comm_id THEN
    RAISE EXCEPTION 'External communication identifier cannot be modified.';
  END IF;
  IF OLD.external_message_id IS NOT NULL AND NEW.external_message_id IS DISTINCT FROM OLD.external_message_id THEN
    RAISE EXCEPTION 'External communication identifier cannot be modified.';
  END IF;
  IF OLD.has_attachments IS TRUE AND NEW.has_attachments IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Recorded attachment provenance cannot be removed.';
  END IF;
  IF NEW.record_exclusion_reason IS DISTINCT FROM OLD.record_exclusion_reason THEN
    IF COALESCE(btrim(OLD.record_exclusion_reason), '') = ''
       AND NEW.record_exclusion_reason LIKE '%This notice is preserved as evidence and is not a co-parent communication.' THEN
      NULL;
    ELSIF COALESCE(btrim(OLD.record_exclusion_reason), '') = ''
          AND EXISTS (
            SELECT 1
            FROM public.record_exclusion_events
            WHERE case_id = NEW.case_id
              AND record_kind = 'message'
              AND record_id = NEW.id
              AND action = 'exclude'
              AND reason = NEW.record_exclusion_reason
              AND created_at >= transaction_timestamp()
          ) THEN
      NULL;
    ELSIF btrim(OLD.record_exclusion_reason) = 'Excluded as a confirmed test record. The original evidence remains stored.'
          AND COALESCE(btrim(NEW.record_exclusion_reason), '') = ''
          AND EXISTS (
            SELECT 1
            FROM public.record_exclusion_events
            WHERE case_id = NEW.case_id
              AND record_kind = 'message'
              AND record_id = NEW.id
              AND action = 'restore'
              AND created_at >= transaction_timestamp()
          ) THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Record exclusion provenance cannot be modified.';
    END IF;
  END IF;
  IF OLD.approved_at IS NOT NULL AND NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
    RAISE EXCEPTION 'Message approval timestamp cannot be modified.';
  END IF;
  IF OLD.send_attempt_id IS NOT NULL AND NEW.send_attempt_id IS DISTINCT FROM OLD.send_attempt_id THEN
    RAISE EXCEPTION 'Send attempt identifier cannot be modified.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.restrict_document_exclusion_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.record_exclusion_reason IS DISTINCT FROM OLD.record_exclusion_reason THEN
    IF COALESCE(btrim(OLD.record_exclusion_reason), '') = ''
       AND EXISTS (
         SELECT 1
         FROM public.record_exclusion_events
         WHERE case_id = NEW.case_id
           AND record_kind = 'document'
           AND record_id = NEW.id
           AND action = 'exclude'
           AND reason = NEW.record_exclusion_reason
           AND created_at >= transaction_timestamp()
       ) THEN
      NULL;
    ELSIF btrim(OLD.record_exclusion_reason) = 'Excluded as a confirmed test record. The original evidence remains stored.'
          AND COALESCE(btrim(NEW.record_exclusion_reason), '') = ''
          AND EXISTS (
            SELECT 1
            FROM public.record_exclusion_events
            WHERE case_id = NEW.case_id
              AND record_kind = 'document'
              AND record_id = NEW.id
              AND action = 'restore'
              AND created_at >= transaction_timestamp()
          ) THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Document exclusion provenance cannot be modified.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_restrict_document_exclusion_update ON public.documents;
CREATE TRIGGER trigger_restrict_document_exclusion_update
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.restrict_document_exclusion_update();

CREATE OR REPLACE FUNCTION public.set_record_report_exclusion(
  p_case_id uuid,
  p_actor_id uuid,
  p_record_kind text,
  p_record_id uuid,
  p_action text,
  p_reason text
) RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_current text;
  v_test_reason constant text := 'Excluded as a confirmed test record. The original evidence remains stored.';
BEGIN
  IF p_case_id IS NULL OR p_actor_id IS NULL OR p_record_id IS NULL THEN
    RAISE EXCEPTION 'A signed-in parent must identify the family and the record.';
  END IF;
  IF p_record_kind NOT IN ('message', 'document') THEN
    RAISE EXCEPTION 'Report exclusion applies only to stored communications and documents.';
  END IF;
  IF p_action NOT IN ('exclude', 'restore') THEN
    RAISE EXCEPTION 'Use exclude or restore.';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Enter a reason.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.case_members
    WHERE case_id = p_case_id
      AND user_id = p_actor_id
      AND role = 'parent'
      AND COALESCE(membership_status, 'active') = 'active'
  ) THEN
    RAISE EXCEPTION 'Only an active parent on this family can change report inclusion.';
  END IF;

  IF p_record_kind = 'message' THEN
    SELECT record_exclusion_reason INTO v_current
    FROM public.messages
    WHERE id = p_record_id AND case_id = p_case_id
    FOR UPDATE;
  ELSE
    SELECT record_exclusion_reason INTO v_current
    FROM public.documents
    WHERE id = p_record_id AND case_id = p_case_id
    FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That record is not on this family.';
  END IF;

  IF p_action = 'exclude' THEN
    IF COALESCE(btrim(v_current), '') <> '' THEN
      RETURN false;
    END IF;
  ELSE
    IF btrim(COALESCE(v_current, '')) IS DISTINCT FROM v_test_reason THEN
      RAISE EXCEPTION 'Only a confirmed test-record exclusion can be corrected.';
    END IF;
  END IF;

  INSERT INTO public.record_exclusion_events (
    case_id, record_kind, record_id, action, reason, actor_user_id
  ) VALUES (
    p_case_id, p_record_kind, p_record_id, p_action, v_reason, p_actor_id
  );

  IF p_action = 'exclude' THEN
    IF p_record_kind = 'message' THEN
      UPDATE public.messages
      SET record_exclusion_reason = v_reason
      WHERE id = p_record_id AND case_id = p_case_id;
    ELSE
      UPDATE public.documents
      SET record_exclusion_reason = v_reason
      WHERE id = p_record_id AND case_id = p_case_id;
    END IF;
  ELSE
    IF p_record_kind = 'message' THEN
      UPDATE public.messages
      SET record_exclusion_reason = NULL
      WHERE id = p_record_id AND case_id = p_case_id;
    ELSE
      UPDATE public.documents
      SET record_exclusion_reason = NULL
      WHERE id = p_record_id AND case_id = p_case_id;
    END IF;
  END IF;
  RETURN true;
END;
$$;

DROP FUNCTION IF EXISTS public.replace_case_coparent(uuid, uuid, text, text, text, text, text, uuid[], uuid[]);

CREATE OR REPLACE FUNCTION public.replace_case_coparent(
  p_case_id uuid,
  p_actor_id uuid,
  p_expected_member_id uuid,
  p_first_name text,
  p_last_name text,
  p_display_name text,
  p_external_email text,
  p_author_name text,
  p_message_ids uuid[],
  p_document_ids uuid[]
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_current public.case_members%ROWTYPE;
  v_new_id uuid;
  v_email text := NULLIF(lower(btrim(COALESCE(p_external_email, ''))), '');
  v_display text := btrim(COALESCE(p_display_name, ''));
  v_msg uuid;
  v_doc uuid;
  v_excluded_messages integer := 0;
  v_excluded_documents integer := 0;
  v_test_reason constant text := 'Excluded as a confirmed test record. The original evidence remains stored.';
BEGIN
  IF p_case_id IS NULL OR p_actor_id IS NULL OR p_expected_member_id IS NULL THEN
    RAISE EXCEPTION 'Replacement requires a signed-in family owner and the current co-parent membership.';
  END IF;
  IF v_display = '' THEN
    RAISE EXCEPTION 'Enter a first name, last name, or display name.';
  END IF;

  PERFORM 1
  FROM public.cases
  WHERE id = p_case_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That family could not be locked for replacement.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.case_members
    WHERE case_id = p_case_id
      AND user_id = p_actor_id
      AND role = 'parent'
      AND is_primary IS TRUE
      AND COALESCE(membership_status, 'active') = 'active'
  ) THEN
    RAISE EXCEPTION 'Only the family account owner can replace the co-parent.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'case_members'
      AND column_name = 'child_id'
  ) THEN
    SELECT *
    INTO v_current
    FROM public.case_members
    WHERE case_id = p_case_id
      AND role = 'parent'
      AND child_id IS NULL
      AND COALESCE(membership_status, 'active') = 'active'
      AND user_id IS DISTINCT FROM p_actor_id
    ORDER BY joined_at, id
    LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT *
    INTO v_current
    FROM public.case_members
    WHERE case_id = p_case_id
      AND role = 'parent'
      AND COALESCE(membership_status, 'active') = 'active'
      AND user_id IS DISTINCT FROM p_actor_id
    ORDER BY joined_at, id
    LIMIT 1
    FOR UPDATE;
  END IF;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'There is no active co-parent to replace.';
  END IF;
  IF v_current.id IS DISTINCT FROM p_expected_member_id THEN
    RAISE EXCEPTION 'The current co-parent changed. Reload and confirm the replacement again.';
  END IF;
  IF v_current.membership_status IS NOT NULL AND v_current.membership_status = 'replaced' THEN
    RAISE EXCEPTION 'The current co-parent changed. Reload and confirm the replacement again.';
  END IF;

  UPDATE public.case_members
  SET membership_status = 'replaced',
      is_participating = false,
      historical_user_id = COALESCE(v_current.user_id, v_current.historical_user_id),
      user_id = NULL,
      invitation_token_hash = NULL,
      invitation_expires_at = NULL,
      replaced_at = now()
  WHERE id = v_current.id
    AND case_id = p_case_id;

  INSERT INTO public.case_members (
    case_id,
    user_id,
    role,
    is_primary,
    is_participating,
    invitation_status,
    membership_status,
    participation_kind,
    first_name,
    last_name,
    display_name,
    invited_name,
    external_email,
    civil_communicator_author_name
  ) VALUES (
    p_case_id,
    NULL,
    'parent',
    false,
    false,
    'not_invited',
    'active',
    'external',
    NULLIF(btrim(COALESCE(p_first_name, '')), ''),
    NULLIF(btrim(COALESCE(p_last_name, '')), ''),
    v_display,
    v_display,
    v_email,
    NULLIF(btrim(COALESCE(p_author_name, '')), '')
  )
  RETURNING id INTO v_new_id;

  UPDATE public.case_members
  SET replaced_by_member_id = v_new_id
  WHERE id = v_current.id
    AND case_id = p_case_id;

  DELETE FROM public.case_member_emails
  WHERE case_id = p_case_id
    AND case_member_id = v_current.id;

  IF v_email IS NOT NULL THEN
    INSERT INTO public.case_member_emails (case_id, case_member_id, email, is_reply)
    VALUES (p_case_id, v_new_id, v_email, true);
  END IF;

  IF p_message_ids IS NOT NULL THEN
    FOREACH v_msg IN ARRAY p_message_ids LOOP
      IF public.set_record_report_exclusion(
        p_case_id, p_actor_id, 'message', v_msg, 'exclude', v_test_reason
      ) THEN
        v_excluded_messages := v_excluded_messages + 1;
      END IF;
    END LOOP;
  END IF;

  IF p_document_ids IS NOT NULL THEN
    FOREACH v_doc IN ARRAY p_document_ids LOOP
      IF public.set_record_report_exclusion(
        p_case_id, p_actor_id, 'document', v_doc, 'exclude', v_test_reason
      ) THEN
        v_excluded_documents := v_excluded_documents + 1;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'previous_member_id', v_current.id,
    'previous_user_id', v_current.user_id,
    'replacement_member_id', v_new_id,
    'excluded_messages', v_excluded_messages,
    'excluded_documents', v_excluded_documents
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_record_report_exclusion(uuid, uuid, text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_record_report_exclusion(uuid, uuid, text, uuid, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.set_record_report_exclusion(uuid, uuid, text, uuid, text, text) FROM authenticated;
REVOKE ALL ON FUNCTION public.replace_case_coparent(uuid, uuid, uuid, text, text, text, text, text, uuid[], uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.replace_case_coparent(uuid, uuid, uuid, text, text, text, text, text, uuid[], uuid[]) FROM anon;
REVOKE ALL ON FUNCTION public.replace_case_coparent(uuid, uuid, uuid, text, text, text, text, text, uuid[], uuid[]) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.set_record_report_exclusion(uuid, uuid, text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.replace_case_coparent(uuid, uuid, uuid, text, text, text, text, text, uuid[], uuid[]) TO service_role;

NOTIFY pgrst, 'reload schema';
