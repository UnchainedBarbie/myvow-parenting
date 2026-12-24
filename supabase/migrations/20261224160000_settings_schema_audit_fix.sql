-- Consolidated Settings schema fix after production inspection.
-- Additive. Does not delete, merge, or rewrite communication records.
-- Unique constraints are added only when a valid non-partial unique index
-- does not already support the ON CONFLICT target and no duplicate keys exist.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS proactive_sage_incoming_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS proactive_sage_drafts_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS structured_pause_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS cool_off_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS sage_message_review boolean NOT NULL DEFAULT true;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS vow_references boolean NOT NULL DEFAULT true;

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS default_pause_duration text NOT NULL DEFAULT '2hours';

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS send_read_receipts boolean NOT NULL DEFAULT false;

DO LANGUAGE plpgsql $user_settings_pause_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_default_pause_duration_check'
  ) THEN
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_default_pause_duration_check
      CHECK (default_pause_duration IN ('30min', '2hours', 'until_tomorrow'));
  END IF;
END
$user_settings_pause_check$;

DO LANGUAGE plpgsql $user_settings_user_id_unique$
DECLARE
  has_supporting_unique boolean;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.user_settings
    GROUP BY user_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'user_settings has duplicate user_id rows; unique constraint was not added';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
    WHERE nsp.nspname = 'public'
      AND tbl.relname = 'user_settings'
      AND i.indisunique
      AND i.indisvalid
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
      AND i.indnkeyatts = 1
      AND pg_get_indexdef(i.indexrelid, 1, true) = 'user_id'
  ) INTO has_supporting_unique;

  IF NOT has_supporting_unique THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'user_settings_user_id_key'
    ) THEN
      RAISE EXCEPTION 'user_settings_user_id_key exists but does not support ON CONFLICT (user_id)';
    END IF;
    ALTER TABLE public.user_settings
      ADD CONSTRAINT user_settings_user_id_key UNIQUE (user_id);
  END IF;
END
$user_settings_user_id_unique$;

ALTER TABLE public.conversation_settings
  ADD COLUMN IF NOT EXISTS structured_pause_enabled boolean;

DO LANGUAGE plpgsql $conversation_settings_unique$
DECLARE
  has_supporting_unique boolean;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.conversation_settings
    GROUP BY conversation_id, user_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'conversation_settings has duplicate conversation_id/user_id rows; unique constraint was not added';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
    WHERE nsp.nspname = 'public'
      AND tbl.relname = 'conversation_settings'
      AND i.indisunique
      AND i.indisvalid
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
      AND i.indnkeyatts = 2
      AND (
        (
          pg_get_indexdef(i.indexrelid, 1, true) = 'conversation_id'
          AND pg_get_indexdef(i.indexrelid, 2, true) = 'user_id'
        )
        OR (
          pg_get_indexdef(i.indexrelid, 1, true) = 'user_id'
          AND pg_get_indexdef(i.indexrelid, 2, true) = 'conversation_id'
        )
      )
  ) INTO has_supporting_unique;

  IF NOT has_supporting_unique THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'conversation_settings_conversation_id_user_id_key'
    ) THEN
      RAISE EXCEPTION 'conversation_settings_conversation_id_user_id_key exists but does not support ON CONFLICT (conversation_id, user_id)';
    END IF;
    ALTER TABLE public.conversation_settings
      ADD CONSTRAINT conversation_settings_conversation_id_user_id_key UNIQUE (conversation_id, user_id);
  END IF;
END
$conversation_settings_unique$;

DO LANGUAGE plpgsql $prefs_unique$
DECLARE
  has_supporting_unique boolean;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.communication_notification_preferences
    GROUP BY user_id, case_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'communication_notification_preferences has duplicate user_id/case_id rows; unique constraint was not added';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
    WHERE nsp.nspname = 'public'
      AND tbl.relname = 'communication_notification_preferences'
      AND i.indisunique
      AND i.indisvalid
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
      AND i.indnkeyatts = 2
      AND (
        (
          pg_get_indexdef(i.indexrelid, 1, true) = 'user_id'
          AND pg_get_indexdef(i.indexrelid, 2, true) = 'case_id'
        )
        OR (
          pg_get_indexdef(i.indexrelid, 1, true) = 'case_id'
          AND pg_get_indexdef(i.indexrelid, 2, true) = 'user_id'
        )
      )
  ) INTO has_supporting_unique;

  IF NOT has_supporting_unique THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'communication_notification_preferences_user_id_case_id_key'
    ) THEN
      RAISE EXCEPTION 'communication_notification_preferences_user_id_case_id_key exists but does not support ON CONFLICT (user_id, case_id)';
    END IF;
    ALTER TABLE public.communication_notification_preferences
      ADD CONSTRAINT communication_notification_preferences_user_id_case_id_key UNIQUE (user_id, case_id);
  END IF;
END
$prefs_unique$;

DO LANGUAGE plpgsql $sage_personalization_unique$
DECLARE
  has_supporting_unique boolean;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.sage_personalization
    GROUP BY user_id, case_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'sage_personalization has duplicate user_id/case_id rows; unique constraint was not added';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class tbl ON tbl.oid = i.indrelid
    JOIN pg_namespace nsp ON nsp.oid = tbl.relnamespace
    WHERE nsp.nspname = 'public'
      AND tbl.relname = 'sage_personalization'
      AND i.indisunique
      AND i.indisvalid
      AND i.indpred IS NULL
      AND i.indexprs IS NULL
      AND i.indnkeyatts = 2
      AND (
        (
          pg_get_indexdef(i.indexrelid, 1, true) = 'user_id'
          AND pg_get_indexdef(i.indexrelid, 2, true) = 'case_id'
        )
        OR (
          pg_get_indexdef(i.indexrelid, 1, true) = 'case_id'
          AND pg_get_indexdef(i.indexrelid, 2, true) = 'user_id'
        )
      )
  ) INTO has_supporting_unique;

  IF NOT has_supporting_unique THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'sage_personalization_user_id_case_id_key'
    ) THEN
      RAISE EXCEPTION 'sage_personalization_user_id_case_id_key exists but does not support UNIQUE (user_id, case_id)';
    END IF;
    ALTER TABLE public.sage_personalization
      ADD CONSTRAINT sage_personalization_user_id_case_id_key UNIQUE (user_id, case_id);
  END IF;
