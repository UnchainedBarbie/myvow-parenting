import { NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { loadGmailConnection, publicConnectionView } from "@/lib/gmail/connection";
import { gmailOAuthConfigured } from "@/lib/gmail/oauth";

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const connection = await loadGmailConnection(auth.admin, auth.userId, auth.caseId);
  if (connection && "missing" in connection) {
    return NextResponse.json({
      configured: gmailOAuthConfigured(),
      migrationRequired: true,
      connected: false,
      status: "disconnected",
    });
  }
  return NextResponse.json({
    configured: gmailOAuthConfigured(),
    migrationRequired: false,
    ...publicConnectionView(connection),
  });
}
