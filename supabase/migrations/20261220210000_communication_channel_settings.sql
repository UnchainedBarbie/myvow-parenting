-- Account-level communication channel preferences. Additive. Does not change stored evidence.

CREATE TABLE IF NOT EXISTS public.communication_notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id),
  case_id uuid NOT NULL REFERENCES public.cases(id),
  incoming_communications boolean NOT NULL DEFAULT true,
  rejected_or_revision boolean NOT NULL DEFAULT true,
  parenting_matters boolean NOT NULL DEFAULT true,
  appointment_reminders boolean NOT NULL DEFAULT true,
  outstanding_summaries boolean NOT NULL DEFAULT false,
  connection_failures boolean NOT NULL DEFAULT true,
  preferred_outbound_channel text NOT NULL DEFAULT 'existing_ingest'
    CHECK (preferred_outbound_channel IN ('connected_gmail', 'existing_ingest')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, case_id)
);

ALTER TABLE public.communication_notification_preferences ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
