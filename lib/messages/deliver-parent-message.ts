import { ServerClient, Message, Header } from "postmark";
import { sendApprovedGmailMessage } from "@/lib/gmail/send";
import { gmailGet } from "@/lib/gmail/api";
import { accessTokenForConnection, loadGmailConnection } from "@/lib/gmail/connection";
import { loadPreferredOutboundChannel } from "@/lib/communication/preferences";
import { transmissionConfirmed } from "@/lib/messages/outgoing-lifecycle";
import { sageChatEmailLink, sendNeutralMessageNotice } from "@/lib/notifications/neutral-email";
import { ensureEvidenceRecord } from "@/lib/evidence/store";
import type { getServiceRoleClient } from "@/lib/supabase/server";
import { messageAttachmentDecision } from "@/lib/sage/attachment-role";
import { estimateIntensity } from "@/lib/sage/intensity";
import {
  chooseSharedConversation,
  incomingNoticeCopy,
  resolveCaseRecipient,
  unassignedParentRepair,
  type RepairConversation,
} from "@/lib/messages/parent-message-visibility";
import { proposeConversationChildren } from "@/lib/messages/conversation-children";
import { parentDirectory, type ParentDirectory } from "@/lib/messages/case-parents";
import { messageRefPattern, withMessageRef } from "@/lib/messages/incoming-notice";
import { resolveReceivingParent } from "@/lib/messages/receiving-parent";
import { loadConversationSendGuard } from "@/lib/messages/historical-recipient";
import {
  ATTACHMENT_NOT_SHAREABLE_CODE,
  attachmentBlockedMessage,
  attachmentPreflight,
  type AttachmentIntent,
  type AttachmentOutcome,
} from "@/lib/messages/send-safety";
import type { AttachmentNotice } from "@/lib/messages/inbound-attachment";
import { ensureConversationSession, processInboundMessageForSage } from "@/lib/sage/process-inbox-item";
import { ordinarySendBlocked } from "@/lib/communication/send-restrictions";
import { noticeHoldForRecipient } from "@/lib/communication/notification-hold";
import { looksPotentiallyUrgent, urgentNoticeTitle } from "@/lib/communication/urgent";

type Admin = ReturnType<typeof getServiceRoleClient>;

export type SendProposal = {
  executed?: boolean;
  result_message_id?: string | null;
  send_claim_at?: string | null;
  draft?: string | null;
  revised_text?: string | null;
  recipient_name?: string | null;
  recipient_email?: string | null;
  subject?: string | null;
  delivery_status?: string | null;
  delivered_at?: string | null;
};

export function messageSendDecision(
  proposal: SendProposal,
  now = Date.now()
): "send" | "already_sent" | "in_progress" | "reconcile" {
  const delivery = (proposal.delivery_status ?? "").trim().toLowerCase();
  if (delivery === "email_accepted" || (delivery === "delivered" && (proposal.delivered_at ?? "").trim())) {
    return "already_sent";
  }
  if (delivery === "transmission_uncertain") return "reconcile";
  if (delivery === "send_failed") return "send";
  if (proposal.executed === true && (proposal.result_message_id ?? "").trim() && delivery !== "send_failed") {
    return delivery === "sent" || !delivery ? "reconcile" : "already_sent";
  }
  const claim = (proposal.send_claim_at ?? "").trim();
  if (claim) {
    const at = Date.parse(claim);
    if (Number.isFinite(at) && now - at < 60_000) return "in_progress";
  }
  return "send";
}

export function approvedMessageBody(proposal: SendProposal): string {
  const revised = (proposal.revised_text ?? "").trim();
  const draft = (proposal.draft ?? "").trim();
  return revised || draft;
}

/** Fields stored for a parent-to-parent send. Delivery is not marked confirmed here. */
export function parentMessageFields(input: {
  caseId: string;
  senderId: string;
  conversationId: string | null;
  body: string;
  recipientEmail: string;
  proposalId?: string | null;
}): Record<string, unknown> {
  const intensity = estimateIntensity(input.body);
  const proposalId = (input.proposalId ?? "").trim();
  return {
    case_id: input.caseId,
    conversation_id: input.conversationId,
    direction: "outgoing",
    sender_id: input.senderId,
    original_content: input.body,
    ai_rewritten_content: input.body,
    ai_rewritten: false,
    current_status: "pending",
    delivery_status: "pending",
    delivered_at: null,
    recipient_email: input.recipientEmail,
    intensity_score: intensity.score,
    intensity_flag: intensity.flag,
    is_emergency: false,
    ...(proposalId ? { sage_proposal_id: proposalId } : {}),
  };
}

/** Postmark accepted the send. This is not mailbox delivery, so delivered_at stays empty. */
export function acceptedEmailFields(emailMessageId: string): Record<string, unknown> {
  return {
    current_status: "sent",
    delivery_status: "email_accepted",
    delivered_at: null,
    email_message_id: emailMessageId,
  };
}

export function failedTransmissionFields(): Record<string, unknown> {
  return {
    current_status: "pending",
    delivery_status: "send_failed",
    delivered_at: null,
  };
}

export function uncertainTransmissionFields(): Record<string, unknown> {
  return {
    current_status: "pending",
    delivery_status: "transmission_uncertain",
    delivered_at: null,
  };
}

async function sendingPaused(
  admin: Admin,
  userId: string,
  conversationId?: string | null,
  urgent?: boolean
): Promise<string | null> {
  return ordinarySendBlocked(admin, { userId, conversationId, urgent });
}

async function conversationForParents(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    recipientEmail: string;
    subject?: string | null;
    conversationId?: string | null;
    emailThreadId?: string | null;
    message?: string | null;
  }
): Promise<
  { id: string; subject: string; emailThreadId: string | null } | { error: string; status: number }
