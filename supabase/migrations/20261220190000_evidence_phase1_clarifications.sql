-- Phase 1 clarifications. Additive. Triggers run for the service role as well as user JWTs.
-- Safe to rerun: objects use IF NOT EXISTS, CREATE OR REPLACE, DROP TRIGGER IF EXISTS,
-- and the AI-interpretation backfill inserts only missing version-1 rows.

CREATE TABLE IF NOT EXISTS public.message_ai_interpretation_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id),
  version integer NOT NULL,
  ai_rewritten_content text,
  ai_classification text,
  created_by uuid,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, version)
);

CREATE OR REPLACE FUNCTION public.record_ai_interpretation_version()
RETURNS TRIGGER AS $$
DECLARE
  next_version integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.message_ai_interpretation_versions (
      message_id, version, ai_rewritten_content, ai_classification, reason
    ) VALUES (
      NEW.id, 1, NEW.ai_rewritten_content, NEW.ai_classification::text, 'initial'
    );
    RETURN NEW;
  END IF;

  IF NEW.ai_rewritten_content IS DISTINCT FROM OLD.ai_rewritten_content
     OR NEW.ai_classification IS DISTINCT FROM OLD.ai_classification THEN
    SELECT COALESCE(MAX(version), 0) + 1
      INTO next_version
      FROM public.message_ai_interpretation_versions
     WHERE message_id = NEW.id;
    INSERT INTO public.message_ai_interpretation_versions (
      message_id, version, ai_rewritten_content, ai_classification, reason
    ) VALUES (
      NEW.id,
      next_version,
      NEW.ai_rewritten_content,
      NEW.ai_classification::text,
      'correction'
    );
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_record_ai_interpretation_insert ON public.messages;
CREATE TRIGGER trigger_record_ai_interpretation_insert
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.record_ai_interpretation_version();

DROP TRIGGER IF EXISTS trigger_record_ai_interpretation_update ON public.messages;
CREATE TRIGGER trigger_record_ai_interpretation_update
  AFTER UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.record_ai_interpretation_version();

-- Original communications stay immutable. AI interpretations may be corrected;
-- each correction is preserved in message_ai_interpretation_versions.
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

CREATE OR REPLACE FUNCTION public.prevent_conversation_delete_with_messages()
RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.messages WHERE conversation_id = OLD.id) THEN
    RAISE EXCEPTION 'Conversations with official messages cannot be deleted.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_conversation_delete_with_messages ON public.conversations;
CREATE TRIGGER trigger_prevent_conversation_delete_with_messages
  BEFORE DELETE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_conversation_delete_with_messages();

CREATE OR REPLACE FUNCTION public.prevent_official_document_delete()
RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.message_documents WHERE document_id = OLD.id) THEN
    RAISE EXCEPTION 'Official communication attachments cannot be deleted.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_official_document_delete ON public.documents;
CREATE TRIGGER trigger_prevent_official_document_delete
  BEFORE DELETE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.prevent_official_document_delete();

CREATE OR REPLACE FUNCTION public.prevent_evidence_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Official evidence cannot be deleted by ordinary operations.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_no_evidence_records_delete ON public.evidence_records;
CREATE TRIGGER trigger_no_evidence_records_delete
  BEFORE DELETE ON public.evidence_records
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_evidence_sources_delete ON public.evidence_sources;
CREATE TRIGGER trigger_no_evidence_sources_delete
  BEFORE DELETE ON public.evidence_sources
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_evidence_snapshots_delete ON public.evidence_snapshots;
CREATE TRIGGER trigger_no_evidence_snapshots_delete
  BEFORE DELETE ON public.evidence_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_evidence_attachments_delete ON public.evidence_attachments;
CREATE TRIGGER trigger_no_evidence_attachments_delete
  BEFORE DELETE ON public.evidence_attachments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_ai_interpretation_delete ON public.message_ai_interpretation_versions;
CREATE TRIGGER trigger_no_ai_interpretation_delete
  BEFORE DELETE ON public.message_ai_interpretation_versions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_evidence_parties_delete ON public.evidence_parties;
CREATE TRIGGER trigger_no_evidence_parties_delete
  BEFORE DELETE ON public.evidence_parties
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_evidence_events_delete ON public.evidence_events;
CREATE TRIGGER trigger_no_evidence_events_delete
  BEFORE DELETE ON public.evidence_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

