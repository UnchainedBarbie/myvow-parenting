-- Provider-independent evidence safeguards, source storage, and account-level Gmail connections.
-- Additive only. Existing messages, conversations, documents, and intake rows stay in place.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Message immutability -------------------------------------------------------

CREATE OR REPLACE FUNCTION public.hash_message_content()
RETURNS TRIGGER AS $$
BEGIN
  NEW.content_hash := encode(sha256(convert_to(NEW.original_content, 'UTF8')), 'hex');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_hash_message ON public.messages;
CREATE TRIGGER trigger_hash_message
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.hash_message_content();

CREATE OR REPLACE FUNCTION public.prevent_message_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Messages cannot be deleted. This is an immutable audit log.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_no_message_delete ON public.messages;
CREATE TRIGGER trigger_no_message_delete
  BEFORE DELETE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.prevent_message_delete();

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
    RAISE EXCEPTION 'Record exclusion provenance cannot be modified.';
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

DROP TRIGGER IF EXISTS trigger_restrict_message_update ON public.messages;
CREATE TRIGGER trigger_restrict_message_update
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.restrict_message_update();

-- Official attachments -------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prevent_official_attachment_hide()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.message_documents WHERE document_id = OLD.id
    ) THEN
      RAISE EXCEPTION 'Official communication attachments cannot be deleted.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_official_attachment_hide ON public.documents;
CREATE TRIGGER trigger_prevent_official_attachment_hide
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.prevent_official_attachment_hide();

-- Evidence repository --------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.evidence_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  conversation_id uuid REFERENCES public.conversations(id),
  message_id uuid REFERENCES public.messages(id),
  communication_id text,
  retention_class text NOT NULL CHECK (retention_class IN (
    'official_communication',
    'platform_admin',
    'supporting_attachment',
    'generated_export'
  )),
  source_status text NOT NULL CHECK (source_status IN (
    'captured_original',
    'approved_snapshot',
    'stored_text_only',
    'source_unavailable'
  )),
  legal_hold boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.evidence_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_record_id uuid NOT NULL REFERENCES public.evidence_records(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  provider text NOT NULL,
  provider_message_id text,
  rfc_message_id text,
  thread_id text,
  storage_path text,
  sha256 text,
  captured_at timestamptz NOT NULL DEFAULT now(),
  source_status text NOT NULL CHECK (source_status IN (
    'captured_original',
    'approved_snapshot',
    'stored_text_only',
    'source_unavailable'
  )),
  UNIQUE (case_id, provider, provider_message_id)
);

CREATE TABLE IF NOT EXISTS public.evidence_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_record_id uuid NOT NULL REFERENCES public.evidence_records(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  message_id uuid REFERENCES public.messages(id),
  storage_path text NOT NULL,
  sha256 text NOT NULL,
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.evidence_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_source_id uuid NOT NULL REFERENCES public.evidence_sources(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  document_id uuid REFERENCES public.documents(id),
  file_name text NOT NULL,
  mime_type text,
  storage_path text NOT NULL,
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.evidence_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_source_id uuid NOT NULL REFERENCES public.evidence_sources(id),
  role text NOT NULL CHECK (role IN ('from', 'to', 'cc', 'bcc', 'reply_to')),
  address text NOT NULL,
  display_name text,
  sent_at timestamptz,
  received_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.evidence_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_record_id uuid NOT NULL REFERENCES public.evidence_records(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  event_type text NOT NULL CHECK (event_type IN (
    'submission',
    'review',
    'acceptance',
    'revision',
    'rejection',
    'transmission',
    'delivery',
    'bounce',
    'verification'
  )),
  provider text,
  provider_event_id text,
  detail text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.evidence_retention_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  evidence_record_id uuid NOT NULL REFERENCES public.evidence_records(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  action text NOT NULL,
  actor_user_id uuid,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS evidence_records_message_uidx
  ON public.evidence_records (message_id)
  WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS evidence_records_case_idx ON public.evidence_records (case_id, created_at);
CREATE INDEX IF NOT EXISTS evidence_records_message_idx ON public.evidence_records (message_id);
CREATE INDEX IF NOT EXISTS evidence_sources_rfc_idx ON public.evidence_sources (case_id, rfc_message_id);

-- Account-level Gmail connections -------------------------------------------

CREATE TABLE IF NOT EXISTS public.gmail_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  gmail_address text NOT NULL,
  encrypted_refresh_token text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}',
  history_id text,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired', 'disconnected')),
  last_sync_at timestamptz,
  last_error text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, case_id)
);

CREATE TABLE IF NOT EXISTS public.gmail_oauth_states (
  state text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  code_verifier text NOT NULL,
  redirect_uri text NOT NULL,
  client_kind text NOT NULL DEFAULT 'web' CHECK (client_kind IN ('web', 'ios', 'android')),
  return_to text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.gmail_sync_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.gmail_connections(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  event_type text NOT NULL,
  provider_message_id text,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Civil Communicator tracking. Does not change any external registration. ---

CREATE TABLE IF NOT EXISTS public.civil_communicator_senders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  email text NOT NULL CHECK (email = lower(email)),
  confirmed_by uuid REFERENCES public.users(id),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, email)
);

CREATE TABLE IF NOT EXISTS public.civil_communicator_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  message_id uuid REFERENCES public.messages(id),
  evidence_record_id uuid REFERENCES public.evidence_records(id),
  comm_id text,
  status text NOT NULL CHECK (status IN (
    'verification',
    'submitted',
    'accepted',
    'revision',
    'rejected',
    'unknown'
  )),
  subject text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Label existing official messages as stored text. Do not invent source files.

INSERT INTO public.evidence_records (
  case_id, conversation_id, message_id, communication_id, retention_class, source_status
)
SELECT
  m.case_id,
  m.conversation_id,
  m.id,
  m.id::text,
  'official_communication',
  'stored_text_only'
FROM public.messages m
WHERE NOT EXISTS (
  SELECT 1 FROM public.evidence_records e WHERE e.message_id = m.id
);

-- Private evidence bucket. Objects are reached only through service-role routes.

INSERT INTO storage.buckets (id, name, public)
VALUES ('evidence', 'evidence', false)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.evidence_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence_retention_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gmail_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gmail_oauth_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gmail_sync_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.civil_communicator_senders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.civil_communicator_reviews ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