> {
  const { data } = await admin
    .from("conversations")
    .select("id, subject, coparent_email, email_thread_id, updated_at")
    .eq("case_id", input.caseId)
    .order("updated_at", { ascending: false });
  const rows = (data ?? []) as {
    id?: string;
    subject?: string | null;
    coparent_email?: string | null;
    email_thread_id?: string | null;
  }[];
  const explicitId = (input.conversationId ?? "").trim();
  const existingId = chooseSharedConversation({
    conversations: rows
      .filter((row) => row.id)
      .map((row) => ({
        id: row.id as string,
        emailThreadId: row.email_thread_id ?? null,
      })),
    conversationId: explicitId || null,
    emailThreadId: input.emailThreadId,
  });
  if (explicitId && !existingId) {
    return { error: "That conversation is not on this case.", status: 404 };
  }
  const existing = rows.find((row) => row.id === existingId);
  if (existing?.id) {
    return {
      id: existing.id,
      subject: (existing.subject ?? "").trim(),
      emailThreadId: existing.email_thread_id ?? null,
    };
  }
  const subject = (input.subject ?? "").trim() || "Message";
  const childIds = await proposeConversationChildren(admin, input.caseId, input.message ?? "");
  const created = await admin
    .from("conversations")
    .insert({
      case_id: input.caseId,
      subject,
      topic: "General",
      created_by: input.senderId,
      coparent_email: input.recipientEmail.trim(),
      child_id: childIds[0] ?? null,
    })
    .select("id, subject, email_thread_id")
    .single();
  if (created.error || !created.data) {
    return { error: created.error?.message ?? "The conversation could not be saved.", status: 500 };
  }
  const row = created.data as { id: string; subject?: string | null; email_thread_id?: string | null };
  if (childIds.length > 0) {
    const linked = await admin.from("conversation_children").insert(
      childIds.map((child_id) => ({ conversation_id: row.id, child_id }))
    );
    if (linked.error) {
      console.error("[deliver-parent-message] conversation_children insert failed:", linked.error.message);
    }
  }
  return { id: row.id, subject: (row.subject ?? "").trim(), emailThreadId: row.email_thread_id ?? null };
}

function isProposalIdConflict(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "23505" || /duplicate key/i.test(error.message ?? "");
}

async function savedProposalMessage(
  admin: Admin,
  caseId: string,
  proposalId: string
): Promise<{
  id: string;
  conversationId: string | null;
  deliveryStatus: string;
} | null> {
  const { data, error } = await admin
    .from("messages")
    .select("id, delivery_status, conversation_id")
    .eq("case_id", caseId)
    .eq("sage_proposal_id", proposalId)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) {
    if (/sage_proposal_id/i.test(error.message ?? "")) return null;
    return null;
  }
  const row = ((data ?? []) as { id?: string; delivery_status?: string | null; conversation_id?: string | null }[])[0];
  if (!row?.id) return null;
  return {
    id: row.id,
    conversationId: (row.conversation_id ?? "").trim() || null,
    deliveryStatus: (row.delivery_status ?? "pending").trim() || "pending",
  };
}

/** True when this parent's Sage already has a row for the message. Null when that cannot be told. */
async function sageHeardAboutMessage(admin: Admin, userId: string, messageId: string): Promise<boolean | null> {
  const found = await admin
    .from("sage_journal_messages")
    .select("id")
    .eq("user_id", userId)
    .eq("source_message_id", messageId)
    .limit(1);
  if (found.error) {
    if (!/source_message_id/i.test(found.error.message ?? "")) {
      console.error("[deliver-parent-message] sage lookup:", found.error.message);
    }
    return null;
  }
  return (found.data ?? []).length > 0;
}

/**
 * The receiving parent's Sage session for this conversation gets one plain notice.
 * It is that parent's own session, so the sender's private Sage conversations stay out of reach.
 */
async function noteIncomingInConversationSession(
  admin: Admin,
  input: {
    recipientUserId: string;
    conversationId: string;
    senderName: string;
    messageId: string;
    content?: string;
  }
): Promise<void> {
  const { data: conversation } = await admin
    .from("conversations")
    .select("subject")
    .eq("id", input.conversationId)
    .maybeSingle();
  const subject = ((conversation as { subject?: string | null } | null)?.subject ?? "").trim() || "(no subject)";
  const session = await ensureConversationSession(admin, {
    userId: input.recipientUserId,
    conversationId: input.conversationId,
    title: subject,
  });
  if (!session.id) {
    console.error("[deliver-parent-message] sage session:", session.error ?? "missing session");
    return;
  }
  const content = (input.content ?? "").trim() || incomingNoticeCopy(input.senderName);
  const journal = await admin.from("sage_journal_messages").insert({
    user_id: input.recipientUserId,
    role: "sage",
    session_id: session.id,
    source_message_id: input.messageId,
    content,
  });
  if (journal.error && /source_message_id/i.test(journal.error.message ?? "")) {
    await admin
      .from("sage_journal_messages")
      .insert({ user_id: input.recipientUserId, role: "sage", session_id: session.id, content });
  } else if (journal.error) {
    console.error("[deliver-parent-message] sage journal:", journal.error.message);
    return;
  }
  await admin.from("sage_sessions").update({ updated_at: new Date().toISOString() }).eq("id", session.id);
}

export type AnnounceResult = {
  /** The receiving parent has a notice for this message, whether it was added now or earlier. */
  notified: boolean;
  /** This call added the notice. */
  createdNotice: boolean;
  /** This call started Sage's reading. */
  startedReading: boolean;
};

/**
 * The basic notice, saved before any AI work. It is found by its message reference, so a retry
 * returns the existing notice. One more attempt covers a momentary database error.
 */