DROP TRIGGER IF EXISTS trigger_no_evidence_retention_delete ON public.evidence_retention_actions;
CREATE TRIGGER trigger_no_evidence_retention_delete
  BEFORE DELETE ON public.evidence_retention_actions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_delete();

CREATE OR REPLACE FUNCTION public.prevent_message_document_unlink()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Official communication attachment links cannot be deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_message_document_unlink ON public.message_documents;
CREATE TRIGGER trigger_prevent_message_document_unlink
  BEFORE DELETE ON public.message_documents
  FOR EACH ROW EXECUTE FUNCTION public.prevent_message_document_unlink();

CREATE OR REPLACE FUNCTION public.is_sha256_hex(value text)
RETURNS boolean AS $$
  SELECT value IS NOT NULL AND value ~ '^[0-9a-f]{64}$';
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION public.restrict_document_evidence_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.case_id IS DISTINCT FROM OLD.case_id THEN
    RAISE EXCEPTION 'Document case association cannot be modified.';
  END IF;
  IF NEW.storage_path IS DISTINCT FROM OLD.storage_path THEN
    RAISE EXCEPTION 'Stored document files cannot be replaced.';
  END IF;
  IF OLD.content_hash IS NOT NULL
     AND OLD.content_hash <> 'pending'
     AND NEW.content_hash IS DISTINCT FROM OLD.content_hash THEN
    RAISE EXCEPTION 'Document hashes cannot be modified after they are recorded.';
  END IF;
  IF OLD.content_hash = 'pending'
     AND NEW.content_hash IS DISTINCT FROM OLD.content_hash
     AND NOT public.is_sha256_hex(NEW.content_hash) THEN
    RAISE EXCEPTION 'Historical hash backfill requires a SHA-256 value.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.require_uploaded_document_hash()
RETURNS TRIGGER AS $$
BEGIN
  IF COALESCE(NEW.storage_path, '') <> '' AND NOT public.is_sha256_hex(NEW.content_hash) THEN
    RAISE EXCEPTION 'Newly uploaded documents require a SHA-256 content hash.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_require_uploaded_document_hash ON public.documents;
CREATE TRIGGER trigger_require_uploaded_document_hash
  BEFORE INSERT ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.require_uploaded_document_hash();

DROP TRIGGER IF EXISTS trigger_restrict_document_evidence_update ON public.documents;
CREATE TRIGGER trigger_restrict_document_evidence_update
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.restrict_document_evidence_update();

CREATE OR REPLACE FUNCTION public.restrict_evidence_record_update()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.case_id IS DISTINCT FROM OLD.case_id
     OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
     OR NEW.message_id IS DISTINCT FROM OLD.message_id
     OR NEW.communication_id IS DISTINCT FROM OLD.communication_id
     OR NEW.retention_class IS DISTINCT FROM OLD.retention_class
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Evidence record provenance cannot be modified.';
  END IF;
  IF OLD.source_status = 'captured_original'
     AND NEW.source_status IS DISTINCT FROM 'captured_original' THEN
    RAISE EXCEPTION 'A captured original cannot be downgraded.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_restrict_evidence_record_update ON public.evidence_records;
CREATE TRIGGER trigger_restrict_evidence_record_update
  BEFORE UPDATE ON public.evidence_records
  FOR EACH ROW EXECUTE FUNCTION public.restrict_evidence_record_update();

CREATE OR REPLACE FUNCTION public.restrict_evidence_source_update()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Captured evidence sources cannot be modified.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_restrict_evidence_source_update ON public.evidence_sources;
CREATE TRIGGER trigger_restrict_evidence_source_update
  BEFORE UPDATE ON public.evidence_sources
  FOR EACH ROW EXECUTE FUNCTION public.restrict_evidence_source_update();

CREATE OR REPLACE FUNCTION public.restrict_evidence_snapshot_update()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Approved snapshots cannot be modified.';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION public.prevent_evidence_row_update()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Immutable evidence and historical events cannot be modified.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_restrict_evidence_attachment_update ON public.evidence_attachments;
CREATE TRIGGER trigger_restrict_evidence_attachment_update
  BEFORE UPDATE ON public.evidence_attachments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_row_update();

DROP TRIGGER IF EXISTS trigger_restrict_evidence_party_update ON public.evidence_parties;
CREATE TRIGGER trigger_restrict_evidence_party_update
  BEFORE UPDATE ON public.evidence_parties
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_row_update();

