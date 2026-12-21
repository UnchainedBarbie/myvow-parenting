-- Background Gmail synchronization locks. Additive and safe to rerun.
-- Does not change official Messages records, evidence, or sender authorization.

CREATE TABLE IF NOT EXISTS public.gmail_sync_locks (
  connection_id uuid PRIMARY KEY REFERENCES public.gmail_connections(id) ON DELETE CASCADE,
  owner text NOT NULL,
  locked_until timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gmail_sync_locks ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
