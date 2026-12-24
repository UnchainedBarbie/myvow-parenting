import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSendingDelayMinutes, scheduledSendAt } from "@/lib/communication/sending-delay";
import { loadActiveCoolOff, SCHEDULED_SEND_HELD_FOR_BREAK } from "@/lib/communication/cool-off";
import { ordinarySendBlocked } from "@/lib/communication/send-restrictions";
import { deliverParentMessage, reconcileSavedTransmission } from "@/lib/messages/deliver-parent-message";
import { loadConversationSendGuard } from "@/lib/messages/historical-recipient";
import { activeCoparentMember, loadCaseParentMembers } from "@/lib/cases/coparent-identity";
import { currentOrdinaryCoparentEmail } from "@/lib/cases/coparent-email";
import { loadCommunicationPlatform, loadPreferredOutboundChannel } from "@/lib/communication/preferences";
import { loadGmailConnection } from "@/lib/gmail/connection";
import { resolveSendingChannel } from "@/lib/messages/reply-recipient";
import { reviewedDraftHash, verifyReviewReceipt, type ReviewGateStatus } from "@/lib/messages/review-receipt";
import { transmissionConfirmed } from "@/lib/messages/outgoing-lifecycle";

export function normalizeOutboundChannel(
  value: string | null | undefined
): "connected_gmail" | "existing_ingest" | null {
  const channel = (value ?? "").trim().toLowerCase();
  if (!channel) return null;
  if (channel === "connected_gmail" || channel === "gmail") return "connected_gmail";
  if (
    channel === "existing_ingest" ||
    channel === "myvow email" ||
    channel === "myvow" ||
    channel === "postmark"
  ) {
    return "existing_ingest";
  }
  return null;
}

type Admin = Pick<SupabaseClient, "from"> & {
  rpc?: SupabaseClient["rpc"];
};

export type ScheduleSendInput = {
  userId: string;
  caseId: string;
  sageItemId?: string | null;
  proposalIndex?: number | null;
  proposalId?: string | null;
  approvedText: string;
  recipientEmail: string;
  routingEmail?: string | null;
  subject?: string | null;
  conversationId?: string | null;
  emailThreadId?: string | null;
  sendingChannel?: string | null;
  communicationPlatform?: string | null;
  sendAttemptId: string;
  reviewReceipt?: string | null;
  reviewStatus: ReviewGateStatus;
  approvalSource: "sage" | "messages";
  approvedAt?: string | null;
  urgent?: boolean;
  delayMinutes: number;
};

export type ScheduledSendRow = {
  id: string;
  user_id: string;
  case_id: string;
  sage_item_id?: string | null;
  proposal_index?: number | null;
  proposal_id?: string | null;
  approved_text: string;
  approved_text_hash?: string | null;
  recipient_email: string;
  routing_email?: string | null;
  subject?: string | null;
  conversation_id?: string | null;
  email_thread_id?: string | null;
  sending_channel?: string | null;
  communication_platform?: string | null;
  send_attempt_id?: string | null;
  review_receipt?: string | null;
  review_status?: string | null;
  approval_source?: string | null;
  approved_at?: string | null;
  urgent?: boolean | null;
  scheduled_for: string;
  status: string;
  result_message_id?: string | null;
  claimed_at?: string | null;
  claim_token?: string | null;
};

const OPEN_STATUSES = ["scheduled", "held", "sending"];
const STALE_SENDING_MS = 10 * 60 * 1000;
const ALLOWED_REVIEW = new Set([
  "reviewed",
  "review_unavailable",
  "unavailable_acknowledged",
  "edited_unreviewed_acknowledged",
]);

export async function loadSendingDelayMinutes(admin: Admin, userId: string): Promise<number> {
  const { data } = await admin
    .from("user_settings")
    .select("sending_delay_minutes")
    .eq("user_id", userId)
    .maybeSingle();
  return parseSendingDelayMinutes((data as { sending_delay_minutes?: number | null } | null)?.sending_delay_minutes);
}

