import type { getServiceRoleClient } from "@/lib/supabase/server";
import { parentDirectory } from "@/lib/messages/case-parents";
import { receivingAddress, resolveReceivingParent } from "@/lib/messages/receiving-parent";
import { loadPreferredOutboundChannel } from "@/lib/communication/preferences";
import { loadGmailConnection } from "@/lib/gmail/connection";
import { gmailSendDisposition } from "@/lib/gmail/send";
import { outgoingLifecycle } from "@/lib/messages/outgoing-lifecycle";
import { loadCommunicationPlatform } from "@/lib/communication/preferences";
import {
  civilCommunicatorOutboundDecision,
  observedCivilSubcategory,
} from "@/lib/civil-communicator/outbound";
import { CIVIL_COMMUNICATOR_PLATFORM_URL, CIVIL_COMMUNICATOR_REPLY_EMAIL } from "@/lib/civil-communicator/official";
import { CIVIL_COMMUNICATOR_OBSERVED_CATEGORIES } from "@/lib/civil-communicator/parse";
import {
  activeCoparentMember,
  loadCaseParentMembers,
  presentCoparentIdentity,
} from "@/lib/cases/coparent-identity";
import { loadConversationSendGuard } from "@/lib/messages/historical-recipient";
import { currentOrdinaryCoparentEmail } from "@/lib/cases/coparent-email";

type Admin = ReturnType<typeof getServiceRoleClient>;

export const RECIPIENT_CLARIFICATION = "Who should receive this message?";

export type OutgoingProposalFields = {
  type?: string;
  recipient_email?: string | null;
  recipient_name?: string | null;
  recipient_unresolved?: boolean | null;
  recipient_clarification?: string | null;
  sending_channel?: string | null;
  sending_address?: string | null;
  channel_error?: string | null;
  routing_email?: string | null;
  communication_platform?: string | null;
  manual_submission_required?: boolean | null;
  manual_submission_reason?: string | null;
  platform_url?: string | null;
  civil_warning?: string | null;
  civil_reply_message_id?: string | null;
  subject?: string | null;
  draft?: string | null;
  revised_text?: string | null;
  approved?: boolean | null;
  executed?: boolean | null;
  result_message_id?: string | null;
  delivery_status?: string | null;
  delivered_at?: string | null;
  send_claim_at?: string | null;
  send_error?: string | null;
  transmission_status?: string | null;
  attached_document_id?: string | null;
  attached_file_name?: string | null;
  attached_file_url?: string | null;
};

/** The co-parent address a reply card should use when the draft did not store one. */
export async function resolveReplyRecipient(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    conversationId?: string | null;
    proposalEmail?: string | null;
  }
): Promise<{ email: string; name: string } | { error: string }> {
  const guard = await loadConversationSendGuard(admin, {
    caseId: input.caseId,
    senderId: input.senderId,
    conversationId: input.conversationId,
    proposalEmail: input.proposalEmail,
  });
  if (guard.blocked) {
    return { error: guard.reason ?? "This conversation cannot receive a reply." };
  }
  const platform = await loadCommunicationPlatform(admin, input.senderId, input.caseId);
  if (platform.platform === "civil_communicator") {
    const members = await loadCaseParentMembers(admin, input.caseId);
    const coparent = presentCoparentIdentity(activeCoparentMember(members, input.senderId));
    return {
      email: (platform.civilReplyAddress ?? "").trim() || CIVIL_COMMUNICATOR_REPLY_EMAIL,
      name: coparent?.displayName || "Your co-parent",
    };
  }
  const members = await loadCaseParentMembers(admin, input.caseId);
  const coparent = activeCoparentMember(members, input.senderId);
  const ordinaryEmail = coparent?.id
    ? await currentOrdinaryCoparentEmail(admin, input.caseId, coparent.id, coparent.external_email)
    : null;
  const directory = await parentDirectory(admin, input.caseId, input.senderId);
  let conversationEmail = (input.proposalEmail ?? "").trim() || null;
  const conversationId = (input.conversationId ?? "").trim();
  if (!conversationEmail && conversationId) {
    const { data } = await admin
      .from("conversations")
      .select("coparent_email")
      .eq("id", conversationId)
      .eq("case_id", input.caseId)
      .maybeSingle();
    conversationEmail = ((data as { coparent_email?: string | null } | null)?.coparent_email ?? "").trim() || null;
  }
  const receiver = resolveReceivingParent({
    senderId: input.senderId,
    recipientEmails: [conversationEmail, input.proposalEmail],
    parents: directory.parents,
  });
  const conversationNeedle = (conversationEmail ?? "").trim().toLowerCase();
  const currentNeedle = (ordinaryEmail ?? "").trim().toLowerCase();
  if (!receiver.ok) {
    if (receiver.reason !== "no_other_parent") return { error: receiver.error };
    if (conversationNeedle && currentNeedle && conversationNeedle !== currentNeedle) {
      return { error: "This conversation uses a different recipient address." };
    }
    if (!ordinaryEmail) return { error: receiver.error };
    return { email: ordinaryEmail, name: coparent?.display_name || "Your co-parent" };
  }
  const parent = directory.parents.find((row) => row.userId === receiver.userId) ?? null;
  const sender = directory.parents.find((row) => row.userId === input.senderId) ?? null;
  const email = receivingAddress({
    conversationEmail,
    receiver: parent,
    sender,
  });
  if (!email) return { error: "Add a recipient email before sending." };
  return { email, name: parent?.name ?? "Your co-parent" };
}