async function incomingSageDeepLink(
  admin: Admin,
  recipientUserId: string,
  conversationId: string | null | undefined
): Promise<string> {
  const id = (conversationId ?? "").trim();
  if (!id) return sageChatEmailLink(null);
  const { data: conversation } = await admin
    .from("conversations")
    .select("subject")
    .eq("id", id)
    .maybeSingle();
  const title =
    ((conversation as { subject?: string | null } | null)?.subject ?? "").trim() || "(no subject)";
  const session = await ensureConversationSession(admin, {
    userId: recipientUserId,
    conversationId: id,
    title,
  });
  return sageChatEmailLink(session.id, id);
}

async function ensureIncomingNotice(
  admin: Admin,
  input: {
    caseId: string;
    messageId: string;
    recipientUserId: string;
    senderName: string;
    conversationId?: string | null;
    emailNotice?: boolean;
    reviewNotice?: boolean;
    reviewSummary?: string | null;
    now?: Date;
  }
): Promise<{ notified: boolean; created: boolean }> {
  const pattern = messageRefPattern(input.messageId);
  if (!pattern) return { notified: false, created: false };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await admin
      .from("parent_notifications")
      .select("id")
      .eq("user_id", input.recipientUserId)
      .eq("type", "coparent_message")
      .like("message", pattern)
      .limit(1);
    if (!existing.error && ((existing.data ?? []) as unknown[]).length > 0) {
      return { notified: true, created: false };
    }
    const { data: storedMessage } = await admin
      .from("messages")
      .select("original_content")
      .eq("id", input.messageId)
      .maybeSingle();
    const messageText = ((storedMessage as { original_content?: string | null } | null)?.original_content ?? "").trim();
    const potentiallyUrgent = !input.reviewNotice && looksPotentiallyUrgent(messageText);
    const hold = input.reviewNotice
      ? { deferredUntil: null, holdReason: null }
      : await noticeHoldForRecipient(admin, {
          userId: input.recipientUserId,
          urgent: potentiallyUrgent,
          messageText,
          now: input.now,
        });
    const noticeRow: Record<string, unknown> = {
      case_id: input.caseId,
      user_id: input.recipientUserId,
      type: "coparent_message",
      title: input.reviewNotice
        ? "Civil Communicator review update"
        : potentiallyUrgent
          ? urgentNoticeTitle()
          : "Message from your co-parent",
      message: withMessageRef(
        input.reviewNotice
          ? "A Civil Communicator review notice is ready in Sage."
          : incomingNoticeCopy(input.senderName),
        input.messageId
      ),
      priority: potentiallyUrgent ? "high" : "normal",
      deferred_until: hold.deferredUntil,
      hold_reason: hold.holdReason,
      email_pending: Boolean(hold.deferredUntil) && input.emailNotice !== false,
    };
    let inserted = await admin.from("parent_notifications").insert(noticeRow);
    if (inserted.error && /deferred_until|hold_reason|email_pending/.test(inserted.error.message)) {
      delete noticeRow.deferred_until;
      delete noticeRow.hold_reason;
      delete noticeRow.email_pending;
      inserted = await admin.from("parent_notifications").insert(noticeRow);
    }
    if (!inserted.error) {
      if (input.emailNotice !== false && !hold.deferredUntil) {
        try {
          const { data: recipient } = await admin
            .from("users")
            .select("email")
            .eq("id", input.recipientUserId)
            .maybeSingle();
          const email = ((recipient as { email?: string | null } | null)?.email ?? "").trim();
          if (email) {
            const { incomingEmailNoticeEnabled, loadNotificationPreferences } = await import(
              "@/lib/communication/preferences"
            );
            const prefs = await loadNotificationPreferences(admin, input.recipientUserId, input.caseId);
            const allowed = input.reviewNotice
              ? prefs.preferences.rejectedOrRevision
              : await incomingEmailNoticeEnabled(admin, input.recipientUserId, input.caseId);
            if (allowed) {
              const deepLink = await incomingSageDeepLink(
                admin,
                input.recipientUserId,
                input.conversationId
              );
              await sendNeutralMessageNotice({ to: email, deepLink });
            }
          }
        } catch (noticeError) {
          console.error("[deliver-parent-message] neutral email:", noticeError);
        }
      }
      return { notified: true, created: true };
    }
    console.error(`[deliver-parent-message] notification attempt ${attempt + 1}:`, inserted.error.message);
  }
  console.error(`[deliver-parent-message] notification_failed message_id=${input.messageId}`);
  return { notified: false, created: false };
}

/**
 * One incoming-message announcement for the receiving parent, shared by every send path.
 *  1. The basic notice in the receiving parent's own list. It is saved first and stands on its own.
 *  2. Sage reads the message for that parent through the same inbound pipeline email uses.
 *  3. A plain notice in that parent's conversation session when Sage had nothing to add.
 * Safe to call again for the same message. The notice is never added twice, and a reading that
 * did not finish is attempted again. A failed or interrupted reading never removes the notice.
 */
