import { createHash, randomBytes } from "node:crypto";

export const GMAIL_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
] as const;

export const ALLOWED_OAUTH_REDIRECTS = [
  "https://myvow-parenting.vercel.app/api/gmail/oauth/callback",
  "http://localhost:3000/api/gmail/oauth/callback",
] as const;

export function gmailClientId(): string {
  return process.env.GMAIL_CLIENT_ID?.trim() ?? "";
}

export function gmailClientSecret(): string {
  return process.env.GMAIL_CLIENT_SECRET?.trim() ?? "";
}

export function gmailOAuthConfigured(): boolean {
  return Boolean(gmailClientId() && gmailClientSecret() && process.env.GMAIL_TOKEN_ENCRYPTION_KEY?.trim());
}

export function resolveOAuthRedirectUri(origin: string): string | null {
  const configured = process.env.GMAIL_OAUTH_REDIRECT_URI?.trim();
  if (configured) return configured;
  const candidate = `${origin.replace(/\/$/, "")}/api/gmail/oauth/callback`;
  return (ALLOWED_OAUTH_REDIRECTS as readonly string[]).includes(candidate) ? candidate : null;
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function createOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

export function googleAuthorizeUrl(input: {
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const params = new URLSearchParams({
    client_id: gmailClientId(),
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: "S256",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export type GoogleTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

export async function exchangeAuthorizationCode(input: {
  code: string;
  redirectUri: string;
  verifier: string;
}): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    code: input.code,
    client_id: gmailClientId(),
    client_secret: gmailClientSecret(),
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
    code_verifier: input.verifier,
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  return (await response.json()) as GoogleTokenResponse;
}

export async function refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: gmailClientId(),
    client_secret: gmailClientSecret(),
    grant_type: "refresh_token",
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  return (await response.json()) as GoogleTokenResponse;
}

export async function fetchGoogleEmail(accessToken: string): Promise<string | null> {
  const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { email?: string };
  const email = body.email?.trim().toLowerCase() ?? "";
  return email || null;
}
