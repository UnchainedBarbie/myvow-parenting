import { NextRequest, NextResponse } from "next/server";
import { getServiceRoleClient } from "@/lib/supabase/server";
import { saveGmailConnection } from "@/lib/gmail/connection";
import {
  exchangeAuthorizationCode,
  fetchGoogleEmail,
  GMAIL_SCOPES,
} from "@/lib/gmail/oauth";

function settingsRedirect(request: NextRequest, result: string) {
  return NextResponse.redirect(new URL(`/settings?gmail=${encodeURIComponent(result)}`, request.nextUrl.origin));
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError) return settingsRedirect(request, "denied");
  if (!code || !state) return settingsRedirect(request, "invalid");

  const admin = getServiceRoleClient();
  const stored = await admin
    .from("gmail_oauth_states")
    .select("state, user_id, case_id, code_verifier, redirect_uri, expires_at")
    .eq("state", state)
    .maybeSingle();
  if (stored.error || !stored.data) return settingsRedirect(request, "invalid");
  await admin.from("gmail_oauth_states").delete().eq("state", state);

  const row = stored.data as {
    user_id: string;
    case_id: string;
    code_verifier: string;
    redirect_uri: string;
    expires_at: string;
  };
  if (Date.parse(row.expires_at) < Date.now()) return settingsRedirect(request, "expired");

  const tokens = await exchangeAuthorizationCode({
    code,
    redirectUri: row.redirect_uri,
    verifier: row.code_verifier,
  });
  if (!tokens.access_token || !tokens.refresh_token) return settingsRedirect(request, "token");
  const email = await fetchGoogleEmail(tokens.access_token);
  if (!email) return settingsRedirect(request, "email");

  const saved = await saveGmailConnection(admin, {
    userId: row.user_id,
    caseId: row.case_id,
    gmailAddress: email,
    refreshToken: tokens.refresh_token,
    scopes: (tokens.scope ?? GMAIL_SCOPES.join(" ")).split(/\s+/).filter(Boolean),
  });
  if ("error" in saved) return settingsRedirect(request, "save");
  return settingsRedirect(request, "connected");
}