/** The channel and From address this parent will use if they send now. */
export async function resolveSendingChannel(
  admin: Admin,
  input: { userId: string; caseId: string }
): Promise<{ channel: string; address: string } | { error: string }> {
  const preferred = await loadPreferredOutboundChannel(admin, input.userId, input.caseId);
  const connection = await loadGmailConnection(admin, input.userId, input.caseId);
  const disposition = gmailSendDisposition(connection, preferred);
  if (disposition.action === "block") return { error: disposition.error };
  if (disposition.action === "send_gmail") {
    const address =
      connection && !("missing" in connection) ? (connection.gmail_address ?? "").trim() : "";
    if (!address) {
      return {
        error:
          "Gmail is the selected communication channel and is not available. Reconnect Gmail or change the channel before sending.",
      };
    }
    return { channel: "Gmail", address };
  }
  const { data: caseRow } = await admin.from("cases").select("ingest_email").eq("id", input.caseId).maybeSingle();
  const ingestEmail = ((caseRow as { ingest_email?: string | null } | null)?.ingest_email ?? "").trim();
  if (!ingestEmail) return { error: "No sending channel is available for this message." };
  return { channel: "MyVow email", address: ingestEmail };
}

export function withReplyRecipient<T extends { type?: string; recipient_email?: string | null; recipient_name?: string | null }>(
  proposals: T[],
  recipient: { email: string; name: string }
): T[] {
  return proposals.map((proposal) => {
    if (proposal.type !== "reply_coparent") return proposal;
    if ((proposal.recipient_email ?? "").trim()) return proposal;
    return {
      ...proposal,
      recipient_email: recipient.email,
      recipient_name: (proposal.recipient_name ?? "").trim() || recipient.name,
    };
  });
}

function keepRecordedChannel(proposal: OutgoingProposalFields): boolean {
  const status = outgoingLifecycle(proposal);
  return (
    (status === "sent" || status === "sending" || status === "transmission_uncertain") &&
    Boolean((proposal.sending_channel ?? "").trim() || (proposal.sending_address ?? "").trim())
  );
}

/**
 * Fill recipient and sending channel before a card is shown.
 * This never transmits. Previously approved messages stay unsent until the parent acts.
 */
export async function prepareOutgoingProposals<T extends OutgoingProposalFields>(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    conversationId?: string | null;
    proposals: T[];
  }
): Promise<(T & OutgoingProposalFields)[]> {
  const hasReply = input.proposals.some((proposal) => proposal.type === "reply_coparent");
  if (!hasReply) return input.proposals;

  const historical = await loadConversationSendGuard(admin, {
    caseId: input.caseId,
    senderId: input.senderId,
    conversationId: input.conversationId,
    proposalEmail: input.proposals.find((proposal) => proposal.type === "reply_coparent")?.recipient_email,
    proposalName: input.proposals.find((proposal) => proposal.type === "reply_coparent")?.recipient_name,
  });
  if (historical.blocked) {
    return input.proposals.map((proposal) => {
      if (proposal.type !== "reply_coparent") return proposal;
      return {
        ...proposal,
        recipient_name: historical.recipientName || proposal.recipient_name || "Previous co-parent",
        recipient_email: historical.recipientEmail || proposal.recipient_email || null,
        recipient_unresolved: false,
        recipient_clarification: null,
        routing_email: null,
        communication_platform: proposal.communication_platform ?? null,
        sending_channel: proposal.sending_channel ?? null,
        sending_address: proposal.sending_address ?? null,
        civil_warning: null,
        manual_submission_required: false,
        manual_submission_reason: null,
        channel_error: historical.reason,
      };
    });
  }

  const needsRecipient = input.proposals.some(
    (proposal) => proposal.type === "reply_coparent" && !(proposal.recipient_email ?? "").trim()
  );
  const recipient = needsRecipient
    ? await resolveReplyRecipient(admin, {
        caseId: input.caseId,
        senderId: input.senderId,
        conversationId: input.conversationId,
      })
    : null;
  const channel = await resolveSendingChannel(admin, {
    userId: input.senderId,
    caseId: input.caseId,
  });

  const prepared = input.proposals.map((proposal) => {
    if (proposal.type !== "reply_coparent") return proposal;
    const next = { ...proposal };
    if (!(next.recipient_email ?? "").trim()) {
      if (recipient && !("error" in recipient)) {
        next.recipient_email = recipient.email;
        next.recipient_name = (next.recipient_name ?? "").trim() || recipient.name;
        next.recipient_unresolved = false;
        next.recipient_clarification = null;
      } else {
        next.recipient_unresolved = true;
        next.recipient_clarification =
          recipient && "error" in recipient ? recipient.error : RECIPIENT_CLARIFICATION;
      }
    } else {
      next.recipient_unresolved = false;
      next.recipient_clarification = null;
    }

    if (!keepRecordedChannel(next)) {
      if ("error" in channel) {
        next.channel_error = channel.error;
      } else {
        next.sending_channel = channel.channel;
        next.sending_address = channel.address;
        next.channel_error = null;
      }
    }
    return next as T & OutgoingProposalFields;
  });
  return applyCivilCommunicatorRouting(admin, {
    caseId: input.caseId,
    senderId: input.senderId,
    conversationId: input.conversationId,
    proposals: prepared,
  });
}