DROP TRIGGER IF EXISTS trigger_restrict_evidence_event_update ON public.evidence_events;
CREATE TRIGGER trigger_restrict_evidence_event_update
  BEFORE UPDATE ON public.evidence_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_row_update();

DROP TRIGGER IF EXISTS trigger_restrict_evidence_retention_update ON public.evidence_retention_actions;
CREATE TRIGGER trigger_restrict_evidence_retention_update
  BEFORE UPDATE ON public.evidence_retention_actions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_row_update();

DROP TRIGGER IF EXISTS trigger_restrict_ai_interpretation_update ON public.message_ai_interpretation_versions;
CREATE TRIGGER trigger_restrict_ai_interpretation_update
  BEFORE UPDATE ON public.message_ai_interpretation_versions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_row_update();

DROP TRIGGER IF EXISTS trigger_restrict_message_document_update ON public.message_documents;
CREATE TRIGGER trigger_restrict_message_document_update
  BEFORE UPDATE ON public.message_documents
  FOR EACH ROW EXECUTE FUNCTION public.prevent_evidence_row_update();

DROP TRIGGER IF EXISTS trigger_restrict_evidence_snapshot_update ON public.evidence_snapshots;
CREATE TRIGGER trigger_restrict_evidence_snapshot_update
  BEFORE UPDATE ON public.evidence_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.restrict_evidence_snapshot_update();

CREATE OR REPLACE FUNCTION public.storage_object_is_official(bucket text, object_name text)
RETURNS boolean AS $$
  SELECT
    bucket = 'evidence'
    OR EXISTS (
      SELECT 1
      FROM public.documents d
      JOIN public.message_documents md ON md.document_id = d.id
      WHERE d.storage_path = object_name
    )
    OR EXISTS (
      SELECT 1
      FROM public.evidence_attachments ea
      WHERE ea.storage_path = object_name
    )
    OR EXISTS (
      SELECT 1
      FROM public.documents d
      JOIN public.evidence_attachments ea ON ea.document_id = d.id
      WHERE d.storage_path = object_name
    )
    OR EXISTS (
      SELECT 1
      FROM public.evidence_sources es
      WHERE es.storage_path = object_name
    )
    OR EXISTS (
      SELECT 1
      FROM public.evidence_snapshots snap
      WHERE snap.storage_path = object_name
    );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION public.prevent_official_storage_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND public.storage_object_is_official(OLD.bucket_id, OLD.name) THEN
    RAISE EXCEPTION 'Official evidence storage objects cannot be deleted by ordinary operations.';
  END IF;
  IF TG_OP = 'UPDATE' AND public.storage_object_is_official(OLD.bucket_id, OLD.name) THEN
    RAISE EXCEPTION 'Official evidence storage objects cannot be replaced by ordinary operations.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_prevent_official_storage_delete ON storage.objects;
CREATE TRIGGER trigger_prevent_official_storage_delete
  BEFORE DELETE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.prevent_official_storage_mutation();

DROP TRIGGER IF EXISTS trigger_prevent_official_storage_update ON storage.objects;
CREATE TRIGGER trigger_prevent_official_storage_update
  BEFORE UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.prevent_official_storage_mutation();

-- Table-specific NEW fields are read only inside nested IF blocks for that table.
-- PostgreSQL does not short-circuit AND expressions that touch missing record fields.
CREATE OR REPLACE FUNCTION public.enforce_evidence_case_isolation()
RETURNS TRIGGER AS $$
DECLARE
  related_case uuid;
