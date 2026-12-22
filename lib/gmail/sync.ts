import type { getServiceRoleClient } from "@/lib/supabase/server";
import { ingestMessage } from "@/lib/messages/ingest-message";
import { recordEmailIntake } from "@/lib/messages/record-email-intake";
import { resolveInboundSender } from "@/lib/messages/resolve-inbound-sender";
import { announceIncomingMessage } from "@/lib/messages/deliver-parent-message";
import { messageRefPattern } from "@/lib/messages/incoming-notice";
import { parentDirectory } from "@/lib/messages/case-parents";
import type { AttachmentNotice } from "@/lib/messages/inbound-attachment";
import { sha256Hex } from "@/lib/evidence/hash";
import { storeCapturedSource } from "@/lib/evidence/store";
import {
  classifyCivilCommunicatorNotice,
  civilCommunicatorNoticeLabel,
} from "@/lib/civil-communicator/classify";
import {
  reconcileCivilCommunicatorReview,
  resolveCivilCommunicatorAuthor,
} from "@/lib/civil-communicator/reconcile";
import { civilCommunicatorReviewNote } from "@/lib/civil-communicator/review-note";
import { CIVIL_COMMUNICATOR_OBSERVED_CATEGORIES } from "@/lib/civil-communicator/parse";
import { extractMailbox, gmailAllowlistQuery, loadGmailAllowlist } from "@/lib/gmail/allowlist";
import { gmailGet, isTransientGmailError } from "@/lib/gmail/api";
import {
  accessTokenForConnection,
  type GmailConnectionRow,
} from "@/lib/gmail/connection";
import { listHistoryMessageRefs, loadMailboxHistoryId, type GmailMessageRef } from "@/lib/gmail/history";
import { decodeGmailRaw, parseRfc822 } from "@/lib/gmail/mime";
import { notifyGmailReconnectRequired } from "@/lib/gmail/notify-reconnect";
import { acquireGmailSyncLock, releaseGmailSyncLock } from "@/lib/gmail/sync-lock";

type Admin = ReturnType<typeof getServiceRoleClient>;

type GmailList = { messages?: { id: string; threadId: string }[]; nextPageToken?: string };
type GmailRaw = { id: string; threadId: string; raw?: string; historyId?: string };

export type GmailSyncResult = {
  retrieved: number;
  authorized: number;
  imported: number;
  duplicated: number;
  unauthorized: number;
  failed: number;
  error: string | null;
};

export function gmailSyncSummary(
  result: Pick<GmailSyncResult, "retrieved" | "authorized" | "imported" | "duplicated" | "unauthorized" | "failed">
): string {
  return `Retrieved ${result.retrieved} · authorized ${result.authorized} · imported ${result.imported} · duplicates skipped ${result.duplicated} · unauthorized skipped ${result.unauthorized} · failed ${result.failed}`;
}

async function recordSyncEvent(
  admin: Admin,
  connection: GmailConnectionRow,
  eventType: string,
  detail: string,
  providerMessageId?: string | null
) {
  try {
    await admin.from("gmail_sync_events").insert({
      connection_id: connection.id,
      case_id: connection.case_id,
      event_type: eventType,
      provider_message_id: providerMessageId ?? null,
      detail,
    });
  } catch {
    // Sync results still return even if the event log is unavailable.
  }
}

function rfcThreadCandidates(input: {
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
}): string[] {
  const ids: string[] = [];
  const add = (value: string | null | undefined) => {
    const id = (value ?? "").trim();
    if (id && !ids.includes(id)) ids.push(id);
  };
  add(input.inReplyTo);
  for (const part of (input.references ?? "").split(/\s+/)) add(part);
  add(input.messageId);
  return ids;
}