async function applyCivilCommunicatorRouting<T extends OutgoingProposalFields>(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    conversationId?: string | null;
    proposals: (T & OutgoingProposalFields)[];
  }
): Promise<(T & OutgoingProposalFields)[]> {
  const platform = await loadCommunicationPlatform(admin, input.senderId, input.caseId);
  if (platform.platform !== "civil_communicator") {
    return input.proposals.map((proposal) => ({
      ...proposal,
      communication_platform: platform.platform,
      manual_submission_required: false,
    }));
  }
  const connection = await loadGmailConnection(admin, input.senderId, input.caseId);
  const gmailAddress =
    connection && !("missing" in connection) ? (connection.gmail_address ?? "").trim() : "";
  const conversationId = (input.conversationId ?? "").trim();
  let capturedReplyMessageId: string | null = null;
  if (conversationId) {
    const latest = await admin
      .from("messages")
      .select("email_message_id, sender_external_email, direction")
      .eq("case_id", input.caseId)
      .eq("conversation_id", conversationId)
      .eq("direction", "incoming")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    capturedReplyMessageId =
      ((latest.data as { email_message_id?: string | null } | null)?.email_message_id ?? "").trim() || null;
  }
  const detailedSubjects = await admin
    .from("civil_communicator_reviews")
    .select("subject, subcategory")
    .eq("case_id", input.caseId)
    .limit(50);
  const subjects = detailedSubjects.error
    ? await admin
        .from("civil_communicator_reviews")
        .select("subject")
        .eq("case_id", input.caseId)
        .limit(50)
    : detailedSubjects;
  const observed = [
    ...CIVIL_COMMUNICATOR_OBSERVED_CATEGORIES.map((item) => item.subcategory),
    ...((subjects.data ?? []) as { subject?: string | null; subcategory?: string | null }[]).flatMap((row) => [
      observedCivilSubcategory(row.subcategory),
      observedCivilSubcategory(row.subject),
    ]),
  ].filter((value): value is string => Boolean(value));

  return input.proposals.map((proposal) => {
    if (proposal.type !== "reply_coparent") return proposal;
    const body = (proposal.revised_text ?? proposal.draft ?? "").trim();
    const decision = civilCommunicatorOutboundDecision({
      platform: "civil_communicator",
      registeredEmail: platform.registeredEmail,
      gmailAddress,
      replyAddress: platform.civilReplyAddress,
      body,
      hasAttachments: Boolean(
        (proposal.attached_document_id ?? "").trim() ||
          (proposal.attached_file_name ?? "").trim() ||
          (proposal.attached_file_url ?? "").trim()
      ),
      isReply: Boolean(conversationId),
      capturedReplyMessageId,
      subject: proposal.subject ?? null,
      observedSubcategories: observed,
    });
    const next = {
      ...proposal,
      communication_platform: "civil_communicator",
      platform_url: CIVIL_COMMUNICATOR_PLATFORM_URL,
    };
    if (decision.action === "send") {
      next.routing_email = decision.routingEmail;
      next.civil_reply_message_id = decision.inReplyTo;
      next.manual_submission_required = false;
      next.manual_submission_reason = null;
      next.civil_warning = decision.warning;
      next.channel_error = null;
      next.sending_channel = "Civil Communicator via Gmail";
      next.sending_address = gmailAddress || next.sending_address;
    } else {
      next.routing_email = null;
      next.manual_submission_required = true;
      next.manual_submission_reason = decision.reason;
      next.civil_warning = null;
      next.channel_error = decision.reason;
    }
    return next;
  });
}

/** Fill a missing reply address on cards already stored for this parent. Display and send both use it. */
export async function fillPlanReplyRecipients<T extends OutgoingProposalFields>(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    conversationId?: string | null;
    proposals: T[];
  }
): Promise<(T & OutgoingProposalFields)[]> {
  return prepareOutgoingProposals(admin, input);
}