BEGIN
  IF TG_TABLE_NAME = 'evidence_records' THEN
    IF NEW.message_id IS NOT NULL THEN
      SELECT case_id INTO related_case FROM public.messages WHERE id = NEW.message_id;
      IF related_case IS DISTINCT FROM NEW.case_id THEN
        RAISE EXCEPTION 'Evidence cannot be associated with another case.';
      END IF;
    END IF;
    IF NEW.conversation_id IS NOT NULL THEN
      SELECT case_id INTO related_case FROM public.conversations WHERE id = NEW.conversation_id;
      IF related_case IS DISTINCT FROM NEW.case_id THEN
        RAISE EXCEPTION 'Evidence cannot be associated with another case.';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'evidence_sources' THEN
    SELECT case_id INTO related_case FROM public.evidence_records WHERE id = NEW.evidence_record_id;
    IF related_case IS DISTINCT FROM NEW.case_id THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
  ELSIF TG_TABLE_NAME = 'evidence_snapshots' THEN
    SELECT case_id INTO related_case FROM public.evidence_records WHERE id = NEW.evidence_record_id;
    IF related_case IS DISTINCT FROM NEW.case_id THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
    IF NEW.message_id IS NOT NULL THEN
      SELECT case_id INTO related_case FROM public.messages WHERE id = NEW.message_id;
      IF related_case IS DISTINCT FROM NEW.case_id THEN
        RAISE EXCEPTION 'Evidence cannot be associated with another case.';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'evidence_events' THEN
    SELECT case_id INTO related_case FROM public.evidence_records WHERE id = NEW.evidence_record_id;
    IF related_case IS DISTINCT FROM NEW.case_id THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
  ELSIF TG_TABLE_NAME = 'evidence_retention_actions' THEN
    SELECT case_id INTO related_case FROM public.evidence_records WHERE id = NEW.evidence_record_id;
    IF related_case IS DISTINCT FROM NEW.case_id THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
  ELSIF TG_TABLE_NAME = 'evidence_attachments' THEN
    SELECT case_id INTO related_case FROM public.evidence_sources WHERE id = NEW.evidence_source_id;
    IF related_case IS DISTINCT FROM NEW.case_id THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
    IF NEW.document_id IS NOT NULL THEN
      SELECT case_id INTO related_case FROM public.documents WHERE id = NEW.document_id;
      IF related_case IS DISTINCT FROM NEW.case_id THEN
        RAISE EXCEPTION 'Evidence cannot be associated with another case.';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'evidence_parties' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.evidence_sources s WHERE s.id = NEW.evidence_source_id
    ) THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
  ELSIF TG_TABLE_NAME = 'message_documents' THEN
    IF (
      SELECT m.case_id FROM public.messages m WHERE m.id = NEW.message_id
    ) IS DISTINCT FROM (
      SELECT d.case_id FROM public.documents d WHERE d.id = NEW.document_id
    ) THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
  ELSIF TG_TABLE_NAME = 'message_ai_interpretation_versions' THEN
    IF NOT EXISTS (SELECT 1 FROM public.messages m WHERE m.id = NEW.message_id) THEN
      RAISE EXCEPTION 'Evidence cannot be associated with another case.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_evidence_records_case ON public.evidence_records;
CREATE TRIGGER trigger_evidence_records_case
  BEFORE INSERT OR UPDATE ON public.evidence_records
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_evidence_sources_case ON public.evidence_sources;
CREATE TRIGGER trigger_evidence_sources_case
  BEFORE INSERT OR UPDATE ON public.evidence_sources
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_evidence_snapshots_case ON public.evidence_snapshots;
CREATE TRIGGER trigger_evidence_snapshots_case
  BEFORE INSERT OR UPDATE ON public.evidence_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_evidence_attachments_case ON public.evidence_attachments;
CREATE TRIGGER trigger_evidence_attachments_case
  BEFORE INSERT OR UPDATE ON public.evidence_attachments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_evidence_events_case ON public.evidence_events;
CREATE TRIGGER trigger_evidence_events_case
  BEFORE INSERT OR UPDATE ON public.evidence_events
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_evidence_retention_case ON public.evidence_retention_actions;
CREATE TRIGGER trigger_evidence_retention_case
  BEFORE INSERT OR UPDATE ON public.evidence_retention_actions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_message_documents_case ON public.message_documents;
CREATE TRIGGER trigger_message_documents_case
  BEFORE INSERT OR UPDATE ON public.message_documents
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_evidence_parties_case ON public.evidence_parties;
CREATE TRIGGER trigger_evidence_parties_case
  BEFORE INSERT OR UPDATE ON public.evidence_parties
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

DROP TRIGGER IF EXISTS trigger_ai_interpretation_case ON public.message_ai_interpretation_versions;
CREATE TRIGGER trigger_ai_interpretation_case
  BEFORE INSERT OR UPDATE ON public.message_ai_interpretation_versions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_evidence_case_isolation();

ALTER TABLE public.message_ai_interpretation_versions ENABLE ROW LEVEL SECURITY;

INSERT INTO public.message_ai_interpretation_versions (
  message_id, version, ai_rewritten_content, ai_classification, reason
)
SELECT m.id, 1, m.ai_rewritten_content, m.ai_classification::text, 'initial'
FROM public.messages m
WHERE NOT EXISTS (
  SELECT 1 FROM public.message_ai_interpretation_versions v WHERE v.message_id = m.id
);

NOTIFY pgrst, 'reload schema';
