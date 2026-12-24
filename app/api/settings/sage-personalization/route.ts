import { NextRequest, NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { AMBIGUOUS_CASE_MESSAGE, resolveActiveCase } from "@/lib/cases/resolve-active-case";
import {
  COACHING_STYLES,
  PARENTING_APPROACHES,
  RELATIONSHIP_DYNAMICS,
  parsePersonalGoals,
  type CoachingStyle,
  type ParentingApproach,
  type RelationshipDynamics,
} from "@/lib/sage/personalization";
import {
  hasCurrentParentMembership,
  loadSagePersonalization,
  PersonalizationAccessError,
  saveSagePersonalization,
} from "@/lib/sage/personalization-store";

async function requireParentCase() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const admin = getServiceRoleClient();
  const activeCase = await resolveActiveCase(admin, user.id);
  if (activeCase.status === "error") {
    return { error: NextResponse.json({ error: "Internal server error" }, { status: 500 }) };
  }
  if (activeCase.status === "ambiguous") {
    return { error: NextResponse.json({ error: AMBIGUOUS_CASE_MESSAGE, code: "case_ambiguous" }, { status: 409 }) };
  }
  if (!activeCase.caseId) {
    return { error: NextResponse.json({ error: "No case found" }, { status: 403 }) };
  }
  if (activeCase.role && activeCase.role !== "parent") {
    return { error: NextResponse.json({ error: "Sage preferences are private to each parent" }, { status: 403 }) };
  }
  if (!(await hasCurrentParentMembership(admin, user.id, activeCase.caseId))) {
    return { error: NextResponse.json({ error: "Sage preferences are private to a current parent on this family" }, { status: 403 }) };
  }
  return { user, admin, caseId: activeCase.caseId };
}

export async function GET() {
  const auth = await requireParentCase();
  if ("error" in auth) return auth.error;
  try {
    const preferences = await loadSagePersonalization(auth.admin, auth.user.id, auth.caseId);
    return NextResponse.json(preferences);
  } catch (error) {
    if (error instanceof PersonalizationAccessError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load Sage preferences" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireParentCase();
  if ("error" in auth) return auth.error;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};

  if (body.parentingApproach === null || PARENTING_APPROACHES.includes(body.parentingApproach as ParentingApproach)) {
    patch.parentingApproach = body.parentingApproach ?? null;
  }
  if (body.relationshipDynamics === null || RELATIONSHIP_DYNAMICS.includes(body.relationshipDynamics as RelationshipDynamics)) {
    patch.relationshipDynamics = body.relationshipDynamics ?? null;
  }
  if (typeof body.safetyConcerns === "boolean") patch.safetyConcerns = body.safetyConcerns;
  if (typeof body.communicationRestrictions === "boolean") patch.communicationRestrictions = body.communicationRestrictions;
  if ("goals" in body) {
    const goals = parsePersonalGoals(body.goals);
    if (!goals) {
      return NextResponse.json({ error: "Goals must use the supported identifiers" }, { status: 400 });
    }
    patch.goals = goals;
  }
  if (COACHING_STYLES.includes(body.coachingStyle as CoachingStyle)) patch.coachingStyle = body.coachingStyle;
  if (typeof body.vowGuidance === "boolean") patch.vowGuidance = body.vowGuidance;
  if (typeof body.proactiveCoaching === "boolean") patch.proactiveCoaching = body.proactiveCoaching;

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  try {
    const preferences = await saveSagePersonalization(auth.admin, auth.user.id, auth.caseId, patch);
    return NextResponse.json(preferences);
  } catch (error) {
    if (error instanceof PersonalizationAccessError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save Sage preferences" },
      { status: 500 }
    );
  }
}
