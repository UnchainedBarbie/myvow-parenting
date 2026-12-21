import { NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { loadGmailConnection } from "@/lib/gmail/connection";

export async function POST() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const connection = await loadGmailConnection(auth.admin, auth.userId, auth.caseId);
  if (!connection || "missing" in connection) {
    return NextResponse.json({ ok: true, connected: false });
  }
  await auth.admin
    .from("gmail_connections")
    .update({
      status: "disconnected",
      encrypted_refresh_token: "disconnected",
      updated_at: new Date().toISOString(),
    })
    .eq("id", connection.id);
  return NextResponse.json({ ok: true, connected: false });
}