export async function announceIncomingMessage(
  admin: Admin,
  input: {
    caseId: string;
    conversationId: string | null;
    messageId: string;
    recipientUserId: string;
    senderName: string;
    /** Runs the Sage reading after the response is sent. Omit to wait for it. */
    runInBackground?: (task: Promise<unknown>) => void;
    /** Test seam for the Sage reading. */
    readMessage?: typeof processInboundMessageForSage;
    failedAttachments?: AttachmentNotice[];
    /** Defaults to true. Repair paths can keep the in-app notice without sending email. */
    emailNotice?: boolean;
    /** Civil Communicator rejection or revision notices use the review preference. */
    reviewNotice?: boolean;
    reviewSummary?: string | null;
    now?: Date;
  }
): Promise<AnnounceResult> {
  const notice = await ensureIncomingNotice(admin, input);
  const base = { notified: notice.notified, createdNotice: notice.created };

  const heard = await sageHeardAboutMessage(admin, input.recipientUserId, input.messageId);
  const conversationId = (input.conversationId ?? "").trim();
  if (heard === true || !conversationId) return { ...base, startedReading: false };

  const read = input.readMessage ?? processInboundMessageForSage;
  const task = (async () => {
    try {
      if (input.reviewNotice && (input.reviewSummary ?? "").trim()) {
        await noteIncomingInConversationSession(admin, {
          recipientUserId: input.recipientUserId,
          conversationId,
          senderName: input.senderName,
          messageId: input.messageId,
          content: input.reviewSummary ?? "",
        });
      } else {
        await read(input.messageId, input.failedAttachments ?? [], { recipientUserId: input.recipientUserId });
      }
    } catch (readError) {
      console.error("[deliver-parent-message] sage reading:", readError);
    }
    try {
      const heardNow = await sageHeardAboutMessage(admin, input.recipientUserId, input.messageId);
      if (heardNow === false) {
        await noteIncomingInConversationSession(admin, {
          recipientUserId: input.recipientUserId,
          conversationId,
          senderName: input.senderName,
          messageId: input.messageId,
          content: input.reviewSummary ?? undefined,
        });
      }
    } catch (noteError) {
      // The basic notice is already saved. The session note is an addition.
      console.error("[deliver-parent-message] session note:", noteError);
    }
  })();
  if (input.runInBackground) input.runInBackground(task);
  else await task;
  return { ...base, startedReading: true };
}

/**
 * Announce a message that is already saved. Used when a send is retried, so a message saved by an
 * attempt that stopped before its notice was written still reaches the receiving parent.
 * The receiving parent comes from the case, not from the primary account.
 */
export async function announceSavedMessage(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    messageId: string;
    conversationId: string | null;
    runInBackground?: (task: Promise<unknown>) => void;
    readMessage?: typeof processInboundMessageForSage;
  }
): Promise<AnnounceResult | null> {
  const conversationId = (input.conversationId ?? "").trim();
  const directory = await parentDirectory(admin, input.caseId, input.senderId);
  let conversationEmail: string | null = null;
  if (conversationId) {
    const { data } = await admin
      .from("conversations")
      .select("coparent_email")
      .eq("id", conversationId)
      .eq("case_id", input.caseId)
      .maybeSingle();
    conversationEmail = (data as { coparent_email?: string | null } | null)?.coparent_email ?? null;
  }
  const receiver = resolveReceivingParent({
    senderId: input.senderId,
    recipientEmails: [conversationEmail],
    parents: directory.parents,
  });
  if (!receiver.ok) {
    console.error(`[deliver-parent-message] no receiving parent message_id=${input.messageId}: ${receiver.error}`);
    return null;
  }
  return announceIncomingMessage(admin, {
    caseId: input.caseId,
    conversationId: conversationId || null,
    messageId: input.messageId,
    recipientUserId: receiver.userId,
    senderName: directory.senderName,
    runInBackground: input.runInBackground,
    readMessage: input.readMessage,
  });
}

type UnassignedRow = {
  id?: string;
  sender_id?: string | null;
  recipient_email?: string | null;
  sender_external_email?: string | null;
  email_message_id?: string | null;
};

/** Attach an already-saved parent send only when the shared thread is already unambiguous. */
export async function linkUnassignedParentMessages(admin: Admin, caseId: string): Promise<void> {
  const listed = await admin
    .from("messages")
    .select("id, sender_id, recipient_email, sender_external_email, email_message_id")
    .eq("case_id", caseId)
    .is("conversation_id", null)
    .eq("direction", "outgoing")
    .not("sender_id", "is", null);
  let rows = (listed.data ?? []) as UnassignedRow[];
  if (listed.error) {
    const message = listed.error.message ?? "";
    if (/recipient_email/i.test(message)) return;
    if (!/sender_external_email|email_message_id/i.test(message)) return;
    const slim = await admin
      .from("messages")
      .select("id, sender_id, recipient_email")
      .eq("case_id", caseId)
      .is("conversation_id", null)
      .eq("direction", "outgoing")
      .not("sender_id", "is", null);
    if (slim.error || !slim.data?.length) return;
    rows = slim.data as UnassignedRow[];
  }
  if (!rows.length) return;

  const conversations = await admin
    .from("conversations")
    .select("id, case_id, coparent_email")
    .eq("case_id", caseId);
  if (conversations.error) return;
  const shared: RepairConversation[] = ((conversations.data ?? []) as {
    id?: string;
    case_id?: string | null;
    coparent_email?: string | null;
  }[])
    .filter((row) => (row.id ?? "").trim())
    .map((row) => ({
      id: (row.id ?? "").trim(),
      caseId: (row.case_id ?? caseId).trim(),
      coparentEmail: row.coparent_email ?? null,
    }));

  const emailIds = [
    ...new Set(rows.map((row) => (row.email_message_id ?? "").trim()).filter(Boolean)),
  ];
  const intakeBranch = new Map<string, string>();
  if (emailIds.length > 0) {
    const intake = await admin
      .from("email_intake")
      .select("message_id, branch")
      .eq("case_id", caseId)
      .in("message_id", emailIds);
    if (intake.error) {
      rows = rows.filter((row) => !(row.email_message_id ?? "").trim());
    } else {
      for (const row of (intake.data ?? []) as { message_id?: string | null; branch?: string | null }[]) {
        const id = (row.message_id ?? "").trim();
        if (id) intakeBranch.set(id, (row.branch ?? "").trim());
      }
    }
  }

  const directories = new Map<string, ParentDirectory>();
  for (const raw of rows) {
    const messageId = (raw.id ?? "").trim();
    const senderId = (raw.sender_id ?? "").trim();
    if (!messageId || !senderId) continue;
    let directory = directories.get(senderId);
    if (!directory) {
      directory = await parentDirectory(admin, caseId, senderId);
      directories.set(senderId, directory);
    }
    const emailMessageId = (raw.email_message_id ?? "").trim();
    const repair = unassignedParentRepair({
      message: {
        caseId,
        senderId,
        recipientEmail: raw.recipient_email ?? null,
        direction: "outgoing",
        senderExternalEmail: raw.sender_external_email ?? null,
        intakeBranch: emailMessageId ? intakeBranch.get(emailMessageId) ?? null : null,
      },
      caseId,
      parents: directory.parents,
      conversations: shared,
    });
    if (!repair) continue;
    const linked = await admin
      .from("messages")
      .update({ conversation_id: repair.conversationId })
      .eq("id", messageId)
      .eq("case_id", caseId)
      .is("conversation_id", null)
      .select("id");
    if (linked.error || !(linked.data ?? []).length) continue;
    await announceIncomingMessage(admin, {
      caseId,
      conversationId: repair.conversationId,
      messageId,
      recipientUserId: repair.recipientUserId,
      senderName: directory.senderName,
    });
  }
}