async function resolveConversation(
  admin: Admin,
  input: {
    caseId: string;
    userId: string;
    subject: string | null;
    threadId: string | null;
    messageId?: string | null;
    inReplyTo?: string | null;
    references?: string | null;
  }
): Promise<string | null> {
  const threadIds = [input.threadId, ...rfcThreadCandidates(input)].filter(
    (value): value is string => Boolean((value ?? "").trim())
  );
  for (const threadId of threadIds) {
    const existing = await admin
      .from("conversations")
      .select("id")
      .eq("case_id", input.caseId)
      .eq("email_thread_id", threadId)
      .maybeSingle();
    if (existing.data?.id) return existing.data.id as string;
  }
  if (threadIds.length > 0) {
    const byMessage = await admin
      .from("messages")
      .select("conversation_id")
      .eq("case_id", input.caseId)
      .in("email_message_id", threadIds)
      .not("conversation_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);
    const conversationId = ((byMessage.data ?? [])[0] as { conversation_id?: string | null } | undefined)
      ?.conversation_id;
    if (conversationId) return conversationId;
  }
  const created = await admin
    .from("conversations")
    .insert({
      case_id: input.caseId,
      subject: (input.subject ?? "").trim() || "Email",
      email_thread_id: input.threadId || input.messageId || null,
      thread_type: "coparent",
      status: "open",
      created_by: input.userId,
    })
    .select("id")
    .single();
  return (created.data as { id?: string } | null)?.id ?? null;
}

async function announceImportedMessage(
  admin: Admin,
  input: {
    caseId: string;
    conversationId: string;
    messageId: string;
    recipientUserId: string;
    senderId: string | null;
    failedAttachments?: AttachmentNotice[];
    reviewNotice?: boolean;
    reviewSummary?: string | null;
  }
) {
  const directory = await parentDirectory(admin, input.caseId, input.senderId ?? "");
  await announceIncomingMessage(admin, {
    caseId: input.caseId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    recipientUserId: input.recipientUserId,
    senderName: directory.senderName,
    failedAttachments: input.failedAttachments,
    reviewNotice: input.reviewNotice === true,
    reviewSummary: input.reviewSummary ?? null,
  });
}

async function saveIncomingAttachments(
  admin: Admin,
  input: {
    caseId: string;
    userId: string;
    messageId: string;
    subject: string | null;
    attachments: { fileName: string; mimeType: string; bytes: Buffer }[];
  }
): Promise<AttachmentNotice[]> {
  const failed: AttachmentNotice[] = [];
  for (const attachment of input.attachments) {
    const hash = sha256Hex(attachment.bytes);
    const existing = await admin
      .from("documents")
      .select("id")
      .eq("case_id", input.caseId)
      .eq("content_hash", hash)
      .eq("file_name", attachment.fileName)
      .limit(1)
      .maybeSingle();
    if (existing.data?.id) {
      await admin.from("message_documents").insert({
        message_id: input.messageId,
        document_id: existing.data.id,
      });
      continue;
    }
    const safeName = attachment.fileName.replace(/[^a-zA-Z0-9.-]/g, "_");
    const storagePath = `${input.caseId}/${input.userId}/${Date.now()}-${safeName}`;
    const uploaded = await admin.storage.from("documents").upload(storagePath, attachment.bytes, {
      contentType: attachment.mimeType,
      upsert: false,
    });
    if (uploaded.error) {
      failed.push({ filename: attachment.fileName, reason: "The file could not be saved." });
      continue;
    }
    const doc = await admin
      .from("documents")
      .insert({
        case_id: input.caseId,
        uploaded_by: input.userId,
        title: attachment.fileName,
        file_name: attachment.fileName,
        file_size_bytes: attachment.bytes.length,
        mime_type: attachment.mimeType,
        storage_path: storagePath,
        category: "other",
        description: input.subject || attachment.fileName,
        content_hash: hash,
        visibility: "parents_only",
        status: "pending",
      })
      .select("id")
      .single();
    if (doc.data?.id) {
      await admin.from("message_documents").insert({
        message_id: input.messageId,
        document_id: doc.data.id,
      });
    } else {
      await admin.storage.from("documents").remove([storagePath]);
      failed.push({
        filename: attachment.fileName,
        reason: "The file was stored but could not be linked to this message.",
      });
    }
  }
  return failed;
}

async function recoverImportedGmailMessage(
  admin: Admin,
  connection: GmailConnectionRow,
  providerMessageId: string
): Promise<boolean> {
  const source = await admin
    .from("evidence_sources")
    .select("evidence_record_id, storage_path")
    .eq("case_id", connection.case_id)
    .eq("provider", "gmail")
    .eq("provider_message_id", providerMessageId)
    .maybeSingle();
  const recordId = (source.data as { evidence_record_id?: string | null } | null)?.evidence_record_id;
  if (!recordId) return false;
  const record = await admin
    .from("evidence_records")
    .select("message_id, conversation_id")
    .eq("id", recordId)
    .maybeSingle();
  const messageId = (record.data as { message_id?: string | null } | null)?.message_id;
  const conversationId = (record.data as { conversation_id?: string | null } | null)?.conversation_id;
  if (!messageId || !conversationId) return false;

  const storagePath = (source.data as { storage_path?: string | null } | null)?.storage_path;
  if (storagePath) {
    const downloaded = await admin.storage.from("evidence").download(storagePath);
    if (downloaded.data) {
      const parsed = parseRfc822(Buffer.from(await downloaded.data.arrayBuffer()));
      const linked = await admin.from("message_documents").select("document_id").eq("message_id", messageId);
      if ((linked.data ?? []).length === 0 && parsed.attachments.length > 0) {
        await saveIncomingAttachments(admin, {
          caseId: connection.case_id,
          userId: connection.user_id,
          messageId,
          subject: parsed.subject,
          attachments: parsed.attachments,
        });
      }
    }
  }

  const heard = await admin
    .from("sage_journal_messages")
    .select("id")
    .eq("source_message_id", messageId)
    .limit(1);
  if ((heard.data ?? []).length > 0) return false;

  const noticePattern = messageRefPattern(messageId);
  const priorNotice = noticePattern
    ? await admin
        .from("parent_notifications")
        .select("id")
        .eq("user_id", connection.user_id)
        .eq("case_id", connection.case_id)
        .like("message", noticePattern)
        .limit(1)
    : { data: [] };
  if ((priorNotice.data ?? []).length > 0) return false;

  await announceImportedMessage(admin, {
    caseId: connection.case_id,
    conversationId,
    messageId,
    recipientUserId: connection.user_id,
    senderId: null,
  });
  return true;
}

async function listAllowlistMessages(accessToken: string, query: string): Promise<GmailMessageRef[]> {
  const refs: GmailMessageRef[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q: query, maxResults: "20" });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await gmailGet<GmailList>(accessToken, `messages?${params.toString()}`);
    for (const item of list.messages ?? []) refs.push(item);
    pageToken = list.nextPageToken;
  } while (pageToken);
  return refs;
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function syncGmailConnection(
  admin: Admin,
  connection: GmailConnectionRow
): Promise<GmailSyncResult> {
  const empty = { retrieved: 0, authorized: 0, imported: 0, duplicated: 0, unauthorized: 0, failed: 0 };
  if (connection.status !== "connected") {
    if (connection.status === "expired") await notifyGmailReconnectRequired(admin, connection);
    return { ...empty, error: "Gmail is not connected." };
  }
  const token = await accessTokenForConnection(admin, connection);
  if ("expired" in token) {
    await notifyGmailReconnectRequired(admin, { ...connection, status: "expired" });
    return { ...empty, error: token.error };
  }

  const allowlist = await loadGmailAllowlist(admin, connection.case_id);
  const query = gmailAllowlistQuery(allowlist.emails);
  if (!query) return { ...empty, error: "No authorized sender addresses are on file." };

  let retrieved = 0;
  let authorized = 0;
  let imported = 0;
  let duplicated = 0;
  let unauthorized = 0;
  let failed = 0;
  let nextHistoryId = connection.history_id;
  let items: GmailMessageRef[] = [];
  if (connection.history_id) {
    const history = await listHistoryMessageRefs(token.accessToken, connection.history_id);
    if (history.expired) {
      items = await listAllowlistMessages(token.accessToken, query);
      nextHistoryId = await loadMailboxHistoryId(token.accessToken);
    } else {
      items = history.refs;
      nextHistoryId = history.historyId ?? connection.history_id;
    }
  } else {
    items = await listAllowlistMessages(token.accessToken, query);
    nextHistoryId = await loadMailboxHistoryId(token.accessToken);
  }

  for (const item of items) {
      retrieved += 1;
      const rawMessage = await gmailGet<GmailRaw>(
        token.accessToken,
        `messages/${encodeURIComponent(item.id)}?format=raw`
      );
      if (!rawMessage.raw) {
        failed += 1;
        await recordSyncEvent(admin, connection, "failed", "Gmail returned no raw message.", item.id);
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
        authorized += 1;
        const recovered = await recoverImportedGmailMessage(admin, connection, rawMessage.id);
        if (recovered) {
          imported += 1;
          await recordSyncEvent(
            admin,
            connection,
            "imported",
            "Completed a previously captured message.",
            rawMessage.id
          );
        } else {
          duplicated += 1;
          await recordSyncEvent(admin, connection, "duplicated", "Already imported.", rawMessage.id);
        }
        continue;
      }

      const raw = decodeGmailRaw(rawMessage.raw);
      const parsed = parseRfc822(raw);
      const fromEmail = extractMailbox(parsed.from);
      if (!fromEmail || !allowlist.emails.includes(fromEmail)) {
        unauthorized += 1;
        await recordSyncEvent(admin, connection, "unauthorized", "Sender is not on the authorized allowlist.", rawMessage.id);
        continue;
      }
      if (fromEmail === connection.gmail_address.toLowerCase()) {
        unauthorized += 1;
        await recordSyncEvent(admin, connection, "unauthorized", "Message was sent from the connected Gmail account.", rawMessage.id);
        continue;
      }
      authorized += 1;

      const civil = classifyCivilCommunicatorNotice({
        fromEmail,
        subject: parsed.subject,
        body: parsed.text,
        html: parsed.html,
        confirmedSenders: allowlist.civilCommunicator,
      });

      const conversationId = await resolveConversation(admin, {
        caseId: connection.case_id,
        userId: connection.user_id,
        subject: parsed.subject,
        threadId: rawMessage.threadId ?? null,
        messageId: parsed.messageId,
        inReplyTo: parsed.inReplyTo,
        references: parsed.references,
      });

      if (civil.matched && civil.administrative) {
        if (!conversationId) {
          failed += 1;
          await recordSyncEvent(admin, connection, "failed", "Conversation could not be created.", rawMessage.id);
          continue;
        }
        const ingested = await ingestMessage({
          case_id: connection.case_id,
          original_content: parsed.text || parsed.html || parsed.subject || "[Civil Communicator notice]",
          conversation_id: conversationId,
          sender_id: null,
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
          duplicated += 1;
          await recordSyncEvent(admin, connection, "duplicated", "Civil Communicator notice already stored.", rawMessage.id);
          continue;
        }
        const record = await admin
          .from("evidence_records")
          .select("id")
          .eq("message_id", ingested.message_id)
          .maybeSingle();
        await admin
          .from("messages")
          .update({
            record_exclusion_reason: `${civilCommunicatorNoticeLabel(civil.kind)}. This notice is preserved as evidence and is not a co-parent communication.`,
          })
          .eq("id", ingested.message_id);
        const reconciled = await reconcileCivilCommunicatorReview(admin, {
          caseId: connection.case_id,
          conversationId,
          noticeMessageId: ingested.message_id,
          classification: civil,
          noticeBody: parsed.text || "",
        });
        if (civil.commId) {
          await admin
            .from("messages")
            .update({ external_comm_id: civil.commId })
            .eq("id", ingested.message_id)
            .is("external_comm_id", null);
        }
        let submittedWording: string | null = null;
        if (reconciled.matchedMessageId) {
          const submitted = await admin
            .from("messages")
            .select("original_content")
            .eq("id", reconciled.matchedMessageId)
            .maybeSingle();
          submittedWording =
            ((submitted.data as { original_content?: string | null } | null)?.original_content ?? "").trim() || null;
        }
        if (record.data?.id) {
          const parsedNotice = civil.parsed;
          const reviewRow = {
            case_id: connection.case_id,
            message_id: ingested.message_id,
            conversation_id: conversationId,
            evidence_record_id: record.data.id,
            comm_id: civil.commId,
            status: civil.status,
            notice_kind: civil.kind,
            subject: parsed.subject,
            matched_message_id: reconciled.matchedMessageId,
            provider_conversation_id: parsedNotice?.conversationId ?? null,
            review_action: parsedNotice?.reviewAction ?? null,
            review_codes: parsedNotice?.reviewCodes ?? [],
            review_comment: parsedNotice?.reviewComment ?? null,
            forwarded_wording: parsedNotice?.forwardedWording ?? null,
            forwarded: parsedNotice?.forwarded ?? null,
            author_name: parsedNotice?.authorName ?? null,
            category: parsedNotice?.category ?? null,
            subcategory: parsedNotice?.subcategory ?? null,
            file_referenced: parsedNotice?.fileReferenced ?? null,
            needs_review:
              !reconciled.matchedMessageId || reconciled.ambiguous || civil.kind === "unknown",
          };
          const insertedReview = await admin.from("civil_communicator_reviews").insert(reviewRow);
          if (insertedReview.error) {
            await admin.from("civil_communicator_reviews").insert({
              case_id: connection.case_id,
              message_id: ingested.message_id,
              evidence_record_id: record.data.id,
              comm_id: civil.commId,
              status: civil.status,
              subject: parsed.subject,
            });
          }
          await admin.from("evidence_events").insert({
            evidence_record_id: record.data.id,
            case_id: connection.case_id,
            event_type: civil.status === "unknown" ? "review" : civil.status,
            provider: "gmail",
            provider_event_id: rawMessage.id,
            detail: [
              parsed.subject,
              reconciled.matchedMessageId ? `matched ${reconciled.matchedMessageId}` : "unmatched",
              reconciled.ambiguous ? "association needs review" : null,
              parsedNotice?.forwardedWording ? "forwarded wording preserved separately" : null,
              civil.kind === "accepted" ? "Acceptance is not confirmed delivery." : null,
              civil.kind === "rejected" || parsedNotice?.forwarded === false
                ? "Rejected communications are not received by the co-parent."
                : null,
            ]
              .filter(Boolean)
              .join(" · "),
          });
        }
        const failedAttachments = await saveIncomingAttachments(admin, {
          caseId: connection.case_id,
          userId: connection.user_id,
          messageId: ingested.message_id,
          subject: parsed.subject,
          attachments: parsed.attachments,
        });
        await announceImportedMessage(admin, {
          caseId: connection.case_id,
          conversationId,
          messageId: ingested.message_id,
          recipientUserId: connection.user_id,
          senderId: null,
          failedAttachments,
          reviewNotice: true,
          reviewSummary: civilCommunicatorReviewNote({
            kind: civil.kind,
            parsed: civil.parsed,
            submittedWording,
            ambiguous: reconciled.ambiguous,
          }),
        });
        imported += 1;
        continue;
      }

      const sender = await resolveInboundSender(connection.case_id, fromEmail);
      const confirmedCivil = civil.matched && civil.officialCommunication;
      const civilAuthor = confirmedCivil
        ? await resolveCivilCommunicatorAuthor(admin, {
            caseId: connection.case_id,
            authorName: civil.parsed?.authorName ?? null,
          })
        : { userId: null, ambiguous: false };
      if ((!sender.isKnownCaseMember || !sender.caseMemberId) && !confirmedCivil) {
        unauthorized += 1;
        await recordSyncEvent(admin, connection, "unauthorized", "Sender is not a known case member.", rawMessage.id);
        continue;
      }

      if (sender.caseMemberId && !confirmedCivil) {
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
          if ("duplicate" in intake) {
            duplicated += 1;
            await recordSyncEvent(admin, connection, "duplicated", "Email intake already recorded.", rawMessage.id);
          } else {
            failed += 1;
            await recordSyncEvent(admin, connection, "failed", intake.error, rawMessage.id);
          }
          continue;
        }
      }
      if (!conversationId) {
        failed += 1;
        await recordSyncEvent(admin, connection, "failed", "Conversation could not be created.", rawMessage.id);
        continue;
      }

      const ingested = await ingestMessage({
        case_id: connection.case_id,
        original_content: confirmedCivil
          ? civil.parsed?.communicationBody || parsed.text || "[No message body]"
          : parsed.text || "[No message body]",
        conversation_id: conversationId,
        sender_id: confirmedCivil ? civilAuthor.userId : sender.userId,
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
        duplicated += 1;
        await recordSyncEvent(admin, connection, "duplicated", "Message already stored.", rawMessage.id);
        continue;
      }

      if (confirmedCivil) {
        const metadata: Record<string, unknown> = {};
        if (civil.commId) metadata.external_comm_id = civil.commId;
        if (civil.parsed?.category) metadata.category = civil.parsed.category;
        if (civil.parsed?.subcategory) metadata.sub_category = civil.parsed.subcategory;
        if (Object.keys(metadata).length > 0) {
          await admin.from("messages").update(metadata).eq("id", ingested.message_id);
        }
        const record = await admin
          .from("evidence_records")
          .select("id")
          .eq("message_id", ingested.message_id)
          .maybeSingle();
        if (record.data?.id) {
          const incomingReview = {
            case_id: connection.case_id,
            message_id: ingested.message_id,
            conversation_id: conversationId,
            evidence_record_id: record.data.id,
            comm_id: civil.commId,
            status: "unknown",
            notice_kind: "incoming_coparent",
            subject: parsed.subject,
            provider_conversation_id: civil.parsed?.conversationId ?? null,
            author_name: civil.parsed?.authorName ?? null,
            category: civil.parsed?.category ?? null,
            subcategory: civil.parsed?.subcategory ?? null,
            file_referenced: civil.parsed?.fileReferenced ?? null,
            needs_review: civilAuthor.ambiguous,
          };
          const insertedIncoming = await admin.from("civil_communicator_reviews").insert(incomingReview);
          if (insertedIncoming.error) {
            await admin.from("civil_communicator_reviews").insert({
              case_id: connection.case_id,
              message_id: ingested.message_id,
              evidence_record_id: record.data.id,
              comm_id: civil.commId,
              status: "unknown",
              subject: parsed.subject,
            });
          }
        }
      }

      const failedAttachments = await saveIncomingAttachments(admin, {
        caseId: connection.case_id,
        userId: connection.user_id,
        messageId: ingested.message_id,
        subject: parsed.subject,
        attachments: parsed.attachments,
      });
      await announceImportedMessage(admin, {
        caseId: connection.case_id,
        conversationId,
        messageId: ingested.message_id,
        recipientUserId: connection.user_id,
        senderId: confirmedCivil ? civilAuthor.userId : sender.userId,
        failedAttachments,
      });
      imported += 1;
      await recordSyncEvent(admin, connection, "imported", parsed.subject ?? "Imported authorized message.", rawMessage.id);
  }

  const result = { retrieved, authorized, imported, duplicated, unauthorized, failed, error: null };
  await recordSyncEvent(admin, connection, "sync_completed", gmailSyncSummary(result));
  const update: Record<string, unknown> = {
    last_sync_at: new Date().toISOString(),
    last_error: failed > 0 ? "Some authorized messages could not be imported." : null,
    updated_at: new Date().toISOString(),
  };
  if (failed === 0 && nextHistoryId) update.history_id = nextHistoryId;
  await admin.from("gmail_connections").update(update).eq("id", connection.id);

  return result;
}

export async function syncGmailConnectionLocked(
  admin: Admin,
  connection: GmailConnectionRow,
  owner = `sync-${connection.id}-${Date.now()}`
): Promise<GmailSyncResult> {
  const empty = { retrieved: 0, authorized: 0, imported: 0, duplicated: 0, unauthorized: 0, failed: 0 };
  const lock = await acquireGmailSyncLock(admin, connection.id, owner);
  if (!lock.acquired) {
    return { ...empty, error: "Gmail synchronization is already running." };
  }
  try {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        return await syncGmailConnection(admin, connection);
      } catch (error) {
        lastError = error;
        if (!isTransientGmailError(error) || attempt === 3) break;
        await sleep(attempt * 750);
      }
    }
    const message = lastError instanceof Error ? lastError.message : "Gmail sync failed.";
    await admin
      .from("gmail_connections")
      .update({
        last_error: message,
        updated_at: new Date().toISOString(),
      })
      .eq("id", connection.id);
    return { ...empty, error: message };
  } finally {
    await releaseGmailSyncLock(admin, connection.id, owner);
  }
}