export async function scheduleApprovedSend(
  admin: Admin,
  input: ScheduleSendInput
): Promise<{ id: string; scheduledFor: string } | { error: string }> {
  const delay = parseSendingDelayMinutes(input.delayMinutes);
  if (delay <= 0 || input.urgent) return { error: "This message is not eligible for a sending delay." };
  const attemptId = (input.sendAttemptId ?? "").trim();
  if (!attemptId) return { error: "This approval is missing its send-attempt identity." };
  if (!ALLOWED_REVIEW.has(input.reviewStatus)) {
    return { error: "This message is not backed by a completed review and approval." };
  }
  const approvedText = input.approvedText.trim();
  if (!approvedText) return { error: "The approved message is empty." };
  const existingAttempt = await findAttempt(admin, input.userId, attemptId);
  if (existingAttempt) {
    if (OPEN_STATUSES.includes(existingAttempt.status)) {
      return { id: existingAttempt.id, scheduledFor: existingAttempt.scheduled_for };
    }
    return { error: "This approval was already used. Review and approve the message again." };
  }
  const existingOpen = await findOpenScheduledSend(admin, input);
  if (existingOpen) return existingOpen;
  const preferred = await loadPreferredOutboundChannel(admin as never, input.userId, input.caseId);
  const platform = input.communicationPlatform
    ?? (await loadCommunicationPlatform(admin as never, input.userId, input.caseId)).platform;
  const approvedAt = input.approvedAt ?? new Date().toISOString();
  const scheduledFor = scheduledSendAt(new Date(), delay).toISOString();
  const { data, error } = await admin
    .from("scheduled_outgoing_sends")
    .insert({
      user_id: input.userId,
      case_id: input.caseId,
      sage_item_id: input.sageItemId ?? null,
      proposal_index: input.proposalIndex ?? null,
      proposal_id: input.proposalId ?? null,
      approved_text: approvedText,
      approved_text_hash: reviewedDraftHash(approvedText),
      recipient_email: input.recipientEmail,
      routing_email: input.routingEmail ?? null,
      subject: input.subject ?? null,
      conversation_id: input.conversationId ?? null,
      email_thread_id: input.emailThreadId ?? null,
      sending_channel: normalizeOutboundChannel(input.sendingChannel) ?? preferred,
      communication_platform: platform,
      send_attempt_id: attemptId,
      review_receipt: input.reviewReceipt ?? null,
      review_status: input.reviewStatus,
      approval_source: input.approvalSource,
      approved_at: approvedAt,
      urgent: false,
      scheduled_for: scheduledFor,
      status: "scheduled",
    })
    .select("id, scheduled_for")
    .single();
  if (error || !data) {
    const raced = await findAttempt(admin, input.userId, attemptId);
    if (raced && OPEN_STATUSES.includes(raced.status)) {
      return { id: raced.id, scheduledFor: raced.scheduled_for };
    }
    if (raced) return { error: "This approval was already used. Review and approve the message again." };
    return { error: error?.message ?? "The send could not be scheduled." };
  }
  return { id: (data as { id: string }).id, scheduledFor: (data as { scheduled_for: string }).scheduled_for };
}

async function findAttempt(
  admin: Admin,
  userId: string,
  sendAttemptId: string
): Promise<{ id: string; scheduled_for: string; status: string } | null> {
  const { data } = await admin
    .from("scheduled_outgoing_sends")
    .select("id, scheduled_for, status")
    .eq("user_id", userId)
    .eq("send_attempt_id", sendAttemptId)
    .maybeSingle();
  const row = data as { id?: string; scheduled_for?: string; status?: string } | null;
  if (row?.id && row.scheduled_for && row.status) {
    return { id: row.id, scheduled_for: row.scheduled_for, status: row.status };
  }
  return null;
}