async function transmitSavedMessage(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    messageId: string;
    conversationId: string;
    recipientEmail: string;
    body: string;
    subject: string;
    emailThreadId: string | null;
  }
): Promise<{
  status: "email_accepted" | "send_failed" | "transmission_uncertain";
  emailMessageId?: string | null;
  error?: string | null;
  channel?: string | null;
  address?: string | null;
}> {
  await ensureEvidenceRecord(admin, {
    caseId: input.caseId,
    conversationId: input.conversationId,
    messageId: input.messageId,
    sourceStatus: "stored_text_only",
  });
  const gmailSend = await sendApprovedGmailMessage(admin, {
    userId: input.senderId,
    caseId: input.caseId,
    messageId: input.messageId,
    conversationId: input.conversationId,
    to: input.recipientEmail,
    subject: input.subject,
    body: input.body,
    inReplyTo: input.emailThreadId,
    threadId: null,
  });
  if (gmailSend.sent) {
    return {
      status: "email_accepted",
      emailMessageId: gmailSend.rfcMessageId,
      channel: "Gmail",
      address: gmailSend.fromAddress,
    };
  }
  if (!gmailSend.skipped) {
    return {
      status: gmailSend.uncertain ? "transmission_uncertain" : "send_failed",
      error: gmailSend.error,
      channel: "Gmail",
      address: gmailSend.fromAddress ?? null,
    };
  }
  const { data: caseRow } = await admin.from("cases").select("ingest_email").eq("id", input.caseId).maybeSingle();
  const ingestEmail = ((caseRow as { ingest_email?: string | null } | null)?.ingest_email ?? "").trim();
  const token = process.env.POSTMARK_SERVER_TOKEN;
  if (!token || !ingestEmail) {
    return {
      status: "send_failed",
      error: "No sending channel is available for this message.",
      channel: null,
      address: null,
    };
  }
  const emailMessageId = `<msg-${input.messageId}@myvow.in>`;
  const headers: { Name: string; Value: string }[] = [{ Name: "Message-ID", Value: emailMessageId }];
  if (input.emailThreadId) {
    headers.push({ Name: "In-Reply-To", Value: input.emailThreadId });
    headers.push({ Name: "References", Value: input.emailThreadId });
  }
  try {
    const client = new ServerClient(token);
    const email = new Message(
      ingestEmail,
      input.subject,
      undefined,
      input.body,
      input.recipientEmail,
      undefined,
      undefined,
      ingestEmail,
      undefined,
      undefined,
      undefined,
      headers.map((header) => new Header(header.Name, header.Value)),
      undefined,
      undefined
    );
    await client.sendEmail(email);
    if (!input.emailThreadId) {
      await admin.from("conversations").update({ email_thread_id: emailMessageId }).eq("id", input.conversationId);
    }
    return {
      status: "email_accepted",
      emailMessageId,
      channel: "MyVow email",
      address: ingestEmail,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Email send failed.";
    const uncertain = /timeout|network|fetch failed|ECONNRESET|503|429/i.test(message);
    return {
      status: uncertain ? "transmission_uncertain" : "send_failed",
      error: message,
      channel: "MyVow email",
      address: ingestEmail,
    };
  }
}

export async function reconcileSavedTransmission(
  admin: Admin,
  input: { caseId: string; senderId: string; messageId: string; confirmOnly?: boolean }
): Promise<"sent" | "send_failed" | "transmission_uncertain"> {
  const saved = await admin
    .from("messages")
    .select("id, delivery_status, delivered_at, email_message_id")
    .eq("id", input.messageId)
    .maybeSingle();
  const row = (saved.data ?? null) as {
    delivery_status?: string | null;
    delivered_at?: string | null;
    email_message_id?: string | null;
  } | null;
  if (transmissionConfirmed({ deliveryStatus: row?.delivery_status, deliveredAt: row?.delivered_at })) {
    return "sent";
  }
  const record = await admin.from("evidence_records").select("id").eq("message_id", input.messageId).maybeSingle();
  if (record.data?.id) {
    const captured = await admin
      .from("evidence_sources")
      .select("id, rfc_message_id")
      .eq("evidence_record_id", record.data.id)
      .eq("source_status", "captured_original")
      .limit(1);
    if (((captured.data ?? []) as unknown[]).length > 0) {
      const rfc = ((captured.data ?? [])[0] as { rfc_message_id?: string | null }).rfc_message_id;
      await admin.from("messages").update(acceptedEmailFields(rfc || `<msg-${input.messageId}@myvow.in>`)).eq("id", input.messageId);
      return "sent";
    }
    const events = await admin
      .from("evidence_events")
      .select("event_type")
      .eq("evidence_record_id", record.data.id)
      .in("event_type", ["transmission", "transmission_failed", "transmission_uncertain"]);
    const types = ((events.data ?? []) as { event_type?: string | null }[]).map((event) => event.event_type);
    if (types.includes("transmission")) {
      await admin
        .from("messages")
        .update(acceptedEmailFields((row?.email_message_id ?? "").trim() || `<msg-${input.messageId}@myvow.in>`))
        .eq("id", input.messageId);
      return "sent";
    }
  }
  const preferred = await loadPreferredOutboundChannel(admin, input.senderId, input.caseId);
  const connection = await loadGmailConnection(admin, input.senderId, input.caseId);
  const gmailReady = Boolean(connection && !("missing" in connection) && connection.status === "connected");
  if (preferred === "existing_ingest" || !gmailReady) {
    if ((row?.delivery_status ?? "") === "send_failed") return "send_failed";
    if (!input.confirmOnly && (row?.delivery_status ?? "") === "pending") {
      await admin.from("messages").update(failedTransmissionFields()).eq("id", input.messageId);
      return "send_failed";
    }
    return "transmission_uncertain";
  }
  const token = await accessTokenForConnection(admin, connection as Exclude<typeof connection, null | { missing: true }>);
  if ("expired" in token) return "transmission_uncertain";
  try {
    const rfc = `msg-${input.messageId}@myvow.in`;
    const list = await gmailGet<{ messages?: { id: string }[] }>(
      token.accessToken,
      `messages?${new URLSearchParams({ q: `rfc822msgid:${rfc}`, maxResults: "1" })}`
    );
    if ((list.messages ?? []).length > 0) {
      await admin.from("messages").update(acceptedEmailFields(`<${rfc}>`)).eq("id", input.messageId);
      return "sent";
    }
    if (input.confirmOnly) return "transmission_uncertain";
    await admin.from("messages").update(failedTransmissionFields()).eq("id", input.messageId);
    return "send_failed";
  } catch {
    return "transmission_uncertain";
  }
}

export async function deliverParentMessage(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    body: string;
    recipientEmail: string;
    /** Actual provider destination. Civil Communicator uses its routing address, not the co-parent email. */
    routingEmail?: string | null;
    subject?: string | null;
    /** A reply names the thread. Absent means a new conversation, unless emailThreadId matches. */
    conversationId?: string | null;
    emailThreadId?: string | null;
    proposalId?: string | null;
    /** The file the parent expects to share with this message. */
    attachment?: AttachmentIntent | null;
    /** The parent chose to send without a file that cannot be shared. */
    acknowledgeAttachmentOmission?: boolean;
    runInBackground?: (task: Promise<unknown>) => void;
    /** Test seam for the Sage reading of the new message. */
    readMessage?: typeof processInboundMessageForSage;
    /** Test seam for the provider send. */
    urgent?: boolean;
    transmit?: (input: {
      messageId: string;
      conversationId: string;
      recipientEmail: string;
      body: string;
      subject: string;
    }) => Promise<{
      status: "email_accepted" | "send_failed" | "transmission_uncertain";
      emailMessageId?: string | null;
      error?: string | null;
      channel?: string | null;
      address?: string | null;
    }>;
  }
): Promise<
  | {
      ok: true;
      messageId: string;
      deliveryStatus: string;
      recipientEmail: string;
      recipientUserId: string | null;
      /** False when this call found the message already saved. */
      created: boolean;
      attachment: AttachmentOutcome;
      transmissionStatus: "sent" | "send_failed" | "transmission_uncertain";
      sendError: string | null;
      sendingChannel: string | null;
      sendingAddress: string | null;
      sentAt: string | null;
    }
  | { ok: false; status: number; message: string; code?: string }
