/**
 * Outgoing co-parent communication states. Approval is not transmission.
 * A saved Messages row is not a successful send.
 */

export type OutgoingLifecycle =
  | "draft"
  | "approved"
  | "sending"
  | "sent"
  | "send_failed"
  | "transmission_uncertain";

export type OutgoingLifecycleInput = {
  type?: string | null;
  approved?: boolean | null;
  executed?: boolean | null;
  result_message_id?: string | null;
  delivery_status?: string | null;
  delivered_at?: string | null;
  send_claim_at?: string | null;
  send_error?: string | null;
  transmission_status?: string | null;
};

const TRANSMITTED = new Set(["email_accepted", "delivered"]);

export function transmissionConfirmed(input: {
  deliveryStatus?: string | null;
  deliveredAt?: string | null;
}): boolean {
  const status = (input.deliveryStatus ?? "").trim().toLowerCase();
  if (status === "email_accepted") return true;
  return status === "delivered" && Boolean((input.deliveredAt ?? "").trim());
}

export function outgoingLifecycle(input: OutgoingLifecycleInput): OutgoingLifecycle {
  const stored = (input.transmission_status ?? "").trim().toLowerCase();
  if (
    stored === "draft" ||
    stored === "approved" ||
    stored === "sending" ||
    stored === "sent" ||
    stored === "send_failed" ||
    stored === "transmission_uncertain"
  ) {
    if (stored === "sent" && !transmissionConfirmed({
      deliveryStatus: input.delivery_status,
      deliveredAt: input.delivered_at,
    }) && (input.result_message_id ?? "").trim()) {
      // A stored "sent" label cannot override an unconfirmed ledger row.
    } else {
      return stored;
    }
  }
  if ((input.send_claim_at ?? "").trim() && !(input.result_message_id ?? "").trim()) {
    return "sending";
  }
  const delivery = (input.delivery_status ?? "").trim().toLowerCase();
  if (transmissionConfirmed({ deliveryStatus: delivery, deliveredAt: input.delivered_at })) {
    return "sent";
  }
  if (delivery === "send_failed" || ((input.send_error ?? "").trim() && (input.result_message_id ?? "").trim())) {
    return "send_failed";
  }
  if (delivery === "transmission_uncertain" || delivery === "sending" || delivery === "pending") {
    if ((input.result_message_id ?? "").trim() || input.executed === true) {
      return "transmission_uncertain";
    }
  }
  if ((input.result_message_id ?? "").trim() || input.executed === true) {
    return TRANSMITTED.has(delivery) ? "sent" : "transmission_uncertain";
  }
  if (input.approved === true) return "approved";
  return "draft";
}

export function outgoingStatusLabel(status: OutgoingLifecycle): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "approved":
      return "Approved";
    case "sending":
      return "Sending";
    case "sent":
      return "Sent";
    case "send_failed":
      return "Send failed";
    case "transmission_uncertain":
      return "Transmission uncertain";
  }
}

export function outgoingMessageCaption(status: OutgoingLifecycle): string {
  if (status === "sent") return "Sent Message";
  if (status === "approved" || status === "sending" || status === "send_failed" || status === "transmission_uncertain") {
    return "Approved Message";
  }
  return "Sage's draft";
}

export function canUndoOutgoing(input: OutgoingLifecycleInput): boolean {
  const status = outgoingLifecycle(input);
  return status === "approved";
}

export function canRetryOutgoing(input: OutgoingLifecycleInput): boolean {
  return outgoingLifecycle(input) === "send_failed";
}

export function transmissionStarted(input: OutgoingLifecycleInput): boolean {
  const status = outgoingLifecycle(input);
  return status === "sending" || status === "sent" || status === "send_failed" || status === "transmission_uncertain";
}

export function civilCommunicatorReviewLabel(status: string | null | undefined): string | null {
  switch ((status ?? "").trim().toLowerCase()) {
    case "verification":
      return "Civil Communicator verification";
    case "submitted":
      return "Civil Communicator submitted";
    case "accepted":
      return "Civil Communicator accepted";
    case "revision":
      return "Civil Communicator revision requested";
    case "rejected":
      return "Civil Communicator rejected";
    case "unknown":
      return "Civil Communicator review update";
    default:
      return null;
  }
}
