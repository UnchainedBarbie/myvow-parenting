"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  requestEditReview,
  requestOutboundReviewWithReceipt,
  reviewCoversText,
  type ReviewedDraft,
} from "@/lib/messages/outbound-review";
import {
  buildProposalSendRequest,
  isAttachmentBlock,
  isSendableMessageProposal,
  outgoingPrimaryAction,
  proposalMessageText,
  routeApprovals,
  type ProposalSendRequest,
  type SendOutcome,
} from "@/lib/messages/proposal-send";
import { draftOriginLabel, proposalListHeading } from "@/lib/messages/message-content";
import { attachmentOutcomeLabel, pendingAttachmentNote } from "@/lib/messages/send-safety";
import {
  isCalendarUpdateProposal,
  isFormExecuteProposal,
  isLogDocumentProposal,
  isLogExpenseProposal,
  isParentClarification,
} from "@/lib/sage/proposal-kind";
import type { SageItem, SageProposal } from "./proposal-types";
import { isSupersededProposal } from "@/lib/sage/proposal-lifecycle";
import {
  civilCommunicatorReviewLabel,
  outgoingLifecycle,
  outgoingMessageCaption,
  outgoingStatusLabel,
} from "@/lib/messages/outgoing-lifecycle";
import { SageOriginalMessage } from "@/components/sage/sage-original-message";
import { originalActionLabel } from "@/lib/sage/original-message";
import {
  calendarCardDate,
  canUndo,
  dateKey,
  displayDraft,
  formatCardDate,
  isActionable,
  isBlocked,
  isCommitted,
  isRevisable,
  isWaived,
  needsDateField,
  proposalTypeLabel,
} from "./proposal-helpers";

export type ProposalCardListProps = {
  itemId: string;
  item?: SageItem | null;
  proposals: SageProposal[];
  /** When true, hide left action controls (item bulk-select mode) */
  hideActions?: boolean;
  /**
   * An earlier transcript render of this item. Shows the original draft
   * and is not actionable. The latest journal row for the item stays live.
   */
  historical?: boolean;
  /** Indent under item icon row (inbox default). Drawer should pass false. */
  indent?: boolean;
  multiSelect?: boolean;
  onToggleMultiSelect?: () => void;
  selectedIndexes?: number[];
  onToggleSelected?: (index: number) => void;
  dates: Record<string, string>;
  onDateChange: (key: string, value: string) => void;
  busyKey: string | null;
  itemBusy?: boolean;
  /**
   * A card that sends a message to the co-parent is reviewed first. `send` then carries the exact
   * approved text and the review proof. The result tells the card whether the message went out.
   */
  onAgree: (indexes: number[], send?: ProposalSendRequest) => Promise<SendOutcome | void> | void;
  /** True where Agree really sends. Sends then wait for the shared outbound review. */
  reviewSends?: boolean;
  onDismiss: (indexes: number[]) => void;
  onUndo: (index: number) => void;
  onRevise?: (index: number, proposal: SageProposal) => void;
  missingRequiredDates?: (indexes: number[]) => boolean;
  /** Proposal index to scroll to and emphasize. Live cards only. */
  emphasisIndex?: number | null;
  className?: string;
};

