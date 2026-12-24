import type { getServiceRoleClient } from "@/lib/supabase/server";
import {
  activeCoparentMember,
  authorNamesForMember,
  isReservedCommunicationAddress,
  isReplacedMembership,
  loadCaseParentMembers,
  presentCoparentIdentity,
  type MemberIdentityRow,
} from "@/lib/cases/coparent-identity";

type Admin = ReturnType<typeof getServiceRoleClient>;

export const HISTORICAL_SEND_BLOCK =
  "This conversation is with a previous co-parent. MyVow will not send a reply from this thread, and it will not redirect the draft to the current co-parent.";

export const REPLACED_RECIPIENT_BLOCK =
  "This recipient is no longer the active co-parent. MyVow will not send to a replaced or inactive co-parent identity.";

export type ConversationIdentitySignal = {
  senderId?: string | null;
  senderEmail?: string | null;
  authorName?: string | null;
};

export type HistoricalRecipientDecision = {
  historical: boolean;
  blocked: boolean;
  reason: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
};

function clean(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function lower(value: string | null | undefined): string {
  return clean(value).toLowerCase();
}

function memberEmails(member: MemberIdentityRow, registered: string[]): string[] {
  return [
    member.external_email,
    member.invited_email,
    ...registered,
  ]
    .map((value) => lower(value))
    .filter(Boolean);
}

function memberMatchesEmail(member: MemberIdentityRow, email: string, registered: string[]): boolean {
  const wanted = lower(email);
  if (!wanted || isReservedCommunicationAddress(wanted)) return false;
  return memberEmails(member, registered).includes(wanted);
}

function memberMatchesAuthor(member: MemberIdentityRow, authorName: string): boolean {
  const wanted = lower(authorName);
  if (!wanted) return false;
  return authorNamesForMember(member).includes(wanted);
}

function memberMatchesSenderId(member: MemberIdentityRow, senderId: string): boolean {
  const wanted = clean(senderId);
  if (!wanted) return false;
  return clean(member.user_id) === wanted || clean(member.historical_user_id) === wanted;
}

export function matchConversationMember(
  members: MemberIdentityRow[],
  registeredByMember: Map<string, string[]>,
  signal: ConversationIdentitySignal
): MemberIdentityRow | null {
  const senderId = clean(signal.senderId);
  const senderEmail = clean(signal.senderEmail);
  const authorName = clean(signal.authorName);
  const matches = members.filter((member) => {
    const registered = registeredByMember.get(clean(member.id)) ?? [];
    return (
      memberMatchesSenderId(member, senderId) ||
      memberMatchesEmail(member, senderEmail, registered) ||
      memberMatchesAuthor(member, authorName)
    );
  });
  return matches.find((member) => isReplacedMembership(member)) ?? matches[0] ?? null;
}

export function decideHistoricalRecipient(input: {
  senderId: string;
  members: MemberIdentityRow[];
  registeredByMember?: Map<string, string[]>;
  conversationEmail?: string | null;
  incoming?: ConversationIdentitySignal[];
  proposalEmail?: string | null;
  proposalName?: string | null;
}): HistoricalRecipientDecision {
  const registeredByMember = input.registeredByMember ?? new Map<string, string[]>();
  const active = activeCoparentMember(input.members, input.senderId);
  const signals: ConversationIdentitySignal[] = [
    ...(input.incoming ?? []),
    { senderEmail: input.conversationEmail },
    { senderEmail: input.proposalEmail, authorName: input.proposalName },
  ];

  let historicalMember: MemberIdentityRow | null = null;
  for (const signal of signals) {
    const matched = matchConversationMember(input.members, registeredByMember, signal);
    if (matched && isReplacedMembership(matched)) {
      historicalMember = matched;
      break;
    }
  }

  if (!historicalMember && active) {
    const activeIdentity = presentCoparentIdentity(active);
    const activeNames = new Set(authorNamesForMember(active));
    const activeEmails = new Set(memberEmails(active, registeredByMember.get(clean(active.id)) ?? []));
    for (const signal of input.incoming ?? []) {
      const email = lower(signal.senderEmail);
      const author = lower(signal.authorName);
      const senderId = clean(signal.senderId);
      if (senderId && senderId === input.senderId) continue;
      if (email && isReservedCommunicationAddress(email)) {
        if (author && !activeNames.has(author)) {
          historicalMember =
            input.members.find((member) => isReplacedMembership(member) && memberMatchesAuthor(member, author)) ??
            null;
          if (historicalMember) break;
        }
        continue;
      }
      if (senderId && clean(active.user_id) !== senderId && clean(active.historical_user_id) !== senderId) {
        const other = input.members.find((member) => memberMatchesSenderId(member, senderId));
        if (other && clean(other.user_id) !== input.senderId) {
          historicalMember = other;
          break;
        }
      }
      if (email && !activeEmails.has(email) && email !== lower(activeIdentity?.externalEmail)) {
        const other = input.members.find((member) =>
          memberMatchesEmail(member, email, registeredByMember.get(clean(member.id)) ?? [])
        );
        if (other && other.id !== active.id) {
          historicalMember = other;
          break;
        }
      }
    }
  }

  if (!historicalMember) {
    const proposalEmail = clean(input.proposalEmail);
    if (proposalEmail) {
      const matched = matchConversationMember(input.members, registeredByMember, { senderEmail: proposalEmail });
      if (matched && isReplacedMembership(matched)) historicalMember = matched;
    }
  }

  if (!historicalMember) {
    const foreignSender = (input.incoming ?? []).find((signal) => {
      const senderId = clean(signal.senderId);
      if (!senderId || senderId === input.senderId) return false;
      return (
        senderId !== clean(active?.user_id) && senderId !== clean(active?.historical_user_id)
      );
    });
    if (foreignSender) {
      return {
        historical: true,
        blocked: true,
        reason: HISTORICAL_SEND_BLOCK,
        recipientName: clean(input.proposalName) || "Previous co-parent",
        recipientEmail: clean(foreignSender.senderEmail) || clean(input.conversationEmail) || null,
      };
    }
    return {
      historical: false,
      blocked: false,
      reason: null,
      recipientName: null,
      recipientEmail: null,
    };
  }

  const identity = presentCoparentIdentity(historicalMember);
  const registered = registeredByMember.get(clean(historicalMember.id)) ?? [];
  const originalEmail =
    [input.conversationEmail, input.proposalEmail, ...(input.incoming ?? []).map((row) => row.senderEmail)]
      .map((value) => clean(value))
      .find((email) => email && memberMatchesEmail(historicalMember!, email, registered)) ||
    identity?.externalEmail ||
    registered[0] ||
    null;

  return {
    historical: true,
    blocked: true,
    reason: HISTORICAL_SEND_BLOCK,
    recipientName: identity?.displayName || clean(input.proposalName) || "Previous co-parent",
    recipientEmail: originalEmail,
  };
}

export async function loadConversationSendGuard(
  admin: Admin,
  input: {
    caseId: string;
    senderId: string;
    conversationId?: string | null;
    proposalEmail?: string | null;
    proposalName?: string | null;
    recipientEmail?: string | null;
  }
): Promise<HistoricalRecipientDecision> {
  const members = await loadCaseParentMembers(admin, input.caseId);
  const memberIds = members.map((row) => clean(row.id)).filter(Boolean);
  const registeredByMember = new Map<string, string[]>();
  if (memberIds.length > 0) {
    const { data } = await admin
      .from("case_member_emails")
      .select("case_member_id, email")
      .eq("case_id", input.caseId)
      .in("case_member_id", memberIds);
    for (const row of (data ?? []) as { case_member_id?: string | null; email?: string | null }[]) {
      const memberId = clean(row.case_member_id);
      const email = clean(row.email);
      if (!memberId || !email) continue;
      const list = registeredByMember.get(memberId) ?? [];
      list.push(email);
      registeredByMember.set(memberId, list);
    }
  }

  const conversationId = clean(input.conversationId);
  let conversationEmail: string | null = null;
  const incoming: ConversationIdentitySignal[] = [];
  if (conversationId) {
    const { data: conversation } = await admin
      .from("conversations")
      .select("coparent_email")
      .eq("id", conversationId)
      .eq("case_id", input.caseId)
      .maybeSingle();
    conversationEmail = clean((conversation as { coparent_email?: string | null } | null)?.coparent_email) || null;

    const { data: messages } = await admin
      .from("messages")
      .select("id, sender_id, sender_external_email, direction")
      .eq("case_id", input.caseId)
      .eq("conversation_id", conversationId)
      .eq("direction", "incoming");
    const messageRows = (messages ?? []) as {
      id?: string | null;
      sender_id?: string | null;
      sender_external_email?: string | null;
    }[];
    const messageIds = messageRows.map((row) => clean(row.id)).filter(Boolean);
    const authorByMessage = new Map<string, string>();
    if (messageIds.length > 0) {
      const reviews = await admin
        .from("civil_communicator_reviews")
        .select("message_id, author_name")
        .eq("case_id", input.caseId)
        .in("message_id", messageIds);
      if (!reviews.error) {
        for (const row of (reviews.data ?? []) as { message_id?: string | null; author_name?: string | null }[]) {
          const messageId = clean(row.message_id);
          const author = clean(row.author_name);
          if (messageId && author) authorByMessage.set(messageId, author);
        }
      }
    }
    for (const row of messageRows) {
      incoming.push({
        senderId: row.sender_id,
        senderEmail: row.sender_external_email,
        authorName: authorByMessage.get(clean(row.id)) ?? null,
      });
    }
  }

  const decision = decideHistoricalRecipient({
    senderId: input.senderId,
    members,
    registeredByMember,
    conversationEmail,
    incoming,
    proposalEmail: input.proposalEmail,
    proposalName: input.proposalName,
  });
  if (decision.blocked) return decision;

  const recipientEmail = clean(input.recipientEmail) || clean(input.proposalEmail);
  if (recipientEmail) {
    const matched = matchConversationMember(members, registeredByMember, { senderEmail: recipientEmail });
    if (matched && isReplacedMembership(matched)) {
      const identity = presentCoparentIdentity(matched);
      return {
        historical: Boolean(conversationId),
        blocked: true,
        reason: REPLACED_RECIPIENT_BLOCK,
        recipientName: identity?.displayName || "Previous co-parent",
        recipientEmail,
      };
    }
  }

  return decision;
}
