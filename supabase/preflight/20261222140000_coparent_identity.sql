-- Read-only preflight for 20261222140000_coparent_identity.sql
-- Run these SELECT statements before applying the migration.
-- Do not INSERT, UPDATE, DELETE, or apply the migration from this file.

-- 1. Confirm the current case_members columns. Production may not have child_id.
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'case_members'
  AND column_name IN (
    'id', 'case_id', 'user_id', 'role', 'child_id', 'display_name',
    'external_email', 'invited_email', 'is_participating', 'joined_at',
    'membership_status', 'historical_user_id'
  )
ORDER BY column_name;

-- 2. Confirm the currently deployed invited-coparent unique index.
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'case_members'
  AND indexname IN (
    'case_members_one_invited_coparent_per_case',
    'case_members_one_invited_per_case',
    'case_members_one_active_unlinked_coparent_per_case'
  );

-- 3. Confirm other case_members constraints that the new index must not collide with.
SELECT conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.case_members'::regclass
ORDER BY conname;

-- 4. Rows that already violate uniqueness of unlinked memberships.
SELECT case_id, COUNT(*) AS unlinked_rows
FROM public.case_members
WHERE user_id IS NULL
GROUP BY case_id
HAVING COUNT(*) > 1;

-- 5. Rows that would violate the new unique index after membership_status defaults to active.
-- If child_id exists, run the first query. If it does not, run the second.
SELECT case_id, COUNT(*) AS active_unlinked_parents
FROM public.case_members
WHERE user_id IS NULL
  AND child_id IS NULL
  AND role = 'parent'
GROUP BY case_id
HAVING COUNT(*) > 1;

SELECT case_id, COUNT(*) AS active_unlinked_parents
FROM public.case_members
WHERE user_id IS NULL
  AND role = 'parent'
GROUP BY case_id
HAVING COUNT(*) > 1;

-- 6. Unlinked rows whose role is not parent.
-- The new index ignores these rows. Review them before apply so a non-parent
-- membership is not mistaken for a co-parent placeholder.
SELECT id, case_id, role, user_id, display_name, invited_name
FROM public.case_members
WHERE user_id IS NULL
  AND role IS DISTINCT FROM 'parent'
ORDER BY case_id, id;

-- 7. Parent rows that currently grant login access and would be the replacement target.
SELECT case_id, id, user_id, role, display_name, invited_name, is_participating
FROM public.case_members
WHERE role = 'parent'
ORDER BY case_id, joined_at, id;

-- 8. Confirm the deployed message-update protection before replacement.
SELECT pg_get_functiondef('public.restrict_message_update()'::regprocedure) AS deployed_restrict_message_update;

-- 9. Existing official-report exclusions that must remain stored after apply.
SELECT id, case_id, record_exclusion_reason
FROM public.messages
WHERE COALESCE(btrim(record_exclusion_reason), '') <> ''
ORDER BY created_at, id;
