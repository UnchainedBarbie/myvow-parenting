import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import {
  activeCoparentMember,
  actorMayReplaceCoparent,
  loadCaseParentMembers,
  manageCoparentIdentity,
  presentCoparentIdentity,
} from "@/lib/cases/coparent-identity";

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const members = await loadCaseParentMembers(auth.admin, auth.caseId);
  const current = presentCoparentIdentity(activeCoparentMember(members, auth.userId));
  const historical = members
    .filter((row) => (row.membership_status ?? "") === "replaced")
    .map((row) => presentCoparentIdentity(row))
    .filter(Boolean);
  const actor = members.find((row) => (row.user_id ?? "").trim() === auth.userId) ?? null;
  return NextResponse.json({
    coparent: current,
    historical,
    canReplace: actorMayReplaceCoparent(actor, auth.userId),
  });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const saved = await manageCoparentIdentity(auth.admin, {
    caseId: auth.caseId,
    viewerId: auth.userId,
    identity: {
      firstName: typeof body.firstName === "string" ? body.firstName : null,
      lastName: typeof body.lastName === "string" ? body.lastName : null,
      displayName: typeof body.displayName === "string" ? body.displayName : null,
      externalEmail: typeof body.externalEmail === "string" ? body.externalEmail : null,
      civilCommunicatorAuthorName:
        typeof body.civilCommunicatorAuthorName === "string" ? body.civilCommunicatorAuthorName : null,
      participationKind: typeof body.participationKind === "string" ? body.participationKind : "external",
    },
  });
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
  return NextResponse.json({
    coparent: saved.coparent,
    invitationSent: false,
    accessGranted: false,
  });
}
