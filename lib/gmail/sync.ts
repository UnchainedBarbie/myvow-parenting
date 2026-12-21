import type { getServiceRoleClient } from "@/lib/supabase/server";
import { ingestMessage } from "@/lib/messages/ingest-message";
import { recordEmailIntake } from "@/lib/messages/record-email-intake";
import { resolveInboundSender } from "@/lib/messages/resolve-inbound-sender";
import { sha256Hex } from "@/lib/evidence/hash";
import { storeCapturedSource, storeEvidenceBytes } from "@/lib/evidence/store";
import { classifyCivilCommunicatorNotice } from "@/lib/civil-communicator/classify";
import { extractMailbox, gmailAllowlistQuery, loadGmailAllowlist } from "@/lib/gmail/allowlist";
import { gmailGet } from "@/lib/gmail/api";
import {
  accessTokenForConnection,
  type GmailConnectionRow,
} from "@/lib/gmail/connection";
import { decodeGmailRaw, parseRfc822 } from "@/lib/gmail/mime";

type Admin = ReturnType<typeof getServiceRoleClient>;

type GmailList = { messages?: { id: string; threadId: string }[]; nextPageToken?: string };
type GmailRaw = { id: string; threadId: string; raw?: string; historyId?: string };

async function resolveConversation(
  admin: Admin,
  caseId: string,
  subject: string | null,
  threadId: string | null
): Promise<string | null> {
  if (threadId) {
    const existing = await admin
      .from("conversations")
      .select("id")
      .eq("case_id", caseId)
      .eq("email_thread_id", threadId)
      .maybeSingle();
    if (existing.data?.id) return existing.data.id as string;
  }
  const created = await admin
    .from("conversations")
    .insert({
      case_id: caseId,
      subject: (subject ?? "").trim() || "Email",
      email_thread_id: threadId,
      thread_type: "coparent",
      status: "open",
    })
    .select("id")
    .single();
  return (created.data as { id?: string } | null)?.id ?? null;
}

