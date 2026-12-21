import { NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { loadGmailConnection } from "@/lib/gmail/connection";
import { syncGmailConnectionLocked } from "@/lib/gmail/sync";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const connection = await loadGmailConnection(auth.admin, auth.userId, auth.caseId);
  if (!connection || "missing" in connection) {
    return NextResponse.json({ error: "Gmail is not connected." }, { status: 400 });
  }
  try {
    const result = await syncGmailConnectionLocked(auth.admin, connection, `manual-${auth.userId}-${Date.now()}`);
    if (result.error) return NextResponse.json(result, { status: 409 });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Gmail sync failed." },
      { status: 500 }
    );
  }
}