> {
  const body = input.body.trim();
  const recipientEmail = input.recipientEmail.trim();
  if (!body) return { ok: false, status: 400, message: "The message is empty." };
  if (!recipientEmail) {
    return { ok: false, status: 400, message: "Add a recipient email before sending." };
  }
  const paused = await sendingPaused(admin, input.senderId, input.conversationId, input.urgent === true);
  if (paused) return { ok: false, status: 403, message: paused };

  const recipientGuard = await loadConversationSendGuard(admin, {
    caseId: input.caseId,
    senderId: input.senderId,
    conversationId: input.conversationId,
    recipientEmail: input.recipientEmail,
  });
  if (recipientGuard.blocked) {
    return { ok: false, status: 403, message: recipientGuard.reason ?? "This recipient cannot receive a message." };
  }

  const proposalId = (input.proposalId ?? "").trim();
  const replaySaved = async (
    existing: NonNullable<Awaited<ReturnType<typeof savedProposalMessage>>>,
    extra?: {
      transmissionStatus?: "sent" | "send_failed" | "transmission_uncertain";
      sendError?: string | null;
      sendingChannel?: string | null;
      sendingAddress?: string | null;
      sentAt?: string | null;
    }
  ) => {
    const confirmed = transmissionConfirmed({ deliveryStatus: existing.deliveryStatus });
    if (confirmed) {
      try {
        await announceSavedMessage(admin, {
          caseId: input.caseId,
          senderId: input.senderId,
          messageId: existing.id,
          conversationId: existing.conversationId,
          runInBackground: input.runInBackground,
          readMessage: input.readMessage,
        });
      } catch (error) {
        console.error("[deliver-parent-message] announce on retry:", error);
      }
    }
    return {
      ok: true as const,
      messageId: existing.id,
      deliveryStatus: existing.deliveryStatus,
      recipientEmail,
      recipientUserId: null as string | null,
      created: false,
      attachment: await savedAttachmentOutcome(admin, existing.id, input.attachment ?? null),
      transmissionStatus:
        extra?.transmissionStatus ??
        (confirmed
          ? ("sent" as const)
          : existing.deliveryStatus === "send_failed"
            ? ("send_failed" as const)
            : ("transmission_uncertain" as const)),
      sendError: extra?.sendError ?? (confirmed ? null : "The earlier send has not been confirmed."),
      sendingChannel: extra?.sendingChannel ?? null,
      sendingAddress: extra?.sendingAddress ?? null,
      sentAt: extra?.sentAt ?? null,
    };
  };
  const finishExisting = async (
    existing: NonNullable<Awaited<ReturnType<typeof savedProposalMessage>>>
  ) => {
    if (transmissionConfirmed({ deliveryStatus: existing.deliveryStatus })) {
      return replaySaved(existing);
    }
    if (
      existing.deliveryStatus === "transmission_uncertain" ||
      existing.deliveryStatus === "pending" ||
      existing.deliveryStatus === "sending" ||
      existing.deliveryStatus === "sent"
    ) {
      const reconciled = await reconcileSavedTransmission(admin, {
        caseId: input.caseId,
        senderId: input.senderId,
        messageId: existing.id,
      });
      if (reconciled === "sent") {
        return replaySaved({ ...existing, deliveryStatus: "email_accepted" });
      }
      if (reconciled === "transmission_uncertain") {
        return replaySaved({ ...existing, deliveryStatus: "transmission_uncertain" });
      }
    }
    const retrySubject = (input.subject ?? "").trim() || "Message";
    await admin.from("messages").update({ delivery_status: "sending", current_status: "pending" }).eq("id", existing.id);
    const retried = input.transmit
      ? await input.transmit({
          messageId: existing.id,
          conversationId: existing.conversationId ?? "",
          recipientEmail,
          body,
          subject: retrySubject,
        })
      : await transmitSavedMessage(admin, {
          caseId: input.caseId,
          senderId: input.senderId,
          messageId: existing.id,
          conversationId: existing.conversationId ?? "",
          recipientEmail,
          body,
          subject: retrySubject,
          emailThreadId: null,
        });
    if (retried.status === "email_accepted" && retried.emailMessageId) {
      await admin.from("messages").update(acceptedEmailFields(retried.emailMessageId)).eq("id", existing.id);
    } else if (retried.status === "transmission_uncertain") {
      await admin.from("messages").update(uncertainTransmissionFields()).eq("id", existing.id);
    } else {
      await admin.from("messages").update(failedTransmissionFields()).eq("id", existing.id);
    }
    return replaySaved(
      {
        ...existing,
        deliveryStatus: retried.status === "email_accepted" ? "email_accepted" : retried.status,
      },
      {
        transmissionStatus: retried.status === "email_accepted" ? "sent" : retried.status,
        sendError: retried.status === "email_accepted" ? null : retried.error ?? "The message was not confirmed as sent.",
        sendingChannel: retried.channel ?? null,
        sendingAddress: retried.address ?? null,
        sentAt: retried.status === "email_accepted" ? new Date().toISOString() : null,
      }
    );
  };
  if (proposalId) {
    const existing = await savedProposalMessage(admin, input.caseId, proposalId);
    if (existing) return finishExisting(existing);
  }

  const directory = await parentDirectory(admin, input.caseId, input.senderId);
  if (!directory.parents.some((parent) => parent.userId === input.senderId)) {
    return { ok: false, status: 403, message: "You are not a parent on this case." };
  }
  const recipient = resolveCaseRecipient({
    senderId: input.senderId,
    recipientEmail,
    parents: directory.parents,
  });
  if ("error" in recipient) return { ok: false, status: 403, message: recipient.error };
  const recipientParent = directory.parents.find((parent) => parent.userId === recipient.userId);
  if (!recipientParent) {
    return { ok: false, status: 403, message: "That address is not a parent on this case." };
  }

  const intent = input.attachment ?? { expected: false, documentId: null, fileName: null };
  const preflight = attachmentPreflight({
    intent,
    eligibility: intent.documentId
      ? await attachmentEligibility(admin, {
          documentId: intent.documentId,
          caseId: input.caseId,
          senderId: input.senderId,
          recipientUserId: recipient.userId,
        })
      : null,
    acknowledgedOmission: input.acknowledgeAttachmentOmission === true,
  });
  if (preflight.action === "block") {
    return {
      ok: false,
      status: 409,
      code: ATTACHMENT_NOT_SHAREABLE_CODE,
      message: attachmentBlockedMessage({ fileName: preflight.fileName, reason: preflight.reason }),
    };
  }

  const conversation = await conversationForParents(admin, {
    caseId: input.caseId,
    senderId: input.senderId,
    recipientEmail,
    subject: input.subject,
    conversationId: input.conversationId,
    emailThreadId: input.emailThreadId,
    message: body,
  });
  if ("error" in conversation) {
    return { ok: false, status: conversation.status, message: conversation.error };
  }
  const fields = parentMessageFields({
    caseId: input.caseId,
    senderId: input.senderId,
    conversationId: conversation.id,
    body,
    recipientEmail,
    proposalId: input.proposalId,
  });

  let inserted = await admin.from("messages").insert(fields).select("id").single();
  if (proposalId && inserted.error && isProposalIdConflict(inserted.error)) {
    const existing = await savedProposalMessage(admin, input.caseId, proposalId);
    if (existing) return finishExisting(existing);
    return { ok: false, status: 409, message: "This message was already sent." };
  }
  for (let attempt = 0; attempt < 2 && inserted.error; attempt += 1) {
    const message = inserted.error.message ?? "";
    if (
      /sage_proposal_id/.test(message) &&
      !isProposalIdConflict(inserted.error) &&
      "sage_proposal_id" in fields
    ) {
      delete fields.sage_proposal_id;
    } else if (/recipient_email/.test(message) && "recipient_email" in fields) {
      delete fields.recipient_email;
    } else {
      break;
    }
    inserted = await admin.from("messages").insert(fields).select("id").single();
  }
  if (inserted.error || !inserted.data) {
    return {
      ok: false,
      status: 500,
      message: inserted.error?.message ?? "The message could not be saved.",
    };
  }
  const messageId = (inserted.data as { id: string }).id;
  let attachment: AttachmentOutcome = { status: "none" };
  if (preflight.action === "send_with_file") {
    const linked = await linkMessageAttachment(admin, {
      messageId,
      documentId: preflight.documentId,
      senderId: input.senderId,
      conversationId: conversation.id,
    });
    attachment = linked.ok
      ? { status: "shared_in_myvow", documentId: preflight.documentId, fileName: preflight.fileName }
      : { status: "share_failed", fileName: preflight.fileName, reason: linked.reason };
  } else if (preflight.action === "send_without_file_acknowledged") {
    attachment = { status: "omitted_acknowledged", fileName: preflight.fileName, reason: preflight.reason };
  }
  const subject =
    (input.subject ?? "").trim() ||
    (conversation.emailThreadId ? `Re: ${conversation.subject}` : conversation.subject) ||
    "Message";
  await admin.from("messages").update({ delivery_status: "sending", current_status: "pending" }).eq("id", messageId);
  const transmitTo = (input.routingEmail ?? "").trim() || recipientEmail;
  const transmitted = input.transmit
    ? await input.transmit({
        messageId,
        conversationId: conversation.id,
        recipientEmail: transmitTo,
        body,
        subject,
      })
    : await transmitSavedMessage(admin, {
        caseId: input.caseId,
        senderId: input.senderId,
        messageId,
        conversationId: conversation.id,
        recipientEmail: transmitTo,
        body,
        subject,
        emailThreadId: input.emailThreadId || conversation.emailThreadId,
      });
  if (transmitted.status === "email_accepted" && transmitted.emailMessageId) {
    await admin.from("messages").update(acceptedEmailFields(transmitted.emailMessageId)).eq("id", messageId);
  } else if (transmitted.status === "transmission_uncertain") {
    await admin.from("messages").update(uncertainTransmissionFields()).eq("id", messageId);
  } else {
    await admin.from("messages").update(failedTransmissionFields()).eq("id", messageId);
  }
  if (transmitted.status === "email_accepted") {
    try {
      await announceIncomingMessage(admin, {
        caseId: input.caseId,
        conversationId: conversation.id,
        messageId,
        recipientUserId: recipient.userId,
        senderName: directory.senderName,
        runInBackground: input.runInBackground,
        readMessage: input.readMessage,
      });
    } catch (error) {
      console.error("[deliver-parent-message] announce:", error);
    }
  }

  return {
    ok: true,
    messageId,
    deliveryStatus: transmitted.status === "email_accepted" ? "email_accepted" : transmitted.status,
    recipientEmail,
    recipientUserId: recipient.userId,
    created: true,
    attachment,
    transmissionStatus: transmitted.status === "email_accepted" ? "sent" : transmitted.status,
    sendError: transmitted.status === "email_accepted" ? null : transmitted.error ?? "The message was not confirmed as sent.",
    sendingChannel: transmitted.channel ?? null,
    sendingAddress: transmitted.address ?? null,
    sentAt: transmitted.status === "email_accepted" ? new Date().toISOString() : null,
  };
}

