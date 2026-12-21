import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import {
  createOAuthState,
  createPkcePair,
  gmailOAuthConfigured,
  googleAuthorizeUrl,
  resolveOAuthRedirectUri,
} from "@/lib/gmail/oauth";

export async function GET(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  if (!gmailOAuthConfigured()) {
    return NextResponse.json({ error: "Gmail is not configured on the server." }, { status: 503 });
  }
  const redirectUri = resolveOAuthRedirectUri(request.nextUrl.origin);
  if (!redirectUri) {
    return NextResponse.json({ error: "This host is not an authorized Gmail redirect." }, { status: 400 });
  }
  const state = createOAuthState();
  const pkce = createPkcePair();
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const inserted = await auth.admin.from("gmail_oauth_states").insert({
    state,
    user_id: auth.userId,
    case_id: auth.caseId,
    code_verifier: pkce.verifier,
    redirect_uri: redirectUri,
    client_kind: "web",
    return_to: "/settings?gmail=connected",
    expires_at: expires,
  });
  if (inserted.error) {
    return NextResponse.json(
      { error: "Gmail connection storage is not available yet. Apply the evidence migration first." },
      { status: 503 }
    );
  }
  return NextResponse.redirect(
    googleAuthorizeUrl({ redirectUri, state, challenge: pkce.challenge })
  );
}
