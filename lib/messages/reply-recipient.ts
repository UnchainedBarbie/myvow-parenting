import type { getServiceRoleClient } from "@/lib/supabase/server";
import { parentDirectory } from "@/lib/messages/case-parents";
import { receivingAddress, resolveReceivingParent } from "@/lib/messages/receiving-parent";
import { loadPreferredOutboundChannel } from "@/lib/communication/preferences";
import { loadGmailConnection } from "@/lib/gmail/connection";
import { gmailSendDisposition } from "@/lib/gmail/send";
import { outgoingLifecycle } from "@/lib/messages/outgoing-lifecycle";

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
  draft?: string | null;
  approved?: boolean | null;
  executed?: boolean | null;
  result_message_id?: string | null;
  delivery_status?: string | null;
  delivered_at?: string | null;
  send_claim_at?: string | null;
  send_error?: string | null;
  transmission_status?: string | null;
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
  if (!receiver.ok) return { error: receiver.error };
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

  return input.proposals.map((proposal) => {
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
