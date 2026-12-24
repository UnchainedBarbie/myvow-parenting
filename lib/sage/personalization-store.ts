import type { SupabaseClient } from "@supabase/supabase-js";
import { familyMembershipGrantsAccess } from "@/lib/cases/coparent-identity";
import {
  DEFAULT_SAGE_PERSONALIZATION,
  emptyPersonalizationContext,
  normalizeSagePersonalization,
  parsePersonalGoals,
  rowToPersonalization,
  type PersonalVow,
  type SagePersonalization,
  type SagePersonalizationContext,
} from "@/lib/sage/personalization";

type Admin = Pick<SupabaseClient, "from">;

export class PersonalizationAccessError extends Error {
  constructor(message = "Sage preferences are private to a current parent on this family") {
    super(message);
    this.name = "PersonalizationAccessError";
  }
}

export async function hasCurrentParentMembership(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<boolean> {
  if (!userId || !caseId) return false;
  const { data, error } = await admin
    .from("case_members")
    .select("user_id, role, membership_status")
    .eq("case_id", caseId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return false;
  const row = data as { user_id?: string | null; role?: string | null; membership_status?: string | null };
  if ((row.role ?? "parent") !== "parent") return false;
  return familyMembershipGrantsAccess(row);
}

async function requireCurrentParentMembership(admin: Admin, userId: string, caseId: string): Promise<void> {
  if (!(await hasCurrentParentMembership(admin, userId, caseId))) {
    throw new PersonalizationAccessError();
  }
}

async function legacyVowGuidance(admin: Admin, userId: string): Promise<boolean> {
  const { data } = await admin
    .from("user_settings")
    .select("vow_references")
    .eq("user_id", userId)
    .maybeSingle();
  return data?.vow_references !== false;
}

export async function loadSagePersonalization(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<SagePersonalization> {
  await requireCurrentParentMembership(admin, userId, caseId);
  const { data, error } = await admin
    .from("sage_personalization")
    .select(
      "parenting_approach, relationship_dynamics, safety_concerns, communication_restrictions, goals, coaching_style, vow_guidance, proactive_coaching"
    )
    .eq("user_id", userId)
    .eq("case_id", caseId)
    .maybeSingle();
  if (error || !data) {
    return normalizeSagePersonalization({
      ...DEFAULT_SAGE_PERSONALIZATION,
      vowGuidance: await legacyVowGuidance(admin, userId),
      proactiveCoaching: true,
    });
  }
  return rowToPersonalization(data as Record<string, unknown>);
}

export async function loadApplicableVows(admin: Admin, userId: string, caseId: string): Promise<PersonalVow[]> {
  await requireCurrentParentMembership(admin, userId, caseId);
  const { data, error } = await admin
    .from("vows")
    .select("content, is_pinned")
    .eq("user_id", userId)
    .eq("case_id", caseId)
    .is("deleted_at", null)
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(8);
  if (error || !data) return [];
  return data
    .map((row) => ({
      content: typeof row.content === "string" ? row.content.trim() : "",
      pinned: row.is_pinned === true,
    }))
    .filter((vow) => vow.content.length > 0);
}

export async function loadSagePersonalizationContext(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<SagePersonalizationContext> {
  if (!userId || !caseId) return emptyPersonalizationContext();
  try {
    if (!(await hasCurrentParentMembership(admin, userId, caseId))) {
      return emptyPersonalizationContext();
    }
    const preferences = await loadSagePersonalization(admin, userId, caseId);
    const vows = preferences.vowGuidance ? await loadApplicableVows(admin, userId, caseId) : [];
    return { preferences, vows };
  } catch {
    return emptyPersonalizationContext();
  }
}

export async function saveSagePersonalization(
  admin: Admin,
  userId: string,
  caseId: string,
  input: Partial<SagePersonalization>
): Promise<SagePersonalization> {
  await requireCurrentParentMembership(admin, userId, caseId);
  if (input.goals !== undefined && parsePersonalGoals(input.goals) === null) {
    throw new Error("Goals must use the supported identifiers");
  }
  const next = normalizeSagePersonalization({
    ...(await loadSagePersonalization(admin, userId, caseId)),
    ...input,
    ...(input.goals !== undefined ? { goals: parsePersonalGoals(input.goals) ?? [] } : {}),
  });
  const row = {
    user_id: userId,
    case_id: caseId,
    parenting_approach: next.parentingApproach,
    relationship_dynamics: next.relationshipDynamics,
    safety_concerns: next.safetyConcerns,
    communication_restrictions: next.communicationRestrictions,
    goals: next.goals,
    coaching_style: next.coachingStyle,
    vow_guidance: next.vowGuidance,
    proactive_coaching: next.proactiveCoaching,
    updated_at: new Date().toISOString(),
  };
  const existing = await admin
    .from("sage_personalization")
    .select("id")
    .eq("user_id", userId)
    .eq("case_id", caseId)
    .maybeSingle();
  const { error } = existing.data
    ? await admin.from("sage_personalization").update(row).eq("user_id", userId).eq("case_id", caseId)
    : await admin.from("sage_personalization").insert(row);
  if (error) throw new Error(error.message);
  return next;
}
