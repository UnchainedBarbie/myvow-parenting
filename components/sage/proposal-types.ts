import type { AttachmentOutcome } from "@/lib/messages/send-safety";

export type SageProposal = {
  type: string;
  draft: string;
  revised_text?: string | null;
  depends_on: string | null;
  /**
   * Set only when the chat-fold path clears depends_on.
   * The parent already supplied the missing detail, so the card does not ask for a date.
   */
  date_supplied?: boolean;
  requires_approval?: boolean;
  approved?: boolean;
  approved_at?: string;
  chosen_date?: string;
  status?: string;
  /** Set when a calendar card was withdrawn because it no longer matched the message. Hidden, not offered. */
  withheld?: boolean;
  /** Stable id so a revision can point at this exact version. */
  id?: string;
  /** Proposal id of the version that replaced this one. */
  superseded_by?: string | null;
  /** Proposal id of the version this one replaced. */
  supersedes?: string | null;
  /** sage_items id when the replacement was stored on another item. */
  replacement_item_id?: string | null;
  waived_at?: string;
  unblocked?: boolean;
  executed?: boolean;
  executed_at?: string;
  result_event_id?: string;
  result_expense_id?: string;
  result_document_id?: string;
  result_message_id?: string;
  /** saved in Messages, email_accepted after Postmark accepts, or delivered only with a delivery time. */
  delivery_status?: string | null;
  delivered_at?: string | null;
  send_claim_at?: string | null;
  /** draft, approved, sending, sent, send_failed, or transmission_uncertain. */
  transmission_status?: string | null;
  scheduled_send_at?: string | null;
  send_error?: string | null;
  sending_channel?: string | null;
  sending_address?: string | null;
  sent_at?: string | null;
  civil_review_status?: string | null;
  /** How the shared outbound review ran for the text that was sent. */
  review_status?: string | null;
  /** Whether the file travelled with the sent message. Shared inside MyVow, never an email attachment. */
  attachment_delivery?: AttachmentOutcome | null;
  recipient_name?: string | null;
  recipient_email?: string | null;
  /** True when the co-parent address could not be resolved before the card was shown. */
  recipient_unresolved?: boolean | null;
  recipient_clarification?: string | null;
  /** Set when the selected sending channel cannot be used. */
  channel_error?: string | null;
  routing_email?: string | null;
  communication_platform?: string | null;
  manual_submission_required?: boolean | null;
  manual_submission_reason?: string | null;
  platform_url?: string | null;
  civil_warning?: string | null;
  civil_reply_message_id?: string | null;
  subject?: string | null;
  /** Author of a message draft. Absent on cards saved before this field existed. */
  draft_origin?: "parent_text" | "sage_wording";
  /** A fidelity review was unavailable. Approval is still required. Not part of the sent body. */
  validation_status?: "unverified";
  /**
   * Set when a destination save or the follow-up "mark done" write failed.
   * Stored on the same proposal so a retry can reuse result_* ids and not insert again.
   */
  save_error?: string | null;
  /** Documents-vault id stored at chat attach — form links this, does not re-upload. */
  attached_document_id?: string | null;
  attached_file_name?: string | null;
  attached_file_url?: string | null;
  title?: string | null;
  description?: string | null;
  category?: string | null;
  visibility?: "private" | "parents_only" | "family" | null;
  key?: string;
  document_child_id?: string | null;
  document_child_name?: string | null;
  updatesExisting?: boolean;
  date?: string | null;
  /** parent = Sage is asking the user. coparent = the text is for the other parent. */
  audience?: "parent" | "coparent";
  /** offer creates an event; update edits calendar_event_id. Absent when this card is only a question. */
  calendar_intent?: "offer" | "update";
  calendar_event_id?: string | null;
  /** When the event begins, HH:mm. Never an arrival or a pickup. */
  event_start?: string | null;
  /** True only when the parent asked for an all-day event. */
  all_day?: boolean;
  /** Arrival or "needs to be there by", HH:mm. Description only, not start_time. */
  arrival_time?: string | null;
  /** Pickup or drop-off, HH:mm. Description only, not end_time. */
  pickup_time?: string | null;
  /** Applied on save when the proposal marks an existing event canceled. */
  event_status?: string | null;
  /** Dollar amount for an expense proposal. Absent when the user did not state one. */
  amount?: number | null;
  /** self = the logged-in parent paid. coparent = the other parent paid. */
  paid_by?: "self" | "coparent" | null;
  payer_name?: string | null;
  split_label?: string | null;
  other_parent_percent?: number | null;
  other_parent_share?: number | null;
  /** Signed debt to the logger. Negative when the other parent paid. */
  amount_owed?: number | null;
  /** Sharing sentence shown on the approval card before the expense is saved. */
  split_review?: string | null;
  sharing_intent?: "personal" | "shared" | "unspecified" | null;
  sharing_mode?: "personal" | "shared" | "choose" | "ask_percent" | null;
  sharing_conflict?: boolean | null;
  stated_percent?: number | null;
  /** Null until the parent or the message chooses. True asks the co-parent to respond after save. */
  notify_coparent?: boolean | null;
};

export type SagePlan = {
  status?: string;
  proposals?: SageProposal[];
  reasoning?: string;
};

export type SageItem = {
  id: string;
  item_type: string | null;
  domain: string | null;
  summary: string | null;
  evidence_excerpt: string | null;
  urgency: string | null;
  action_required: boolean | null;
  child_ids: string[] | null;
  tool_input: unknown;
  plan: SagePlan | null;
  status: string | null;
  flagged?: boolean | null;
  created_at: string;
};