async function findOpenScheduledSend(
  admin: Admin,
  input: Pick<ScheduleSendInput, "userId" | "sageItemId" | "proposalIndex">
): Promise<{ id: string; scheduledFor: string } | null> {
  if (input.sageItemId && typeof input.proposalIndex === "number") {
    const { data } = await admin
      .from("scheduled_outgoing_sends")
      .select("id, scheduled_for")
      .eq("user_id", input.userId)
      .eq("sage_item_id", input.sageItemId)
      .eq("proposal_index", input.proposalIndex)
      .in("status", OPEN_STATUSES)
      .maybeSingle();
    const row = data as { id?: string; scheduled_for?: string } | null;
    if (row?.id && row.scheduled_for) return { id: row.id, scheduledFor: row.scheduled_for };
  }
  return null;
}

export async function cancelScheduledSend(
  admin: Admin,
  input: { userId: string; sageItemId?: string | null; proposalIndex?: number | null; id?: string | null }
): Promise<boolean> {
  const now = new Date().toISOString();
  if (input.id && typeof admin.rpc === "function") {
    const claimed = await admin.rpc("cancel_scheduled_outgoing_send", {
      p_id: input.id,
      p_user_id: input.userId,
      p_now: now,
    });
    if (!claimed.error) return ((claimed.data ?? []) as unknown[]).length > 0;
  }
  let query = admin
    .from("scheduled_outgoing_sends")
    .update({ status: "cancelled", updated_at: now })
    .eq("user_id", input.userId)
    .in("status", ["scheduled", "held"]);
  if (input.id) query = query.eq("id", input.id);
  if (input.sageItemId) query = query.eq("sage_item_id", input.sageItemId);
  if (typeof input.proposalIndex === "number") query = query.eq("proposal_index", input.proposalIndex);
  const { data } = await query.select("id");
  return ((data ?? []) as unknown[]).length > 0;
}

export async function supersedeScheduledSend(
  admin: Admin,
  input: { userId: string; sageItemId?: string | null; proposalIndex?: number | null; id?: string | null }
): Promise<boolean> {
  let query = admin
    .from("scheduled_outgoing_sends")
    .update({ status: "superseded", updated_at: new Date().toISOString() })
    .eq("user_id", input.userId)
    .in("status", ["scheduled", "held"]);
  if (input.id) query = query.eq("id", input.id);
  if (input.sageItemId) query = query.eq("sage_item_id", input.sageItemId);
  if (typeof input.proposalIndex === "number") query = query.eq("proposal_index", input.proposalIndex);
  const { data } = await query.select("id");
  return ((data ?? []) as unknown[]).length > 0;
}

