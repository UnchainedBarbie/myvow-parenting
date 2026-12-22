import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import {
  actorMayReplaceCoparent,
  loadActiveCoparentIdentity,
  manageCoparentIdentity,
  presentCoparentIdentity,
} from "@/lib/cases/coparent-identity";
import { presentCoparent } from "@/lib/cases/coparent-invitation";

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { members, member, identity } = await loadActiveCoparentIdentity(auth.admin, auth.caseId, auth.userId);
  const historical = members
    .filter((row) => (row.membership_status ?? "") === "replaced")
    .map((row) => presentCoparentIdentity(row))
    .filter(Boolean);
  const actor = members.find((row) => (row.user_id ?? "").trim() === auth.userId) ?? null;
  const otherIds = members
    .map((row) => (row.user_id ?? "").trim())
    .filter((id) => id && id !== auth.userId);
  const userRows = otherIds.length
    ? await auth.admin.from("users").select("id, full_name, email").in("id", otherIds)
    : { data: [] };
  const addressRows = await auth.admin
    .from("case_member_emails")
    .select("case_member_id, email, is_reply")
    .eq("case_id", auth.caseId);
  const family = presentCoparent({
    currentUserId: auth.userId,
    activeMemberId: member?.id ?? null,
    members: members.map((row) => ({
      id: (row.id ?? "").trim(),
      userId: row.user_id ?? null,
      displayName: row.display_name ?? null,
      externalEmail: row.external_email ?? null,
      status: row.invitation_status ?? null,
      sentAt: row.invitation_sent_at ?? null,
      lastError: row.invitation_last_error ?? null,
      membershipStatus: row.membership_status ?? null,
      participationKind: row.participation_kind ?? null,
    })),
    users: ((userRows.data ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((row) => ({
      id: row.id,
      fullName: row.full_name,
      email: row.email,
    })),
    addresses: ((addressRows.data ?? []) as { case_member_id: string; email: string | null; is_reply: boolean | null }[]).map(
      (row) => ({
        caseMemberId: row.case_member_id,
        email: row.email ?? "",
        isReply: row.is_reply === true,
      })
    ),
  });
  return NextResponse.json({
    coparent: identity,
    family,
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
