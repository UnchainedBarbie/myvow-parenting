-- In-app parent notices for incoming communications, calendar events, and safety alerts.
-- Additive and safe to rerun. Does not change official Messages records or evidence.

CREATE TABLE IF NOT EXISTS public.parent_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid REFERENCES public.cases(id),
  user_id uuid NOT NULL REFERENCES public.users(id),
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  priority text NOT NULL DEFAULT 'normal',
  read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_notifications_user_created
  ON public.parent_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_parent_notifications_user_unread
  ON public.parent_notifications (user_id, read, created_at DESC);

ALTER TABLE public.parent_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS parent_notifications_owner ON public.parent_notifications;
CREATE POLICY parent_notifications_owner ON public.parent_notifications
  FOR SELECT
  USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
