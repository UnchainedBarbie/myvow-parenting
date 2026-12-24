import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { saveOrdinaryCoparentEmail } from "@/lib/cases/coparent-email";
import { holdScheduledSendsForRecipientChange } from "@/lib/communication/scheduled-sends";

export async function PATCH(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { email?: unknown; confirm?: unknown };
  if (body.email !== null && typeof body.email !== "string") {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  const email = body.email === null ? null : body.email;
  const saved = await saveOrdinaryCoparentEmail(auth.admin, {
    caseId: auth.caseId,
    viewerId: auth.userId,
    email,
    confirm: body.confirm === true,
  });
  if (!saved.ok) return NextResponse.json({ error: saved.error }, { status: saved.status });
  const held = saved.unchanged
    ? 0
    : await holdScheduledSendsForRecipientChange(auth.admin, {
        userId: auth.userId,
        caseId: auth.caseId,
        previousEmail: saved.previousEmail,
        nextEmail: saved.email,
      });
  return NextResponse.json({
    email: saved.email,
    unchanged: saved.unchanged,
    held,
    invitationSent: false,
    identityChanged: false,
  });
}