/**
 * Can this document travel with a message from the sender to the resolved recipient?
 * The recipient is the parent the address resolved to, so any address on file works.
 * Null means the document could not be found.
 */
async function attachmentEligibility(
  admin: Admin,
  input: { documentId: string; caseId: string; senderId: string; recipientUserId: string }
): Promise<{ link: boolean; fileName: string; reason: string | null } | null> {
  const { data: doc } = await admin
    .from("documents")
    .select("id, case_id, uploaded_by, visibility, status, file_name, deleted_at")
    .eq("id", input.documentId)
    .maybeSingle();
  if (!doc) return { link: false, fileName: "", reason: "The file could not be found." };
  const row = doc as {
    case_id?: string | null;
    uploaded_by?: string | null;
    visibility?: string | null;
    status?: string | null;
    file_name?: string | null;
    deleted_at?: string | null;
  };
  if (row.deleted_at) {
    return { link: false, fileName: (row.file_name ?? "").trim(), reason: "That file is no longer available." };
  }
  const { data: member } = await admin
    .from("case_members")
    .select("user_id, role")
    .eq("case_id", input.caseId)
    .eq("user_id", input.recipientUserId)
    .maybeSingle();
  const recipientRole = ((member as { role?: string | null } | null)?.role ?? "").trim() || null;
  return messageAttachmentDecision({
    documentCaseId: row.case_id ?? "",
    messageCaseId: input.caseId,
    uploadedBy: row.uploaded_by ?? "",
    senderId: input.senderId,
    visibility: row.visibility ?? null,
    status: row.status ?? null,
    fileName: row.file_name ?? "",
    recipientUserId: input.recipientUserId,
    recipientRole,
    recipientOnCase: Boolean(member),
  });
}