END
$sage_personalization_unique$;

ALTER TABLE public.cases
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled boolean DEFAULT false;

ALTER TABLE public.children
  ADD COLUMN IF NOT EXISTS school_calendar_id uuid;

DO LANGUAGE plpgsql $children_school_calendar_fk$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'children_school_calendar_id_fkey'
  ) THEN
    ALTER TABLE public.children
      ADD CONSTRAINT children_school_calendar_id_fkey
      FOREIGN KEY (school_calendar_id)
      REFERENCES public.school_calendars(id)
      ON DELETE SET NULL;
  END IF;
END
$children_school_calendar_fk$;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS kids_email text;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS kids_invite_status text DEFAULT 'none';

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS kids_pin_hash text;

ALTER TABLE public.case_members
  ADD COLUMN IF NOT EXISTS child_id uuid;

DO LANGUAGE plpgsql $case_members_child_fk$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'case_members_child_id_fkey'
  ) THEN
    ALTER TABLE public.case_members
      ADD CONSTRAINT case_members_child_id_fkey
      FOREIGN KEY (child_id)
      REFERENCES public.children(id);
  END IF;
END
$case_members_child_fk$;

-- Kid invite rows use user_id IS NULL and child_id set. Keep them outside the
-- unlinked co-parent unique index so existing parent PIN login stays unchanged.
DO LANGUAGE plpgsql $unlinked_coparent_index$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.case_members
    WHERE user_id IS NULL
      AND child_id IS NULL
      AND role = 'parent'
      AND COALESCE(membership_status, 'active') = 'active'
    GROUP BY case_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'case_members has duplicate active unlinked co-parent rows; unique index was not replaced';
  END IF;
END
$unlinked_coparent_index$;

DROP INDEX IF EXISTS public.case_members_one_invited_per_case;
DROP INDEX IF EXISTS public.case_members_one_invited_coparent_per_case;
DROP INDEX IF EXISTS public.case_members_one_active_unlinked_coparent_per_case;
CREATE UNIQUE INDEX case_members_one_active_unlinked_coparent_per_case
  ON public.case_members (case_id)
  WHERE user_id IS NULL
    AND child_id IS NULL
    AND role = 'parent'
    AND COALESCE(membership_status, 'active') = 'active';

CREATE TABLE IF NOT EXISTS public.kids_invites (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  case_id uuid NOT NULL,
  child_member_id uuid NOT NULL,
  email text NOT NULL,
  token text NOT NULL UNIQUE,
  status text DEFAULT 'pending',
  created_at timestamptz DEFAULT now(),
  expires_at timestamptz DEFAULT now() + interval '7 days',
  accepted_at timestamptz
);

DO LANGUAGE plpgsql $kids_invites_fks$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'kids_invites_case_id_fkey'
  ) THEN
    ALTER TABLE public.kids_invites
      ADD CONSTRAINT kids_invites_case_id_fkey
      FOREIGN KEY (case_id)
      REFERENCES public.cases(id)
      ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'kids_invites_child_member_id_fkey'
  ) THEN
    ALTER TABLE public.kids_invites
      ADD CONSTRAINT kids_invites_child_member_id_fkey
      FOREIGN KEY (child_member_id)
      REFERENCES public.case_members(id)
      ON DELETE CASCADE;
  END IF;
END
$kids_invites_fks$;

COMMENT ON TABLE public.kids_invites IS 'Email invite for a child to access kids calendar; token in link.';
COMMENT ON COLUMN public.case_members.kids_email IS 'Child login email when invited by email.';
COMMENT ON COLUMN public.case_members.kids_invite_status IS 'none | pending | accepted.';
COMMENT ON COLUMN public.case_members.kids_pin_hash IS 'Hashed PIN for email-based kid login.';
COMMENT ON COLUMN public.case_members.child_id IS 'Links case_member row to children.id for email-invited kids.';

ALTER TABLE public.kids_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS kids_invites_no_direct_access ON public.kids_invites;

REVOKE ALL ON public.kids_invites FROM PUBLIC;
REVOKE ALL ON public.kids_invites FROM anon;
REVOKE ALL ON public.kids_invites FROM authenticated;
GRANT ALL ON public.kids_invites TO service_role;

-- Historical cool-off rows must not become active again after is_active was added.
UPDATE public.cool_off
SET is_active = false
WHERE is_active = true
  AND (
    ends_at <= now()
    OR cancelled_at IS NOT NULL
  );

ALTER TABLE public.holiday_custody
  ADD COLUMN IF NOT EXISTS odd_year_parent text;

ALTER TABLE public.holiday_custody
  ADD COLUMN IF NOT EXISTS even_year_parent text;

ALTER TABLE public.holiday_custody
  ADD COLUMN IF NOT EXISTS notes text;

ALTER TABLE public.holiday_custody
  ADD COLUMN IF NOT EXISTS is_relative boolean DEFAULT false;

ALTER TABLE public.holiday_custody
  ADD COLUMN IF NOT EXISTS start_description text;

ALTER TABLE public.holiday_custody
  ADD COLUMN IF NOT EXISTS end_description text;

NOTIFY pgrst, 'reload schema';
