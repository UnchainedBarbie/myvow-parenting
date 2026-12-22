-- Observed Civil Communicator review fields. Additive. Does not rewrite stored messages.

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS matched_message_id uuid REFERENCES public.messages(id);

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS provider_conversation_id text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS review_action text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS review_codes text[];

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS review_comment text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS forwarded_wording text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS forwarded boolean;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS author_name text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS category text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS subcategory text;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS file_referenced boolean;

ALTER TABLE public.civil_communicator_reviews
  ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false;

NOTIFY pgrst, 'reload schema';