async function linkMessageAttachment(
  admin: Admin,
  input: { messageId: string; documentId: string; senderId: string; conversationId: string | null }
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { error } = await admin.from("message_documents").insert({
    message_id: input.messageId,
    document_id: input.documentId,
  });
  if (error) {
    console.error("[deliver-parent-message] message_documents", error.message);
    return { ok: false, reason: "The file could not be linked to the message." };
  }
  await admin.from("messages").update({ has_attachments: true }).eq("id", input.messageId);
  if (input.conversationId) {
    await admin.from("conversation_attachments").insert({
      conversation_id: input.conversationId,
      attachment_id: input.documentId,
      attachment_type: "document",
      created_by: input.senderId,
    });
  }
  return { ok: true };
}

/** A message found already saved reports the file it actually carries. */
async function savedAttachmentOutcome(
  admin: Admin,
  messageId: string,
  intent: AttachmentIntent | null
): Promise<AttachmentOutcome> {
  const { data } = await admin.from("message_documents").select("document_id").eq("message_id", messageId).limit(1);
  const documentId = ((data ?? []) as { document_id?: string }[])[0]?.document_id ?? "";
  if (documentId) {
    return { status: "shared_in_myvow", documentId, fileName: intent?.fileName ?? "attachment" };
  }
  return { status: "none" };
}
