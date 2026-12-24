-- Additive Communication Preferences schema fix.
-- Production is missing communication-hours columns on user_settings and
-- active/cancelled columns on cool_off. December 24 preference objects already exist.
-- Does not rewrite Messages, drop columns, or backfill communication records.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS delivery_window_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS delivery_start_time time;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS delivery_end_time time;

ALTER TABLE public.cool_off
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

ALTER TABLE public.cool_off
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_cool_off_user_active
  ON public.cool_off (user_id, is_active, ends_at);

NOTIFY pgrst, 'reload schema';
