-- Outgoing transmission outcomes. Approval and a saved Messages row are not a successful send.
-- Additive. Existing rows stay in place.

ALTER TABLE public.messages DROP CONSTRAINT IF EXISTS messages_delivery_status_check;
ALTER TABLE public.messages
  ADD CONSTRAINT messages_delivery_status_check
  CHECK (delivery_status IN (
    'pending',
    'sending',
    'sent',
    'email_accepted',
    'delivered',
    'buffered',
    'blocked',
    'send_failed',
    'transmission_uncertain'
  ));

ALTER TABLE public.evidence_events DROP CONSTRAINT IF EXISTS evidence_events_event_type_check;
ALTER TABLE public.evidence_events
  ADD CONSTRAINT evidence_events_event_type_check
  CHECK (event_type IN (
    'submission',
    'review',
    'acceptance',
    'revision',
    'rejection',
    'transmission',
    'transmission_failed',
    'transmission_uncertain',
    'delivery',
    'bounce',
    'verification'
  ));

NOTIFY pgrst, 'reload schema';