function formatWhen(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return null;
  return when.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function statusBadgeClass(status: ReturnType<typeof outgoingLifecycle>): string {
  if (status === "sent") return "bg-[#E7F0E4] text-[#3F5C38]";
  if (status === "send_failed") return "bg-[#F8E8E6] text-[#8A3B34]";
  if (status === "transmission_uncertain" || status === "sending") return "bg-[#FDF6E3] text-[#8A6A2F]";
  if (status === "approved") return "bg-[#EEF2E9] text-[#5B7A52]";
  return "bg-[#F2F5EF] text-[#5B7A52]";
}

export function ProposalCardList({
  itemId,
  item,
  proposals,
  hideActions = false,
  historical = false,
  indent = true,
  multiSelect = false,
  onToggleMultiSelect,
  selectedIndexes = [],
  onToggleSelected,
  dates,
  onDateChange,
  busyKey,
  itemBusy = false,
  onAgree,
  reviewSends = false,
  onDismiss,
  onUndo,
  onRevise,
  missingRequiredDates,
  emphasisIndex = null,
  className,
}: ProposalCardListProps) {
  type CardSend = {
    index: number;
    queue: number[];
    reviewed: ReviewedDraft | null;
    sending: boolean;
    reviewingEdit: boolean;
    error: string | null;
    /** The file cannot be shared. The parent may choose to send the message without it. */
    attachmentBlocked: string | null;
    lastText: string;
    lastEditUnreviewedAck: boolean;
    /** The card body is an edit the current review does not cover. */
    needsEditChoice: boolean;
  };
  const [cardSend, setCardSend] = useState<CardSend | null>(null);
  const [urgentByIndex, setUrgentByIndex] = useState<Record<number, boolean>>({});
  const [showPrevious, setShowPrevious] = useState(false);
  const sendInFlight = useRef(false);

  async function finishSend(
    current: CardSend,
    reviewed: ReviewedDraft,
    finalText: string,
    acknowledgeAttachmentOmission: boolean,
    editUnreviewedAck = false
  ) {
    setCardSend({
      ...current,
      reviewed,
      sending: true,
      error: null,
      attachmentBlocked: null,
      lastText: finalText,
      lastEditUnreviewedAck: editUnreviewedAck,
      needsEditChoice: false,
    });
    const outcome = await onAgree(
      [current.index],
      buildProposalSendRequest({
        proposalIndex: current.index,
        finalText,
        reviewed,
        acknowledgeAttachmentOmission,
        editUnreviewedAck,
        urgent: urgentByIndex[current.index] === true,
      })
    );
    if (outcome && outcome.ok === false) {
      setCardSend({
        ...current,
        reviewed,
        sending: false,
        lastText: finalText,
        lastEditUnreviewedAck: editUnreviewedAck,
        error: isAttachmentBlock(outcome) ? null : outcome.error,
        attachmentBlocked: isAttachmentBlock(outcome) ? outcome.error : null,
        needsEditChoice: false,
      });
      return;
    }
    if (current.queue.length > 0) {
      await beginSend(current.queue);
      return;
    }
    setCardSend(null);
  }

  /** Send the card body. An edit Sage has not read stops here and asks on the card. */
  async function beginSend(queue: number[]) {
    const [index, ...rest] = queue;
    const proposal = proposals[index];
    if (!proposal) return;
    if (proposal.type === "reply_coparent" && outgoingLifecycle(proposal) === "sent") {
      return;
    }
    const body = proposalMessageText(proposal);
    if (
      cardSend?.index === index &&
      cardSend.reviewed &&
      cardSend.reviewed.review.status !== "no_message" &&
      !cardSend.needsEditChoice &&
      reviewCoversText(cardSend.reviewed.review, body)
    ) {
      await finishSend({ ...cardSend, queue: rest }, cardSend.reviewed, body, false, false);
      return;
    }
    const composed = (proposal.draft ?? "").trim();
    const pending: CardSend = {
      index,
      queue: rest,
      reviewed: null,
      sending: true,
      reviewingEdit: false,
      error: null,
      attachmentBlocked: null,
      lastText: body,
      lastEditUnreviewedAck: false,
      needsEditChoice: false,
    };
    setCardSend(pending);
    const reviewed = await requestOutboundReviewWithReceipt(composed && composed !== body ? composed : body);
    const covered = reviewCoversText(reviewed.review, body);
    if (reviewed.review.status === "no_message" && covered) {
      setCardSend({ ...pending, reviewed, sending: false, error: reviewed.review.explanation });
      return;
    }
    if (reviewed.receipt && !covered) {
      setCardSend({ ...pending, reviewed, sending: false, needsEditChoice: true });
      return;
    }
    await finishSend(pending, reviewed, body, false, false);
  }

  /** Approving cards. Messages to the co-parent wait for the review. Every other card goes straight through. */
  function requestAgree(indexes: number[]) {
    // A message never goes through onAgree without the review. Where no review can run, it is held.
    const routed = routeApprovals(indexes, proposals, reviewSends);
    if (routed.direct.length > 0) void onAgree(routed.direct);
    if (routed.review.length > 0) {
      if (sendInFlight.current) return;
      sendInFlight.current = true;
      void beginSend(routed.review).finally(() => {
        sendInFlight.current = false;
      });
    }
  }

  /** The pencil edit is reviewed, then Send on the card sends that reviewed text. */
  async function reviewCardEdit() {
    const current = cardSend;
    if (!current?.reviewed || current.sending || current.reviewingEdit) return;
    const body = proposalMessageText(proposals[current.index] ?? {});
    setCardSend({ ...current, reviewingEdit: true, error: null });
    const reviewed = await requestEditReview(current.reviewed, body);
    setCardSend({
      ...current,
      reviewed,
      reviewingEdit: false,
      needsEditChoice: !reviewCoversText(reviewed.review, body),
      error: reviewed.review.status === "no_message" ? reviewed.review.explanation : null,
    });
  }

  if (proposals.length === 0) return null;

  const visible = proposals
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => {
      return !isParentClarification(p) && p.withheld !== true && !(isLogDocumentProposal(p.type) && p.executed === true);
    });
  if (visible.length === 0) return null;

  const closed = (p: (typeof visible)[number]["p"]) =>
    isWaived(p) || (p.status ?? "").toLowerCase() === "dismissed";
  const currentCards = visible.filter(({ p }) => !isSupersededProposal(p) && !closed(p));
  const previousCards = visible.filter(({ p }) => isSupersededProposal(p));
  const canceledCards = visible.filter(({ p }) => closed(p) && !isSupersededProposal(p));

  const suppressActions = hideActions || historical;
  const actionableCount = visible.filter(({ p }) => isActionable(p)).length;
  const checked = selectedIndexes;

  return (
    <div
      className={cn(
        "space-y-2",
        indent && !suppressActions && "ml-9",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-medium text-[#5B7A52]">
          {proposalListHeading((currentCards.length > 0 ? currentCards : visible).map(({ p }) => p))}
        </p>
        {historical && (
          <span className="text-[10px] text-foreground-secondary">revised below</span>
        )}
        {!suppressActions && actionableCount > 1 && onToggleMultiSelect && (
          <button
            type="button"
            className="text-[11px] text-[#5B7A52] hover:underline"
            onClick={onToggleMultiSelect}
          >
            {multiSelect ? "Single actions" : "Select multiple"}
          </button>
        )}
      </div>

      <ul className="space-y-2">
        {currentCards.map(({ p, idx }) => {
          const blocked = isBlocked(p);
          const superseded = isSupersededProposal(p);
          const approved = p.approved === true;
          const waived = isWaived(p);
          const executed = p.executed === true;
          const savedMessageId = (p.result_message_id ?? "").trim();
          const outgoing = p.type === "reply_coparent" ? outgoingLifecycle(p) : null;
          const sentMessage = outgoing === "sent";
          const done = isCalendarUpdateProposal(p.type)
            ? isCommitted(p)
            : p.type === "reply_coparent"
              ? sentMessage
              : executed;
          const noteOnly = p.type === "note_only";
          const actionable = isActionable(p);
          const showDate = !historical && actionable && needsDateField(p, item);
          const cardDate = calendarCardDate(p);
          const dKey = dateKey(itemId, idx);
          const isChecked = checked.includes(idx);
          const rowBusy = busyKey === `${itemId}:${idx}` || itemBusy;
          const formPending =
            isFormExecuteProposal(p.type) && !done && !waived && !blocked;
          const sendable = isSendableMessageProposal(p);
          const replyNotReady = p.type === "reply_coparent" && !sendable && !done;
          const showUndo = canUndo(p) && !formPending && outgoing !== "sent";
          const showUndoOnly = showUndo && !sendable;
          // A message on a surface that cannot run the review is shown, never approved or sent from here.
          const heldMessage = p.type === "reply_coparent" && !reviewSends && !done;
          const originLabel =
            p.type === "reply_coparent"
              ? outgoing && outgoing !== "draft"
                ? outgoingMessageCaption(outgoing)
                : draftOriginLabel(p)
              : null;
          const sentAt = formatWhen(p.sent_at);
          const civilLabel = civilCommunicatorReviewLabel(p.civil_review_status);
          const historicalSendBlocked =
            p.type === "reply_coparent" &&
            /previous co-parent|replaced or inactive/i.test((p.channel_error ?? "").trim());
          const platformLabel =
            p.communication_platform === "civil_communicator"
              ? "Civil Communicator"
              : p.communication_platform === "direct_myvow"
                ? "MyVow"
                : p.sending_channel || (p.communication_platform === "ordinary_email" ? "Email" : null);

          if (p.type === "reply_coparent") {
            const proposedText = historical ? (p.draft ?? "").trim() : displayDraft(p, showDate);
            return (
              <li
                key={`${itemId}-p-${idx}`}
                id={historical ? undefined : `sage-proposal-${itemId}-${idx}`}
                className={cn(
                  "space-y-3 rounded-xl border border-[#E8E4DC] bg-white px-4 py-4",
                  (blocked || superseded) && "bg-[#F7F5F0] opacity-80",
                  !historical && emphasisIndex === idx && "ring-2 ring-[#7C8B6E]"
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-heading text-[16px] font-semibold leading-6 text-[#2D3436]">Suggested response</h3>
                  {!historical && outgoing ? (
                    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-medium", statusBadgeClass(outgoing))}>
                      {outgoingStatusLabel(outgoing)}
                    </span>
                  ) : null}
                </div>
                <div
                  className="whitespace-pre-wrap rounded-md border border-[#E8E4DC] bg-[#FDFBF7] px-3 py-3 text-sm leading-6 text-[#2D3436]"
                  data-testid={sendable && !done && !historical ? "outbound-final-text" : undefined}
                >
                  {proposedText}
                </div>
                <p className="text-sm text-[#2D3436]">
                  To: {p.recipient_name || "Co-parent"}
                  {platformLabel ? ` · ${platformLabel}` : ""}
                </p>
                {historicalSendBlocked || (p.channel_error ?? "").trim() ? (
                  <p className="text-[13px] leading-5 text-[#A85C5C]" data-testid="outgoing-channel-error">
                    {p.channel_error}
                  </p>
                ) : null}
                {p.communication_platform === "civil_communicator" && !historicalSendBlocked ? (
                  <p className="text-[13px] leading-5 text-[#5C6568]">
                    This communication is subject to Civil Communicator review.
                  </p>
                ) : null}
                {!done && !historical && (p.recipient_unresolved || !(p.recipient_email ?? "").trim()) ? (
                  <p className="text-[13px] leading-5 text-[#8A6A2F]" data-testid="outgoing-recipient-clarification">
                    {(p.recipient_clarification ?? "").trim() || "Who should receive this message?"}
                  </p>
                ) : null}
                {p.manual_submission_required && !done && !historical ? (
                  <div className="space-y-2" data-testid="civil-manual-submission">
                    <p className="text-[13px] leading-5 text-[#8A6A2F]">{p.manual_submission_reason || p.channel_error}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="text-sm font-medium text-[#5B7A52] hover:underline"
                        onClick={() => {
                          void navigator.clipboard.writeText(proposalMessageText(p));
                        }}
                      >
                        Copy Message
                      </button>
                      <a
                        href={p.platform_url || "https://www.civilcommunicator.com"}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-[#5B7A52] hover:underline"
                      >
                        Open Platform
                      </a>
                    </div>
                  </div>
                ) : null}
                {(p.routing_email || p.sending_channel || p.sending_address || p.subject || p.recipient_email || p.civil_warning) ? (
                  <details className="text-[13px] leading-5 text-[#5C6568]">
                    <summary className="cursor-pointer text-sm font-medium text-[#5B7A52]">Message Details</summary>
                    <div className="mt-2 space-y-1">
                      {p.recipient_email ? <p>Recipient address: {p.recipient_email}</p> : null}
                      {p.subject ? <p>Subject: {p.subject}</p> : null}
                      {p.sending_channel || p.sending_address ? (
                        <p>
                          From: {p.sending_channel || "Communication channel"}
                          {p.sending_address ? ` · ${p.sending_address}` : ""}
                        </p>
                      ) : null}
                      {p.routing_email ? <p>Routing address: {p.routing_email}</p> : null}
                      {p.civil_warning ? <p>{p.civil_warning}</p> : null}
                    </div>
                  </details>
                ) : null}
                {sentMessage && sentAt ? <p className="text-[13px] text-[#5C6568]">Sent {sentAt}</p> : null}
                {p.attached_file_name ? (
                  <p className="text-[13px] text-[#5C6568]" data-testid="proposal-attachment-note">
                    {attachmentOutcomeLabel(p.attachment_delivery) ?? pendingAttachmentNote(p.attached_file_name)}
                  </p>
                ) : null}
                {!done && cardSend?.index === idx && cardSend.needsEditChoice ? (
                  <div className="space-y-2" data-testid="outbound-edit-unreviewed">
                    <p className="text-[13px] text-[#8A6A2F]">
                      Sage has not read this edited text. Review it first, or choose to use it without another review.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-full text-sm"
                        disabled={cardSend.sending || cardSend.reviewingEdit || !cardSend.reviewed}
                        onClick={() => void reviewCardEdit()}
                      >
                        {cardSend.reviewingEdit ? "Reviewing..." : "Review my edit"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 rounded-full bg-[#5B7A52] text-sm text-white hover:bg-[#476242]"
                        disabled={cardSend.sending || cardSend.reviewingEdit || !cardSend.reviewed}
                        onClick={() => {
                          if (!cardSend.reviewed) return;
                          void finishSend(cardSend, cardSend.reviewed, proposalMessageText(p), false, true);
                        }}
                      >
                        Send without another review
                      </Button>
                    </div>
                  </div>
                ) : null}
                {(outgoing === "send_failed" || outgoing === "transmission_uncertain") && (p.send_error ?? "").trim() ? (
                  <p className="text-sm text-[#C3442D]" data-testid="outgoing-send-error">
                    {p.send_error}
                    {outgoing === "transmission_uncertain"
                      ? " Confirm whether the provider accepted this message before sending again."
                      : " You can retry this same message."}
                  </p>
                ) : null}
                {savedMessageId && !historical ? (
                  <SageOriginalMessage
                    messageId={savedMessageId}
                    own
                    label={originalActionLabel(0, 1, sentMessage ? "sent" : "original")}
                  />
                ) : null}
                {!done && cardSend?.index === idx && cardSend.error ? (
                  <p className={cn("text-sm", cardSend.reviewed?.review.status === "no_message" ? "text-[#5C6568]" : "text-[#C3442D]")}>
                    {cardSend.error}
                  </p>
                ) : null}
                {heldMessage && !historical ? (
                  <p className="text-[13px] leading-5 text-[#5C6568]" data-testid="proposal-review-elsewhere">
                    Nothing is sent from here. Open Sage Chats to review this message and send it.
                  </p>
                ) : null}
                {p.scheduled_send_at && outgoing !== "sent" ? (
                  <p className="text-[13px] leading-5 text-[#5C6568]">
                    Earliest send time {new Date(p.scheduled_send_at).toLocaleString()}. You can undo this until sending begins. During the pilot, transmission may start later than that time.
                  </p>
                ) : null}
                {sendable && !done && !historical ? (
                  <label className="flex items-start gap-2 text-[13px] leading-5 text-[#5C6568]">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={urgentByIndex[idx] === true}
                      onChange={(event) =>
                        setUrgentByIndex((prev) => ({ ...prev, [idx]: event.target.checked }))
                      }
                    />
                    <span>
                      This is an urgent child-related communication. Review and approval are still required. MyVow is not an emergency response service.
                    </span>
                  </label>
                ) : null}
                {!suppressActions && !done && !historical && !heldMessage ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {sendable && !historicalSendBlocked ? (
                      <button
                        type="button"
                        disabled={rowBusy || (cardSend?.index === idx && (cardSend.sending || cardSend.reviewingEdit))}
                        className="inline-flex h-8 items-center justify-center rounded-full bg-[#7B9E87] px-3 text-sm font-medium text-white hover:bg-[#6A8A78] disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => requestAgree([idx])}
                      >
                        {cardSend?.index === idx && cardSend.sending ? "Sending…" : outgoingPrimaryAction(p)}
                      </button>
                    ) : null}
                    {isRevisable(p) && onRevise ? (
                      <button
                        type="button"
                        disabled={rowBusy}
                        className="inline-flex h-8 items-center justify-center rounded-full border border-[#E8E4DC] bg-white px-3 text-sm font-medium text-[#2D3436] hover:bg-[#F7F5F1] disabled:opacity-40"
                        onClick={() => onRevise(idx, p)}
                      >
                        Edit
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={rowBusy}
                      className="inline-flex h-8 items-center justify-center rounded-full border border-[#E8E4DC] bg-white px-3 text-sm font-medium text-[#2D3436] hover:bg-[#F7F5F1] disabled:opacity-40"
                      onClick={() => onDismiss([idx])}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}
              </li>
            );
          }

          return (
            <li
              key={`${itemId}-p-${idx}`}
              id={historical ? undefined : `sage-proposal-${itemId}-${idx}`}
              className={cn(
                "flex items-start gap-2 rounded-md px-2 py-1.5",
                (blocked || superseded) && "bg-[#F7F5F0] opacity-80",
                !historical && emphasisIndex === idx && "ring-2 ring-[#7C8B6E]"
              )}
            >
              {/* Left controls — hidden in item bulk-select mode */}
              {suppressActions ? null : noteOnly || blocked || superseded ? (
                <span className="mt-0.5 w-12 shrink-0" aria-hidden />
              ) : done ? null : showUndoOnly ? (
                <button
                  type="button"
                  className="mt-0.5 shrink-0 text-[10px] text-[#5B7A52] hover:underline disabled:opacity-40"
                  disabled={rowBusy}
                  onClick={() => onUndo(idx)}
                >
                  Undo
                </button>
              ) : heldMessage ? (
                <div className="flex shrink-0 items-start gap-1">
                  <button
                    type="button"
                    title="Cancel"
                    aria-label="Cancel message"
                    disabled={rowBusy}
                    className="inline-flex h-6 items-center justify-center rounded-full border border-[#D5D0C6] bg-white px-2 text-[11px] text-foreground-secondary hover:bg-[#F2F5EF] disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={() => onDismiss([idx])}
                  >
                    Cancel
                  </button>
                </div>
              ) : multiSelect ? (
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 shrink-0 rounded border-[#C5D0C0] accent-[#7B9E87]"
                  checked={isChecked}
                  disabled={rowBusy || replyNotReady}
                  onChange={() => onToggleSelected?.(idx)}
                  aria-label={`Select: ${proposalTypeLabel(p.type, p)}`}
                />
              ) : (
                <div className="flex shrink-0 items-start gap-1">
                  {cardSend?.index === idx && cardSend.needsEditChoice || replyNotReady ? null : (
                    <button
                      type="button"
                      title={sendable ? outgoingPrimaryAction(p) : "Agree"}
                      aria-label={sendable ? outgoingPrimaryAction(p) : "Agree"}
                      disabled={
                        rowBusy ||
                        (showDate && !(dates[dKey] ?? "").trim()) ||
                        (cardSend?.index === idx && (cardSend.sending || cardSend.reviewingEdit))
                      }
                      className={cn(
                        "inline-flex h-6 items-center justify-center rounded-full text-[11px] font-medium",
                        sendable ? "px-2" : "w-6",
                        "bg-[#7B9E87] text-white hover:bg-[#6A8A78]",
                        "disabled:opacity-40 disabled:cursor-not-allowed"
                      )}
                      onClick={() => requestAgree([idx])}
                    >
                      {sendable
                        ? cardSend?.index === idx && cardSend.sending
                          ? "Sending…"
                          : outgoingPrimaryAction(p)
                        : "✓"}
                    </button>
                  )}
                  {isRevisable(p) && onRevise && (
                    <button
                      type="button"
                      title="Revise"
                      disabled={rowBusy}
                      className={cn(
                        "inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px]",
                        "border border-[#D5D0C6] bg-white text-foreground-secondary hover:bg-[#F2F5EF]",
                        "disabled:opacity-40 disabled:cursor-not-allowed"
                      )}
                      onClick={() => onRevise(idx, p)}
                    >
                      ✏️
                    </button>
                  )}
                  {showUndo ? (
                    <button
                      type="button"
                      className="mt-0.5 shrink-0 text-[10px] text-[#5B7A52] hover:underline disabled:opacity-40"
                      disabled={rowBusy}
                      onClick={() => onUndo(idx)}
                    >
                      Undo
                    </button>
                  ) : (
                    <button
                      type="button"
                      title={sendable ? "Cancel" : "Dismiss"}
                      aria-label={sendable ? "Cancel message" : "Dismiss"}
                      disabled={rowBusy}
                      className={cn(
                        "inline-flex h-6 items-center justify-center rounded-full text-[11px]",
                        sendable ? "px-2" : "w-6",
                        "border border-[#D5D0C6] bg-white text-foreground-secondary hover:bg-[#F2F5EF]",
                        "disabled:opacity-40 disabled:cursor-not-allowed"
                      )}
                      onClick={() => onDismiss([idx])}
                    >
                      {sendable ? "Cancel" : "✗"}
                    </button>
                  )}
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-[#EEF2E9] px-2 py-0.5 text-[10px] font-medium text-[#5B7A52]">
                    {proposalTypeLabel(p.type, p)}
                  </span>
                  {!historical && p.type === "reply_coparent" && outgoing ? (
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium",
                        statusBadgeClass(outgoing)
                      )}
                      data-testid="outgoing-status-badge"
                    >
                      {outgoingStatusLabel(outgoing)}
                    </span>
                  ) : !historical && done ? (
                    <span className="text-[11px] text-[#3D3D3D]">
                      {isLogExpenseProposal(p.type)
                        ? "✓ done"
                        : isCalendarUpdateProposal(p.type)
                          ? p.calendar_intent === "update"
                            ? "✓ done · updated on calendar"
                            : "✓ done · added to calendar"
                          : isLogDocumentProposal(p.type)
                            ? "✓ filed"
                            : "✓ done"}
                    </span>
                  ) : !historical && approved && !formPending ? (
                    <span className="text-[10px] font-medium text-[#5B7A52]">
                      ✓ approved
                    </span>
                  ) : null}
                  {!historical && civilLabel ? (
                    <span
                      className="inline-flex items-center rounded-full bg-[#F2F5EF] px-2 py-0.5 text-[10px] font-medium text-[#5B7A52]"
                      data-testid="civil-review-badge"
                    >
                      {civilLabel}
                    </span>
                  ) : null}
                  {!historical &&
                    !superseded &&
                    typeof p.revised_text === "string" &&
                    p.revised_text.trim() &&
                    p.revised_text.trim() !== (p.draft ?? "").trim() &&
                    !approved &&
                    !waived && (
                      <span className="text-[10px] text-[#5B7A52]">
                        revised
                      </span>
                    )}
                  {superseded && (
                    <span className="text-[10px] text-foreground-secondary">
                      Superseded
                    </span>
                  )}
                  {waived && (
                    <span className="text-[10px] text-foreground-secondary">
                      {(p.status ?? "").toLowerCase() === "canceled" ? "canceled" : "dismissed"}
                    </span>
                  )}
                  {blocked && !approved && !waived && (
                    <span className="text-[10px] text-foreground-secondary">
                      waiting on: {p.depends_on}
                    </span>
                  )}
                </div>
                {p.type === "reply_coparent" && (p.recipient_name || p.recipient_email) ? (
                  <p className="text-[11px] leading-snug text-foreground-secondary break-words">
                    To: {p.recipient_name || "Co-parent"}
                    {p.recipient_email ? ` · ${p.recipient_email}` : ""}
                    {p.subject ? ` · ${p.subject}` : ""}
                  </p>
                ) : null}
                {p.type === "reply_coparent" && (p.routing_email ?? "").trim() ? (
                  <p className="text-[11px] leading-snug text-foreground-secondary break-words">
                    Civil Communicator routing: {p.routing_email}
                  </p>
                ) : null}
                {p.type === "reply_coparent" && (p.civil_warning ?? "").trim() ? (
                  <p className="text-[11px] leading-snug text-[#8A6A2F]">{p.civil_warning}</p>
                ) : null}
                {p.type === "reply_coparent" && (p.sending_channel || p.sending_address) ? (
                  <p className="text-[11px] leading-snug text-foreground-secondary break-words">
                    From: {p.sending_channel || "Communication channel"}
                    {p.sending_address ? ` · ${p.sending_address}` : ""}
                  </p>
                ) : null}
                {p.type === "reply_coparent" && !done && !historical && (p.recipient_unresolved || !(p.recipient_email ?? "").trim()) ? (
                  <p
                    className="text-[11px] leading-snug text-[#8A6A2F]"
                    data-testid="outgoing-recipient-clarification"
                  >
                    {(p.recipient_clarification ?? "").trim() || "Who should receive this message?"}
                  </p>
                ) : null}
                {p.type === "reply_coparent" && !done && !historical && p.manual_submission_required ? (
                  <div className="space-y-1" data-testid="civil-manual-submission">
                    <p className="text-[11px] leading-snug text-[#8A6A2F]">
                      {p.manual_submission_reason || p.channel_error}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="text-[11px] text-[#5B7A52] hover:underline"
                        onClick={() => {
                          void navigator.clipboard.writeText(proposalMessageText(p));
                        }}
                      >
                        Copy Message
                      </button>
                      <a
                        href={p.platform_url || "https://www.civilcommunicator.com"}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#5B7A52] hover:underline"
                      >
                        Open Platform
                      </a>
                    </div>
                  </div>
                ) : null}
                {p.type === "reply_coparent" && !done && !historical && (p.channel_error ?? "").trim() && !p.manual_submission_required ? (
                  <p
                    className="text-[11px] leading-snug text-[#C7524A]"
                    data-testid="outgoing-channel-error"
                  >
                    {p.channel_error}
                  </p>
                ) : null}
                {p.type === "reply_coparent" && sentMessage && sentAt ? (
                  <p className="text-[11px] leading-snug text-foreground-secondary">Sent {sentAt}</p>
                ) : null}
                {p.type === "reply_coparent" && p.attached_file_name ? (
                  <p
                    className="text-[11px] leading-snug text-foreground-secondary break-words"
                    data-testid="proposal-attachment-note"
                  >
                    {attachmentOutcomeLabel(p.attachment_delivery) ??
                      pendingAttachmentNote(p.attached_file_name)}
                  </p>
                ) : p.attached_file_name ? (
                  <p className="text-[11px] leading-snug text-foreground-secondary break-words">
                    Attachment: {p.attached_file_name}
                  </p>
                ) : null}
                {originLabel ? (
                  <p
                    className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A8A]"
                    data-testid="proposal-draft-origin"
                  >
                    {originLabel}
                  </p>
                ) : null}
                {p.validation_status === "unverified" ? (
                  <p
                    className="text-[11px] leading-snug text-foreground-secondary"
                    data-testid="proposal-validation-status"
                  >
                    Not verified against your request. Nothing is sent until you approve it.
                  </p>
                ) : null}
                {sendable && !done && !historical && outgoing === "draft" ? (
                  <p
                    className="text-[10px] font-semibold uppercase tracking-wide text-[#8A8A8A]"
                    data-testid="outbound-final-text-label"
                  >
                    This exact text will be sent
                  </p>
                ) : null}
                <p
                  className={cn(
                    "text-[12px] leading-snug text-foreground",
                    (blocked || waived || superseded) && "text-foreground-secondary"
                  )}
                  data-testid={sendable && !done && !historical ? "outbound-final-text" : undefined}
                >
                  {historical ? (p.draft ?? "").trim() : displayDraft(p, showDate)}
                </p>
                {!done && cardSend?.index === idx && cardSend.needsEditChoice ? (
                  <div className="space-y-1" data-testid="outbound-edit-unreviewed">
                    <p className="text-[11px] text-[#8A6A2F]">
                      Sage has not read this edited text. Review it first, or choose to use it without another review.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 rounded-full text-[11px]"
                        disabled={cardSend.sending || cardSend.reviewingEdit || !cardSend.reviewed}
                        onClick={() => void reviewCardEdit()}
                      >
                        {cardSend.reviewingEdit ? "Reviewing..." : "Review my edit"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 rounded-full bg-[#5B7A52] text-[11px] text-white hover:bg-[#476242]"
                        disabled={cardSend.sending || cardSend.reviewingEdit || !cardSend.reviewed}
                        onClick={() => {
                          if (!cardSend.reviewed) return;
                          void finishSend(cardSend, cardSend.reviewed, proposalMessageText(p), false, true);
                        }}
                      >
                        Send without another review
                      </Button>
                    </div>
                  </div>
                ) : null}
                {p.type === "reply_coparent" && (outgoing === "send_failed" || outgoing === "transmission_uncertain") && (p.send_error ?? "").trim() ? (
                  <p className="text-[11px] text-[#C7524A]" data-testid="outgoing-send-error">
                    {p.send_error}
                    {outgoing === "transmission_uncertain"
                      ? " Confirm whether the provider accepted this message before sending again."
                      : " You can retry this same message."}
                  </p>
                ) : null}
                {savedMessageId && p.type === "reply_coparent" && !historical ? (
                  <SageOriginalMessage
                    messageId={savedMessageId}
                    own
                    label={originalActionLabel(0, 1, sentMessage ? "sent" : "original")}
                  />
                ) : null}
                {!done && cardSend?.index === idx && cardSend.error ? (
                  <p
                    className={cn(
                      "text-[11px]",
                      cardSend.reviewed?.review.status === "no_message"
                        ? "text-foreground-secondary"
                        : "text-[#C7524A]"
                    )}
                  >
                    {cardSend.error}
                  </p>
                ) : null}
                {!done && cardSend?.index === idx && cardSend.attachmentBlocked ? (
                  <div className="space-y-1 rounded-xl border border-[#E8D9B5] bg-[#FDF6E3] px-2.5 py-2 text-[11px]">
                    <p>{cardSend.attachmentBlocked}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-full text-[11px]"
                      disabled={cardSend.sending || !cardSend.reviewed}
                      onClick={() => {
                        if (!cardSend.reviewed) return;
                        void finishSend(
                          cardSend,
                          cardSend.reviewed,
                          cardSend.lastText,
                          true,
                          cardSend.lastEditUnreviewedAck
                        );
                      }}
                    >
                      Send without the file
                    </Button>
                  </div>
                ) : null}
                {heldMessage && !historical ? (
                  <p
                    className="text-[11px] leading-snug text-foreground-secondary"
                    data-testid="proposal-review-elsewhere"
                  >
                    Nothing is sent from here. Open Sage Chats to review this message and send it.
                  </p>
                ) : null}
                {p.type === "log_expense" && p.split_review?.trim() ? (
                  <p className="text-[11px] leading-snug text-foreground-secondary">
                    {p.split_review.trim()}
                  </p>
                ) : null}
                {!suppressActions && showDate && (
                  <input
                    type="date"
                    className="mt-1 h-7 rounded-md border border-[#E8E4DC] bg-white px-2 text-[11px] text-foreground"
                    value={dates[dKey] ?? ""}
                    onChange={(e) => onDateChange(dKey, e.target.value)}
                    aria-label="Choose date for calendar update"
                  />
                )}
                {cardDate ? (
                  <span className="text-[10px] text-foreground-secondary">
                    date: {formatCardDate(cardDate)}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {canceledCards.length > 0 ? (
        <ul className="space-y-2">
          {canceledCards.map(({ p, idx }) => (
            <li
              key={`${itemId}-canceled-${idx}`}
              className="rounded-md bg-[#F7F5F0] px-2 py-1 text-[11px] text-foreground-secondary"
            >
              <span className="font-medium">Canceled</span>
              <p className="mt-1 whitespace-pre-wrap">{displayDraft(p, false)}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {previousCards.length > 0 ? (
        <div>
          <button
            type="button"
            className="text-[11px] text-[#5B7A52] hover:underline"
            aria-expanded={showPrevious}
            onClick={() => setShowPrevious((open) => !open)}
          >
            Previous versions ({previousCards.length})
          </button>
          {showPrevious ? (
            <ul className="mt-2 space-y-2">
              {previousCards.map(({ p, idx }) => (
                <li
                  key={`${itemId}-previous-${idx}`}
                  className="rounded-md bg-[#F7F5F0] px-2 py-1 text-[11px] text-foreground-secondary"
                >
                  <span className="font-medium">Superseded</span>
                  <p className="mt-1 whitespace-pre-wrap">{displayDraft(p, false)}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {!suppressActions && multiSelect && actionableCount > 1 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            type="button"
            size="sm"
            className="h-7 rounded-full px-3 text-[11px] bg-[#7B9E87] text-white hover:bg-[#6A8A78] disabled:opacity-50"
            disabled={
              checked.length === 0 ||
              itemBusy ||
              (missingRequiredDates?.(checked) ?? false)
            }
            onClick={() => requestAgree(checked)}
          >
            Agree
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 rounded-full px-3 text-[11px] disabled:opacity-50"
            disabled={checked.length === 0 || itemBusy}
            onClick={() => onDismiss(checked)}
          >
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}
