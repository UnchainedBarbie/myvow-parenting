ALTER TYPE public.message_status ADD VALUE IF NOT EXISTS 'pending';

NOTIFY pgrst, 'reload schema';
