import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";
import { decryptSecret, encryptSecret } from "@/lib/gmail/crypto";
import { refreshAccessToken } from "@/lib/gmail/oauth";
import { savePreferredOutboundChannel } from "@/lib/communication/preferences";

type Admin = ReturnType<typeof getServiceRoleClient>;

export type GmailConnectionRow = {
  id: string;
  user_id: string;
  case_id: string;
  gmail_address: string;
  encrypted_refresh_token: string;
  scopes: string[] | null;
  history_id: string | null;
  status: "connected" | "expired" | "disconnected";
  last_sync_at: string | null;
  last_error: string | null;
};

export async function loadGmailConnection(
  admin: Admin,
  userId: string,
  caseId: string
): Promise<GmailConnectionRow | null | { missing: true }> {
  const { data, error } = await admin
    .from("gmail_connections")
    .select(
      "id, user_id, case_id, gmail_address, encrypted_refresh_token, scopes, history_id, status, last_sync_at, last_error"
    )
    .eq("user_id", userId)
    .eq("case_id", caseId)
    .maybeSingle();
  if (error) {
    if (isMissingRelation(error)) return { missing: true };
    throw new Error(error.message);
  }
  return (data as GmailConnectionRow | null) ?? null;
}

export async function loadGmailConnectionsForSync(
  admin: Admin
): Promise<GmailConnectionRow[]> {
  const { data, error } = await admin
    .from("gmail_connections")
    .select(
      "id, user_id, case_id, gmail_address, encrypted_refresh_token, scopes, history_id, status, last_sync_at, last_error"
    )
    .in("status", ["connected", "expired"]);
  if (error) {
    if (isMissingRelation(error)) return [];
    throw new Error(error.message);
  }
  return (data ?? []) as GmailConnectionRow[];
}

export async function saveGmailConnection(
  admin: Admin,
  input: {
    userId: string;
    caseId: string;
    gmailAddress: string;
    refreshToken: string;
    scopes: string[];
  }
): Promise<{ id: string } | { error: string }> {
  const encrypted = encryptSecret(input.refreshToken);
  const existing = await loadGmailConnection(admin, input.userId, input.caseId);
  if (existing && "missing" in existing) return { error: "Gmail connection storage is not available yet." };
  if (existing) {
    const updated = await admin
      .from("gmail_connections")
      .update({
        gmail_address: input.gmailAddress,
        encrypted_refresh_token: encrypted,
        scopes: input.scopes,
        status: "connected",
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existing.id)
      .select("id")
      .single();
    if (updated.error || !updated.data) return { error: updated.error?.message ?? "Could not update the Gmail connection." };
    await savePreferredOutboundChannel(admin, input.userId, input.caseId, "connected_gmail");
    return { id: (updated.data as { id: string }).id };
  }
  const inserted = await admin
    .from("gmail_connections")
    .insert({
      user_id: input.userId,
      case_id: input.caseId,
      gmail_address: input.gmailAddress,
      encrypted_refresh_token: encrypted,
      scopes: input.scopes,
      status: "connected",
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) return { error: inserted.error?.message ?? "Could not save the Gmail connection." };
  await savePreferredOutboundChannel(admin, input.userId, input.caseId, "connected_gmail");
  return { id: (inserted.data as { id: string }).id };
}

export async function accessTokenForConnection(
  admin: Admin,
  connection: GmailConnectionRow
): Promise<{ accessToken: string } | { expired: true; error: string }> {
  try {
    const refreshToken = decryptSecret(connection.encrypted_refresh_token);
    const tokens = await refreshAccessToken(refreshToken);
    if (!tokens.access_token) {
      await admin
        .from("gmail_connections")
        .update({
          status: "expired",
          last_error: tokens.error_description ?? tokens.error ?? "Gmail authorization expired.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", connection.id);
      return { expired: true, error: "Gmail authorization expired. Reconnect Gmail." };
    }
    return { accessToken: tokens.access_token };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gmail authorization expired.";
    await admin
      .from("gmail_connections")
      .update({
        status: "expired",
        last_error: message,
        updated_at: new Date().toISOString(),
      })
      .eq("id", connection.id);
    return {
      expired: true,
      error: message,
    };
  }
}

export function publicConnectionView(connection: GmailConnectionRow | null) {
  if (!connection || connection.status === "disconnected") {
    return { connected: false, status: "disconnected" as const, gmailAddress: null, lastSyncAt: null };
  }
  return {
    connected: connection.status === "connected",
    status: connection.status,
    gmailAddress: connection.gmail_address,
    lastSyncAt: connection.last_sync_at,
    lastError: connection.last_error,
  };
}
