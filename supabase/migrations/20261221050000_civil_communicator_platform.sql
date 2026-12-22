-- Civil Communicator platform settings. Additive. Does not change registration or stored evidence.

ALTER TABLE public.communication_notification_preferences
  ADD COLUMN IF NOT EXISTS communication_platform text NOT NULL DEFAULT 'ordinary_email';

ALTER TABLE public.communication_notification_preferences
  ADD COLUMN IF NOT EXISTS registered_communication_email text;

ALTER TABLE public.communication_notification_preferences
  ADD COLUMN IF NOT EXISTS civil_communicator_reply_address text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'communication_notification_preferences_platform_check'
  ) THEN
    ALTER TABLE public.communication_notification_preferences
      ADD CONSTRAINT communication_notification_preferences_platform_check
      CHECK (communication_platform IN ('ordinary_email', 'civil_communicator', 'direct_myvow'));
  END IF;
END $$;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS notice_kind text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES public.conversations(id);

NOTIFY pgrst, 'reload schema';