export async function holdScheduledSendsForBreak(admin: Admin, userId: string): Promise<number> {
  const { data } = await admin
    .from("scheduled_outgoing_sends")
    .update({
      status: "held",
      hold_reason: "cool_off",
      last_error: SCHEDULED_SEND_HELD_FOR_BREAK,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("status", "scheduled")
    .select("id");
  return ((data ?? []) as unknown[]).length;
}

export const SCHEDULED_SEND_HELD_FOR_RECIPIENT =
  "The outgoing recipient address changed. Review and approve this message again before it can send.";

export async function holdScheduledSendsForRecipientChange(
  admin: Admin,
  input: { userId: string; caseId: string; previousEmail: string | null; nextEmail: string | null }
): Promise<number> {
  const { data } = await admin
    .from("scheduled_outgoing_sends")
    .select("id, recipient_email, communication_platform, status")
    .eq("user_id", input.userId)
    .eq("case_id", input.caseId)
    .in("status", ["scheduled", "held"]);
  const previous = (input.previousEmail ?? "").trim().toLowerCase();
  const next = (input.nextEmail ?? "").trim().toLowerCase();
  const affected = ((data ?? []) as {
    id?: string;
    recipient_email?: string | null;
    communication_platform?: string | null;
  }[])
    .filter((row) => {
      const recipient = (row.recipient_email ?? "").trim().toLowerCase();
      const platform = (row.communication_platform ?? "").trim();
      if (previous && recipient === previous) return true;
      return platform !== "civil_communicator" && recipient !== next;
    })
    .map((row) => (row.id ?? "").trim())
    .filter(Boolean);
  if (affected.length === 0) return 0;
  const updated = await admin
    .from("scheduled_outgoing_sends")
    .update({
      status: "held",
      hold_reason: "recipient_changed",
      last_error: SCHEDULED_SEND_HELD_FOR_RECIPIENT,
      updated_at: new Date().toISOString(),
    })
    .in("id", affected)
    .in("status", ["scheduled", "held"])
    .select("id");
  return ((updated.data ?? []) as unknown[]).length;
}

export async function confirmHeldScheduledSends(admin: Admin, userId: string): Promise<number> {
  const coolOff = await loadActiveCoolOff(admin, userId);
  if (coolOff) return 0;
  const { data } = await admin
    .from("scheduled_outgoing_sends")
    .update({
      status: "scheduled",
      hold_reason: null,
      last_error: null,
      scheduled_for: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("status", "held")
    .not("hold_reason", "eq", "recipient_changed")
    .select("id");
  return ((data ?? []) as unknown[]).length;
}

async function activeParentMembership(admin: Admin, userId: string, caseId: string): Promise<boolean> {
  const { data } = await admin
    .from("case_members")
    .select("id, membership_status, role")
    .eq("case_id", caseId)
    .eq("user_id", userId)
    .eq("role", "parent")
    .limit(1);
  const row = ((data ?? []) as { membership_status?: string | null }[])[0];
  if (!row) return false;
  return (row.membership_status ?? "active") === "active";
}

export async function verifyScheduledApproval(admin: Admin, row: ScheduledSendRow): Promise<string | null> {
  const text = (row.approved_text ?? "").trim();
  if (!text) return "The approved message is missing.";
  if ((row.approved_text_hash ?? "").trim() && row.approved_text_hash !== reviewedDraftHash(text)) {
    return "The approved message snapshot no longer matches its recorded hash.";
  }
  if (!(row.send_attempt_id ?? "").trim()) return "This scheduled send is missing its approval identity.";
  const reviewStatus = (row.review_status ?? "").trim();
  if (!ALLOWED_REVIEW.has(reviewStatus)) {
    return "This scheduled send is not backed by a completed review and approval.";
  }
  const approvedAt = Date.parse(row.approved_at ?? "");
  if (reviewStatus === "reviewed" || reviewStatus === "review_unavailable") {
    const checked = verifyReviewReceipt({
      receipt: row.review_receipt,
      userId: row.user_id,
      text,
      now: Number.isFinite(approvedAt) ? approvedAt : Date.now(),
    });
    if (!checked.ok) return "This scheduled send is not backed by a valid review receipt.";
  }
  if (row.sage_item_id) {
    const { data } = await admin
      .from("sage_items")
      .select("id, visible_to, plan")
      .eq("id", row.sage_item_id)
      .eq("visible_to", row.user_id)
      .maybeSingle();
    const item = data as { plan?: { proposals?: Array<Record<string, unknown>> } } | null;
    const proposal = item?.plan?.proposals?.[row.proposal_index ?? -1];
    if (!proposal || proposal.approved !== true) {
      return "This scheduled send is no longer backed by an approved Sage message.";
    }
    const currentText = String(proposal.revised_text ?? proposal.draft ?? proposal.text ?? "").trim();
    if (currentText && currentText !== text) {
      return "The approved Sage message changed after it was scheduled. Review and approve it again.";
    }
  }
  return null;
}

export async function revalidateScheduledSend(
  admin: Admin,
  row: {
    user_id: string;
    case_id: string;
    conversation_id?: string | null;
    recipient_email: string;
    sending_channel?: string | null;
    communication_platform?: string | null;
    urgent?: boolean | null;
  }
): Promise<string | null> {
  if (!(await activeParentMembership(admin, row.user_id, row.case_id))) {
    return "You are no longer an active parent on this family case.";
  }
  const blocked = await ordinarySendBlocked(admin, {
    userId: row.user_id,
    conversationId: row.conversation_id,
    urgent: row.urgent === true,
  });
  if (blocked) return blocked;
  const guard = await loadConversationSendGuard(admin as never, {
    caseId: row.case_id,
    senderId: row.user_id,
    conversationId: row.conversation_id,
    recipientEmail: row.recipient_email,
  });
  if (guard.blocked) return guard.reason ?? "This recipient cannot receive a message.";
  const preferred = await loadPreferredOutboundChannel(admin as never, row.user_id, row.case_id);
  const originalChannel = normalizeOutboundChannel(row.sending_channel);
  if (originalChannel && preferred && originalChannel !== preferred) {
    return "The sending platform changed after approval. Review and approve the message again.";
  }
  const platform = await loadCommunicationPlatform(admin as never, row.user_id, row.case_id);
  if (
    row.communication_platform &&
    platform.platform &&
    row.communication_platform !== platform.platform
  ) {
    return "The communication platform changed after approval. Review and approve the message again.";
  }
  if (platform.platform !== "civil_communicator") {
    const members = await loadCaseParentMembers(admin as never, row.case_id);
    const coparent = activeCoparentMember(members, row.user_id);
    const current = coparent?.id
      ? await currentOrdinaryCoparentEmail(admin as never, row.case_id, coparent.id, coparent.external_email)
      : null;
    const recipient = (row.recipient_email ?? "").trim().toLowerCase();
    if (!current || recipient !== current) return SCHEDULED_SEND_HELD_FOR_RECIPIENT;
  }
  const channel = await resolveSendingChannel(admin as never, { userId: row.user_id, caseId: row.case_id });
  if ("error" in channel) {
    if (originalChannel === "connected_gmail" || preferred === "connected_gmail") {
      return "Gmail authorization is no longer available. MyVow will not send through a different provider.";
    }
    return channel.error;
  }
  const currentChannel = preferred ?? normalizeOutboundChannel(channel.channel);
  if (originalChannel === "connected_gmail" || currentChannel === "connected_gmail") {
    const connection = await loadGmailConnection(admin as never, row.user_id, row.case_id);
    if (!connection || "missing" in connection || connection.status !== "connected") {
      return "Gmail authorization is no longer available. MyVow will not send through a different provider.";
    }
  }
  return null;
}

async function claimScheduledSend(admin: Admin, id: string, now: Date): Promise<ScheduledSendRow | null> {
  const token = `${id}:${now.toISOString()}:${Math.random().toString(36).slice(2)}`;
  if (typeof admin.rpc === "function") {
    const claimed = await admin.rpc("claim_scheduled_outgoing_send", {
      p_id: id,
      p_claim_token: token,
      p_now: now.toISOString(),
    });
    if (!claimed.error) {
      const row = (Array.isArray(claimed.data) ? claimed.data[0] : claimed.data) as ScheduledSendRow | null;
      return row?.id ? row : null;
    }
  }
  const claimed = await admin
    .from("scheduled_outgoing_sends")
    .update({
      status: "sending",
      claimed_at: now.toISOString(),
      claim_token: token,
      updated_at: now.toISOString(),
    })
    .eq("id", id)
    .eq("status", "scheduled")
    .lte("scheduled_for", now.toISOString())
    .select("*");
  const row = ((claimed.data ?? []) as ScheduledSendRow[])[0];
  return row?.id ? row : null;
}

async function findSavedTransmission(
  admin: Admin,
  row: ScheduledSendRow
): Promise<{ id: string; delivery_status?: string | null; delivered_at?: string | null } | null> {
  if (row.result_message_id) {
    const { data } = await admin
      .from("messages")
      .select("id, delivery_status, delivered_at")
      .eq("id", row.result_message_id)
      .maybeSingle();
    if (data) return data as { id: string; delivery_status?: string | null; delivered_at?: string | null };
  }
  if (row.proposal_id) {
    const { data } = await admin
      .from("messages")
      .select("id, delivery_status, delivered_at")
      .eq("proposal_id", row.proposal_id)
      .eq("sender_id", row.user_id)
      .maybeSingle();
    if (data) return data as { id: string; delivery_status?: string | null; delivered_at?: string | null };
  }
  const { data } = await admin
    .from("messages")
    .select("id, delivery_status, delivered_at, original_content, ai_rewritten_content, created_at")
    .eq("sender_id", row.user_id)
    .eq("case_id", row.case_id);
  const match = ((data ?? []) as Array<{
    id: string;
    delivery_status?: string | null;
    delivered_at?: string | null;
    original_content?: string | null;
    ai_rewritten_content?: string | null;
    created_at?: string | null;
  }>).find((message) => {
    const body = (message.ai_rewritten_content ?? message.original_content ?? "").trim();
    if (body !== row.approved_text.trim()) return false;
    if (row.claimed_at && message.created_at && message.created_at < row.claimed_at) return false;
    return true;
  });
  return match ?? null;
}

async function settleClaimedSend(
  admin: Admin,
  row: ScheduledSendRow,
  patch: Record<string, unknown>
): Promise<boolean> {
  const token = (row.claim_token ?? "").trim();
  if (!token) return false;
  const { data } = await admin
    .from("scheduled_outgoing_sends")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .eq("status", "sending")
    .eq("claim_token", token)
    .select("id");
  return ((data ?? []) as unknown[]).length > 0;
}

export async function recoverInterruptedScheduledSends(admin: Admin, now = new Date()): Promise<number> {
  const staleBefore = new Date(now.getTime() - STALE_SENDING_MS).toISOString();
  const { data } = await admin
    .from("scheduled_outgoing_sends")
    .select("*")
    .eq("status", "sending")
    .lte("claimed_at", staleBefore);
  let recovered = 0;
  for (const raw of (data ?? []) as ScheduledSendRow[]) {
    const saved = await findSavedTransmission(admin, raw);
    if (saved && transmissionConfirmed({ deliveryStatus: saved.delivery_status, deliveredAt: saved.delivered_at })) {
      if (
        await settleClaimedSend(admin, raw, {
          status: "sent",
          result_message_id: saved.id,
          last_error: null,
        })
      ) {
        recovered += 1;
      }
      continue;
    }
    if (saved && (saved.delivery_status ?? "") === "send_failed") {
      if (
        await settleClaimedSend(admin, raw, {
          status: "failed",
          result_message_id: saved.id,
          last_error: "The earlier send failed. Review and approve the message again before another attempt.",
        })
      ) {
        recovered += 1;
      }
      continue;
    }
    if (
      await settleClaimedSend(admin, raw, {
        status: "uncertain",
        result_message_id: saved?.id ?? raw.result_message_id ?? null,
        last_error:
          "Transmission may have reached the provider, but confirmation was interrupted. MyVow will not send this message again until verified provider evidence is reconciled.",
      })
    ) {
      recovered += 1;
    }
  }
  return recovered;
}

export async function reconcileUncertainScheduledSends(admin: Admin): Promise<number> {
  const { data } = await admin.from("scheduled_outgoing_sends").select("*").eq("status", "uncertain");
  let reconciled = 0;
  for (const raw of (data ?? []) as ScheduledSendRow[]) {
    const saved = await findSavedTransmission(admin, raw);
    if (!saved) continue;
    const evidence = await reconcileSavedTransmission(admin as never, {
      caseId: raw.case_id,
      senderId: raw.user_id,
      messageId: saved.id,
      confirmOnly: true,
    });
    if (evidence !== "sent") continue;
    const { data: updated } = await admin
      .from("scheduled_outgoing_sends")
      .update({
        status: "sent",
        result_message_id: saved.id,
        last_error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", raw.id)
      .eq("status", "uncertain")
      .select("id");
    if (((updated ?? []) as unknown[]).length > 0) reconciled += 1;
  }
  return reconciled;
}

export async function transmitDueScheduledSends(
  admin: Admin,
  now = new Date(),
  deps?: {
    deliver?: typeof deliverParentMessage;
  }
): Promise<{ sent: number; held: number; failed: number; uncertain: number; recovered: number }> {
  const recovered = await recoverInterruptedScheduledSends(admin, now);
  await reconcileUncertainScheduledSends(admin);
  const { data, error } = await admin
    .from("scheduled_outgoing_sends")
    .select("*")
    .eq("status", "scheduled")
    .lte("scheduled_for", now.toISOString());
  if (error || !data) return { sent: 0, held: 0, failed: 0, uncertain: 0, recovered };
  let sent = 0;
  let held = 0;
  let failed = 0;
  let uncertain = 0;
  const deliver = deps?.deliver ?? deliverParentMessage;
  for (const raw of data as ScheduledSendRow[]) {
    const coolOff = await loadActiveCoolOff(admin, raw.user_id, now);
    if (coolOff && raw.urgent !== true) {
      await admin
        .from("scheduled_outgoing_sends")
        .update({
          status: "held",
          hold_reason: "cool_off",
          last_error: SCHEDULED_SEND_HELD_FOR_BREAK,
          updated_at: now.toISOString(),
        })
        .eq("id", raw.id)
        .eq("status", "scheduled");
      held += 1;
      continue;
    }
    const claimed = await claimScheduledSend(admin, raw.id, now);
    if (!claimed) continue;
    const approvalProblem = await verifyScheduledApproval(admin, claimed);
    if (approvalProblem) {
      if (
        await settleClaimedSend(admin, claimed, { status: "failed", last_error: approvalProblem })
      ) {
        failed += 1;
      }
      continue;
    }
    const problem = await revalidateScheduledSend(admin, claimed);
    if (problem) {
      if (await settleClaimedSend(admin, claimed, { status: "failed", last_error: problem })) {
        failed += 1;
      }
      continue;
    }
    const result = await deliver(admin as never, {
      caseId: claimed.case_id,
      senderId: claimed.user_id,
      body: claimed.approved_text,
      recipientEmail: claimed.recipient_email,
      routingEmail: claimed.routing_email ?? null,
      subject: claimed.subject ?? null,
      conversationId: claimed.conversation_id ?? null,
      emailThreadId: claimed.email_thread_id ?? null,
      proposalId: claimed.proposal_id ?? null,
      urgent: claimed.urgent === true,
    });
    if (!result.ok) {
      if (await settleClaimedSend(admin, claimed, { status: "failed", last_error: result.message })) {
        failed += 1;
      }
      continue;
    }
    if (result.transmissionStatus === "transmission_uncertain") {
      if (
        await settleClaimedSend(admin, claimed, {
          status: "uncertain",
          result_message_id: result.messageId,
          last_error:
            "Transmission may have succeeded, but confirmation was interrupted. MyVow will not send this message again until verified provider evidence is reconciled.",
        })
      ) {
        uncertain += 1;
      }
      continue;
    }
    if (result.transmissionStatus === "send_failed") {
      if (
        await settleClaimedSend(admin, claimed, {
          status: "failed",
          result_message_id: result.messageId,
          last_error: result.sendError ?? "The message was not confirmed as sent.",
        })
      ) {
        failed += 1;
      }
      continue;
    }
    if (
      await settleClaimedSend(admin, claimed, {
        status: "sent",
        result_message_id: result.messageId,
        last_error: null,
      })
    ) {
      sent += 1;
    }
  }
  return { sent, held, failed, uncertain, recovered };
}