export async function syncGmailConnection(
  admin: Admin,
  connection: GmailConnectionRow
): Promise<{ imported: number; skipped: number; error: string | null }> {
  if (connection.status !== "connected") {
    return { imported: 0, skipped: 0, error: "Gmail is not connected." };
  }
  const token = await accessTokenForConnection(admin, connection);
  if ("expired" in token) return { imported: 0, skipped: 0, error: token.error };

  const allowlist = await loadGmailAllowlist(admin, connection.case_id);
  const query = gmailAllowlistQuery(allowlist.emails);
  if (!query) return { imported: 0, skipped: 0, error: "No authorized sender addresses are on file." };

  let imported = 0;
  let skipped = 0;
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, maxResults: "20" });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await gmailGet<GmailList>(token.accessToken, `messages?${params.toString()}`);
    for (const item of list.messages ?? []) {
      const rawMessage = await gmailGet<GmailRaw>(
        token.accessToken,
        `messages/${encodeURIComponent(item.id)}?format=raw`
      );
      if (!rawMessage.raw) {
        skipped += 1;
        continue;
      }
      const existingSource = await admin
        .from("evidence_sources")
        .select("id")
        .eq("case_id", connection.case_id)
        .eq("provider", "gmail")
        .eq("provider_message_id", rawMessage.id)
        .maybeSingle();
      if (existingSource.data?.id) {
        skipped += 1;
        continue;
      }

      const raw = decodeGmailRaw(rawMessage.raw);
      const parsed = parseRfc822(raw);
      const fromEmail = extractMailbox(parsed.from);
      if (!fromEmail || !allowlist.emails.includes(fromEmail)) {
        skipped += 1;
        continue;
      }
      if (fromEmail === connection.gmail_address.toLowerCase()) {
        skipped += 1;
        continue;
      }

      const civil = classifyCivilCommunicatorNotice({
        fromEmail,
        subject: parsed.subject,
        confirmedSenders: allowlist.civilCommunicator,
      });

      const conversationId = await resolveConversation(
        admin,
        connection.case_id,
        parsed.subject,
        rawMessage.threadId ?? null
      );

      if (civil.matched && civil.administrative) {
        const placeholder = await admin
          .from("evidence_records")
          .insert({
            case_id: connection.case_id,
            conversation_id: conversationId,
            communication_id: rawMessage.id,
            retention_class: "platform_admin",
            source_status: "captured_original",
          })
          .select("id")
          .single();
        if (placeholder.data?.id) {
          const path = `${connection.case_id}/admin/${rawMessage.id}.eml`;
          const stored = await storeEvidenceBytes(admin, {
            caseId: connection.case_id,
            path,
            bytes: raw,
            contentType: "message/rfc822",
          });
          if (!("error" in stored)) {
            await admin.from("evidence_sources").insert({
              evidence_record_id: placeholder.data.id,
              case_id: connection.case_id,
              provider: "gmail",
              provider_message_id: rawMessage.id,
              rfc_message_id: parsed.messageId,
              thread_id: rawMessage.threadId,
              storage_path: path,
              sha256: stored.sha256,
              source_status: "captured_original",
            });
          }
          await admin.from("civil_communicator_reviews").insert({
            case_id: connection.case_id,
            evidence_record_id: placeholder.data.id,
            status: civil.status,
            subject: parsed.subject,
          });
          await admin.from("evidence_events").insert({
            evidence_record_id: placeholder.data.id,
            case_id: connection.case_id,
            event_type: civil.status === "unknown" ? "review" : civil.status,
            provider: "gmail",
            provider_event_id: rawMessage.id,
            detail: parsed.subject,
          });
        }
        imported += 1;
        continue;
      }

      const sender = await resolveInboundSender(connection.case_id, fromEmail);
      if (!sender.isKnownCaseMember || !sender.caseMemberId) {
        skipped += 1;
        continue;
      }

      const intake = await recordEmailIntake(admin, {
        caseId: connection.case_id,
        caseMemberId: sender.caseMemberId,
        fromEmail,
        subject: parsed.subject ?? "",
        messageId: parsed.messageId,
        inReplyTo: parsed.inReplyTo,
        referencesHeader: parsed.references,
        branch: "coparent",
        submittedByUserId: sender.userId,
      });
      if (!("id" in intake)) {
        skipped += 1;
        continue;
      }
      if (!conversationId) {
        skipped += 1;
        continue;
      }

      const ingested = await ingestMessage({
        case_id: connection.case_id,
        original_content: parsed.text || "[No message body]",
        conversation_id: conversationId,
        sender_id: sender.userId,
        sender_external_email: fromEmail,
        recipient_email: extractMailbox(parsed.to),
        recipient_cc: parsed.cc,
        email_message_id: parsed.messageId,
        has_attachments: parsed.attachments.length > 0,
      });

      await storeCapturedSource(admin, {
        caseId: connection.case_id,
        conversationId,
        messageId: ingested.message_id,
        provider: "gmail",
        providerMessageId: rawMessage.id,
        rfcMessageId: parsed.messageId,
        threadId: rawMessage.threadId,
        raw,
        parties: [
          ...(fromEmail ? [{ role: "from" as const, address: fromEmail }] : []),
          ...(extractMailbox(parsed.to) ? [{ role: "to" as const, address: extractMailbox(parsed.to)! }] : []),
        ],
      });

      if (!ingested.created) {
        skipped += 1;
        continue;
      }

      for (const attachment of parsed.attachments) {
        const safeName = attachment.fileName.replace(/[^a-zA-Z0-9.-]/g, "_");
        const storagePath = `${connection.case_id}/${connection.user_id}/${Date.now()}-${safeName}`;
        const uploaded = await admin.storage.from("documents").upload(storagePath, attachment.bytes, {
          contentType: attachment.mimeType,
          upsert: false,
        });
        if (uploaded.error) continue;
        const doc = await admin
          .from("documents")
          .insert({
            case_id: connection.case_id,
            uploaded_by: connection.user_id,
            title: attachment.fileName,
            file_name: attachment.fileName,
            file_size_bytes: attachment.bytes.length,
            mime_type: attachment.mimeType,
            storage_path: storagePath,
            category: "other",
            description: parsed.subject || attachment.fileName,
            content_hash: sha256Hex(attachment.bytes),
            visibility: "parents_only",
            status: "pending",
          })
          .select("id")
          .single();
        if (doc.data?.id) {
          await admin.from("message_documents").insert({
            message_id: ingested.message_id,
            document_id: doc.data.id,
          });
        } else {
          await admin.storage.from("documents").remove([storagePath]);
        }
      }
      imported += 1;
    }
    pageToken = list.nextPageToken;
  } while (pageToken);

  await admin
    .from("gmail_connections")
    .update({
      last_sync_at: new Date().toISOString(),
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", connection.id);

  return { imported, skipped, error: null };
}
