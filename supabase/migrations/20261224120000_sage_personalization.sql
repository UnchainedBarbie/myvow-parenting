-- Private Sage personalization for one parent on one family case.
-- Additive. Does not drop existing settings columns, rewrite records, or share assessments.

CREATE TABLE IF NOT EXISTS public.sage_personalization (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  parenting_approach text,
  relationship_dynamics text,
  safety_concerns boolean NOT NULL DEFAULT false,
  communication_restrictions boolean NOT NULL DEFAULT false,
  goals text[] NOT NULL DEFAULT '{}',
  coaching_style text NOT NULL DEFAULT 'balanced',
  vow_guidance boolean NOT NULL DEFAULT true,
  proactive_coaching boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, case_id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sage_personalization_approach_check'
  ) THEN
    ALTER TABLE public.sage_personalization
      ADD CONSTRAINT sage_personalization_approach_check
      CHECK (
        parenting_approach IS NULL
        OR parenting_approach IN ('collaborative', 'structured', 'parallel', 'evolving')
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sage_personalization_dynamics_check'
  ) THEN
    ALTER TABLE public.sage_personalization
      ADD CONSTRAINT sage_personalization_dynamics_check
      CHECK (
        relationship_dynamics IS NULL
        OR relationship_dynamics IN ('cooperative', 'manageable', 'strained', 'persistent_conflict', 'prefer_not')
      );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sage_personalization_style_check'
  ) THEN
    ALTER TABLE public.sage_personalization
      ADD CONSTRAINT sage_personalization_style_check
      CHECK (coaching_style IN ('gentle', 'balanced', 'direct'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sage_personalization_goals_check'
  ) THEN
    ALTER TABLE public.sage_personalization
      ADD CONSTRAINT sage_personalization_goals_check
      CHECK (
        goals <@ ARRAY[
          'strengthen_cooperation',
          'improve_communication',
          'reduce_conflict',
          'healthier_boundaries',
          'parallel_relationship',
          'focus_on_children',
          'manage_emotions',
          'personal_commitments'
        ]::text[]
      );
  END IF;
END $$;

-- UNIQUE (user_id, case_id) already indexes those columns.
DROP INDEX IF EXISTS public.idx_sage_personalization_user_case;

ALTER TABLE public.sage_personalization ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sage_personalization_owner ON public.sage_personalization;
CREATE POLICY sage_personalization_owner ON public.sage_personalization
  FOR ALL
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.case_members
      WHERE case_members.case_id = sage_personalization.case_id
        AND case_members.user_id = auth.uid()
        AND case_members.role = 'parent'
        AND COALESCE(case_members.membership_status, 'active') = 'active'
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.case_members
      WHERE case_members.case_id = sage_personalization.case_id
        AND case_members.user_id = auth.uid()
        AND case_members.role = 'parent'
        AND COALESCE(case_members.membership_status, 'active') = 'active'
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sage_personalization TO authenticated;
GRANT ALL ON public.sage_personalization TO service_role;

NOTIFY pgrst, 'reload schema';
