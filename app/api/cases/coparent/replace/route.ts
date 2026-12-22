import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { replaceCoparentIdentity } from "@/lib/cases/coparent-identity";

export async function POST(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const replaced = await replaceCoparentIdentity(auth.admin, {
    caseId: auth.caseId,
    viewerId: auth.userId,
    confirm: body.confirm === true,
    expectedCurrentMemberId:
      typeof body.expectedCurrentMemberId === "string" ? body.expectedCurrentMemberId : null,
    identity: {
      firstName: typeof body.firstName === "string" ? body.firstName : null,
      lastName: typeof body.lastName === "string" ? body.lastName : null,
      displayName: typeof body.displayName === "string" ? body.displayName : null,
      externalEmail: typeof body.externalEmail === "string" ? body.externalEmail : null,
      civilCommunicatorAuthorName:
        typeof body.civilCommunicatorAuthorName === "string" ? body.civilCommunicatorAuthorName : null,
      participationKind: "external",
    },
    testMessageIds: Array.isArray(body.testMessageIds)
      ? body.testMessageIds.filter((value): value is string => typeof value === "string")
      : [],
    testDocumentIds: Array.isArray(body.testDocumentIds)
      ? body.testDocumentIds.filter((value): value is string => typeof value === "string")
      : [],
  });
  if (!replaced.ok) return NextResponse.json({ error: replaced.error }, { status: replaced.status });
  return NextResponse.json({
    previous: replaced.previous,
    coparent: replaced.coparent,
    excludedMessages: replaced.excludedMessages,
    excludedDocuments: replaced.excludedDocuments,
    invitationSent: false,
  });
}
