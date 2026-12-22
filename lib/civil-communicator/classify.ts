export type CivilCommunicatorStatus =
  | "verification"
  | "submitted"
  | "accepted"
  | "revision"
  | "rejected"
  | "unknown";

export type CivilCommunicatorNoticeKind =
  | "incoming_coparent"
  | "submission_confirmation"
  | "review_pending"
  | "accepted"
  | "revised"
  | "rejected"
  | "delivery_confirmation"
  | "account_verification"
  | "administrative"
  | "confidential"
  | "returned_draft"
  | "unknown";

export type CivilCommunicatorClassification = {
  matched: boolean;
  status: CivilCommunicatorStatus;
  kind: CivilCommunicatorNoticeKind;
  administrative: boolean;
  officialCommunication: boolean;
  commId: string | null;
};

/**
 * Extract a Communication ID only when the text labels it.
 * The public documentation mentions Comm ID but does not publish the email format.
 */
export function extractCivilCommunicatorCommId(text: string | null | undefined): string | null {
  const source = text ?? "";
  const match = source.match(
    /(?:re:\s*)?(?:comm(?:unication)?\s*(?:id|#)|communication\s+id)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9._-]{1,40})/i
  );
  return match?.[1]?.trim() || null;
}

function statusForKind(kind: CivilCommunicatorNoticeKind): CivilCommunicatorStatus {
  if (kind === "account_verification") return "verification";
  if (kind === "submission_confirmation" || kind === "review_pending") return "submitted";
  if (kind === "accepted" || kind === "delivery_confirmation") return "accepted";
  if (kind === "revised" || kind === "returned_draft") return "revision";
  if (kind === "rejected") return "rejected";
  return "unknown";
}

export function classifyCivilCommunicatorNotice(input: {
  fromEmail: string | null | undefined;
  subject: string | null | undefined;
  body?: string | null;
  confirmedSenders: string[];
}): CivilCommunicatorClassification {
  const from = (input.fromEmail ?? "").trim().toLowerCase();
  const confirmed = input.confirmedSenders.map((email) => email.trim().toLowerCase());
  const empty: CivilCommunicatorClassification = {
    matched: false,
    status: "unknown",
    kind: "unknown",
    administrative: false,
    officialCommunication: false,
    commId: null,
  };
  if (!from || !confirmed.includes(from)) return empty;

  const subject = (input.subject ?? "").toLowerCase();
  const body = (input.body ?? "").toLowerCase();
  const text = `${subject}\n${body}`;
  const commId = extractCivilCommunicatorCommId(`${input.subject ?? ""}\n${input.body ?? ""}`);

  let kind: CivilCommunicatorNoticeKind = "unknown";
  if (/confidential/.test(text)) kind = "confidential";
  else if (/returned draft|returned as a draft/.test(text)) kind = "returned_draft";
  else if (/verif/.test(subject)) kind = "account_verification";
  else if (/reject/.test(subject)) kind = "rejected";
  else if (/revis/.test(subject)) kind = "revised";
  else if (/forward|delivered|delivery confirmation/.test(subject)) kind = "delivery_confirmation";
  else if (/accept|approv/.test(subject)) kind = "accepted";
  else if (/pending review|under review|awaiting review/.test(subject)) kind = "review_pending";
  else if (/submit|submission confirmation/.test(subject)) kind = "submission_confirmation";
  else if (/review action/.test(subject)) kind = "administrative";
  else if (/new communication|new message/.test(subject) && (input.body ?? "").trim()) {
    kind = "incoming_coparent";
  }

  const officialCommunication = kind === "incoming_coparent";
  return {
    matched: true,
    status: statusForKind(kind),
    kind,
    administrative: !officialCommunication,
    officialCommunication,
    commId,
  };
}

export function civilCommunicatorNoticeLabel(kind: CivilCommunicatorNoticeKind): string {
  switch (kind) {
    case "incoming_coparent":
      return "Incoming co-parent communication";
    case "submission_confirmation":
      return "Submission confirmation";
    case "review_pending":
      return "Review pending";
    case "accepted":
      return "Accepted communication";
    case "revised":
      return "Revised communication";
    case "rejected":
      return "Rejected communication";
    case "delivery_confirmation":
      return "Delivery or forwarding confirmation";
    case "account_verification":
      return "Account verification";
    case "administrative":
      return "Administrative notice";
    case "confidential":
      return "Confidential communication notification";
    case "returned_draft":
      return "Returned draft";
    default:
      return "Unknown or unclassified Civil Communicator email";
  }
}
