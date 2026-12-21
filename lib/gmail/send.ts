import type { getServiceRoleClient } from "@/lib/supabase/server";
import { storeApprovedSnapshot, storeCapturedSource } from "@/lib/evidence/store";
import { gmailGet, gmailPost, isTransientGmailError } from "@/lib/gmail/api";
import {
  accessTokenForConnection,
  loadGmailConnection,
  type GmailConnectionRow,
} from "@/lib/gmail/connection";
import { loadPreferredOutboundChannel } from "@/lib/communication/preferences";
import { buildPlainMime, decodeGmailRaw, encodeGmailRaw } from "@/lib/gmail/mime";

type Admin = ReturnType<typeof getServiceRoleClient>;

export async function sendApprovedGmailMessage(
  admin: Admin,
  input: {
    userId: string;
    caseId: string;
    messageId: string;
    conversationId: string | null;
    to: string;
    subject: string;
    body: string;
    inReplyTo?: string | null;
    threadId?: string | null;
  }
): Promise<
  | { sent: false; skipped: true }
  | { sent: false; skipped: false; error: string; uncertain?: boolean; fromAddress?: string }
  | { sent: true; gmailMessageId: string; rfcMessageId: string; fromAddress: string }
> {
  const connection = await loadGmailConnection(admin, input.userId, input.caseId);
  const preferredChannel = await loadPreferredOutboundChannel(admin, input.userId, input.caseId);
  const disposition = gmailSendDisposition(connection, preferredChannel);
  if (disposition.action === "fallback_postmark") {
    return { sent: false, skipped: true };
  }
  if (disposition.action === "block") {
    return { sent: false, skipped: false, error: disposition.error };
  }
  return sendWithConnection(admin, connection as GmailConnectionRow, input);
}

export function gmailSendDisposition(
  connection: GmailConnectionRow | null | { missing: true },
  preferredChannel: "connected_gmail" | "existing_ingest" | null = null
): { action: "send_gmail" } | { action: "fallback_postmark" } | { action: "block"; error: string } {
  const gmailSelected =
    preferredChannel === "connected_gmail" ||
    (preferredChannel !== "existing_ingest" && Boolean(connection && !("missing" in connection)));
  if (!gmailSelected) {
    return { action: "fallback_postmark" };
  }
  if (!connection || "missing" in connection || connection.status === "disconnected") {
    return {
      action: "block",
      error: "Gmail is the selected communication channel and is disconnected. Reconnect Gmail or change the channel before sending.",
    };
  }
  if (connection.status === "expired") {
    return {
      action: "block",
      error: "Gmail authorization expired. Reconnect Gmail or change the communication channel before sending.",
    };
  }
  if (connection.status !== "connected") {
    return {
      action: "block",
      error: "Gmail is the selected communication channel and is not available. Reconnect Gmail or change the channel before sending.",
    };
  }
  return { action: "send_gmail" };
}

async function sendWithConnection(
  admin: Admin,
  connection: GmailConnectionRow,
  input: {
    caseId: string;
    messageId: string;
    conversationId: string | null;
    to: string;
    subject: string;
    body: string;
    inReplyTo?: string | null;
    threadId?: string | null;
  }
): Promise<
  | { sent: false; skipped: false; error: string; uncertain?: boolean; fromAddress?: string }
  | { sent: true; gmailMessageId: string; rfcMessageId: string; fromAddress: string }
> {
  const token = await accessTokenForConnection(admin, connection);
  if ("expired" in token) return { sent: false, skipped: false, error: token.error, fromAddress: connection.gmail_address };

  const rfcMessageId = `<msg-${input.messageId}@myvow.in>`;
  const mime = buildPlainMime({
    from: connection.gmail_address,
    to: input.to,
    subject: input.subject,
    body: input.body,
    messageId: rfcMessageId,
    inReplyTo: input.inReplyTo,
    references: input.inReplyTo,
  });
  const approvedAt = new Date().toISOString();
  await storeApprovedSnapshot(admin, {
    caseId: input.caseId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    raw: Buffer.from(mime, "utf8"),
    approvedAt,
  });

  try {
    const sent = await gmailPost<{ id: string; threadId?: string }>(token.accessToken, "messages/send", {
      raw: encodeGmailRaw(mime),
      threadId: input.threadId ?? undefined,
    });
    const rawSent = await gmailGet<{ raw?: string; threadId?: string }>(
      token.accessToken,
      `messages/${encodeURIComponent(sent.id)}?format=raw`
    );
    if (rawSent.raw) {
      await storeCapturedSource(admin, {
        caseId: input.caseId,
        conversationId: input.conversationId,
        messageId: input.messageId,
        provider: "gmail",
        providerMessageId: sent.id,
        rfcMessageId,
        threadId: sent.threadId ?? rawSent.threadId ?? null,
        raw: decodeGmailRaw(rawSent.raw),
      });
    }
    const record = await admin
      .from("evidence_records")
      .select("id")
      .eq("message_id", input.messageId)
      .maybeSingle();
    if (record.data?.id) {
      await admin.from("evidence_events").insert({
        evidence_record_id: record.data.id,
        case_id: input.caseId,
        event_type: "transmission",
        provider: "gmail",
        provider_event_id: sent.id,
        occurred_at: new Date().toISOString(),
      });
    }
    return { sent: true, gmailMessageId: sent.id, rfcMessageId, fromAddress: connection.gmail_address };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gmail send failed.";
    const record = await admin
      .from("evidence_records")
      .select("id")
      .eq("message_id", input.messageId)
      .maybeSingle();
    if (record.data?.id) {
      await admin.from("evidence_events").insert({
        evidence_record_id: record.data.id,
        case_id: input.caseId,
        event_type: isTransientGmailError(error) ? "transmission_uncertain" : "transmission_failed",
        provider: "gmail",
        detail: message,
        occurred_at: new Date().toISOString(),
      });
    }
    return {
      sent: false,
      skipped: false,
      error: message,
      uncertain: isTransientGmailError(error),
      fromAddress: connection.gmail_address,
    };
  }
}
