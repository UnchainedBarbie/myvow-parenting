import { reviewProofForSend, type ReviewedDraft } from "@/lib/messages/outbound-review";
import { ATTACHMENT_NOT_SHAREABLE_CODE } from "@/lib/messages/send-safety";
import { outgoingLifecycle } from "@/lib/messages/outgoing-lifecycle";

/**
 * What the browser sends when a parent approves a Sage message card.
 * The card is reviewed first. The request carries the exact approved text and proof of the review.
 */

export type ProposalSendRequest = {
  reviewedMessage: {
    proposal_index: number;
    text: string;
    review_receipt?: string;
    review_unavailable_ack?: true;
    edit_unreviewed_ack?: true;
  };
  acknowledgeAttachmentOmission: boolean;
  urgent?: boolean;
};

export type SendOutcome =
  | { ok: true }
  | { ok: false; error: string; code?: string };

type MessageProposal = {
  type?: string;
  draft?: string | null;
  revised_text?: string | null;
  recipient_email?: string | null;
  recipient_unresolved?: boolean | null;
  channel_error?: string | null;
  manual_submission_required?: boolean | null;
  executed?: boolean | null;
  approved?: boolean | null;
  result_message_id?: string | null;
  delivery_status?: string | null;
  delivered_at?: string | null;
  send_claim_at?: string | null;
  send_error?: string | null;
  transmission_status?: string | null;
};

/** The text a card shows and the review starts from. Matches what the server treats as the draft. */
export function proposalMessageText(p: MessageProposal): string {
  return (p.revised_text ?? "").trim() || (p.draft ?? "").trim();
}

/** Recipient and sending channel are known, so the parent can approve and send. */
export function outgoingProposalReady(p: MessageProposal | null | undefined): boolean {
  if (!p) return false;
  if (p.recipient_unresolved === true) return false;
  if (!(p.recipient_email ?? "").trim()) return false;
  if ((p.channel_error ?? "").trim()) return false;
  if (p.manual_submission_required === true) return false;
  return true;
}

/** The parent-facing label for the card's send action. */
export function outgoingPrimaryAction(p: MessageProposal | null | undefined): string {
  const status = outgoingLifecycle(p ?? {});
  if (status === "send_failed") return "Retry send";
  if (status === "approved") return "Send";
  return "Approve & Send";
}

/** A card that sends a message to the co-parent when approved. */
export function isSendableMessageProposal(p: MessageProposal | null | undefined): boolean {
  if (!p || p.type !== "reply_coparent") return false;
  if (!outgoingProposalReady(p)) return false;
  const status = outgoingLifecycle(p);
  return status === "draft" || status === "approved" || status === "send_failed";
}

/**
 * How approving a set of cards is routed.
 *   review   Messages that send. They wait for the shared outbound review.
 *   direct   Every other card. Approval is the whole action.
 *   held     Messages on a surface that cannot review and send them. They are never approved there.
 * A message card never reaches the direct list, so no card sends without the review.
 */
export function routeApprovals(
  indexes: number[],
  proposals: (MessageProposal | undefined)[],
  canReviewSends: boolean
): { review: number[]; direct: number[]; held: number[] } {
  const review: number[] = [];
  const direct: number[] = [];
  const held: number[] = [];
  for (const index of indexes) {
    const card = proposals[index];
    if (card?.type === "reply_coparent") {
      if (canReviewSends && isSendableMessageProposal(card)) review.push(index);
      else held.push(index);
    } else {
      direct.push(index);
    }
  }
  return { review, direct, held };
}

export function buildProposalSendRequest(input: {
  proposalIndex: number;
  finalText: string;
  reviewed: ReviewedDraft;
  acknowledgeAttachmentOmission?: boolean;
  /** The parent chose to send an edit Sage has not read. */
  editUnreviewedAck?: boolean;
  urgent?: boolean;
}): ProposalSendRequest {
  const proof = reviewProofForSend(input.reviewed, { editUnreviewedAck: input.editUnreviewedAck });
  return {
    reviewedMessage: {
      proposal_index: input.proposalIndex,
      text: input.finalText,
      ...proof,
    },
    acknowledgeAttachmentOmission: input.acknowledgeAttachmentOmission === true,
    urgent: input.urgent === true,
  };
}

/** Fields added to the sage-inbox agree request. Empty for every card that is not a reviewed send. */
export function sendRequestFields(send: ProposalSendRequest | undefined): Record<string, unknown> {
  if (!send) return {};
  const m = send.reviewedMessage;
  return {
    reviewed_message: {
      proposal_index: m.proposal_index,
      text: m.text,
      receipt: m.review_receipt ?? null,
      unavailable_ack: m.review_unavailable_ack === true,
      edit_unreviewed_ack: m.edit_unreviewed_ack === true,
    },
    ...(send.acknowledgeAttachmentOmission ? { acknowledge_attachment_omission: true } : {}),
    ...(send.urgent ? { urgent: true } : {}),
  };
}

export function sendOutcomeFromResponse(
  res: { ok: boolean },
  data: { error?: string; code?: string } | null
): SendOutcome {
  if (res.ok) return { ok: true };
  return {
    ok: false,
    error: data?.error?.trim() || "The message was not sent.",
    ...(data?.code ? { code: data.code } : {}),
  };
}

export function isAttachmentBlock(outcome: SendOutcome | void | undefined): outcome is {
  ok: false;
  error: string;
  code: string;
} {
  return Boolean(outcome && outcome.ok === false && outcome.code === ATTACHMENT_NOT_SHAREABLE_CODE);
}
