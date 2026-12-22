import {
  isCivilCommunicatorServiceAddress,
  parseCivilCommunicatorNotice,
  type CivilCommunicatorParsedNotice,
} from "@/lib/civil-communicator/parse";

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
  parsed: CivilCommunicatorParsedNotice | null;
};

/**
 * Extract a Communication ID only from a labeled metadata field.
 * Reviewer comments may mention other Comm IDs; those are ignored.
 */
export function extractCivilCommunicatorCommId(text: string | null | undefined): string | null {
  return parseCivilCommunicatorNotice({ text }).commId;
}

function statusForKind(kind: CivilCommunicatorNoticeKind): CivilCommunicatorStatus {
  if (kind === "account_verification") return "verification";
  if (kind === "submission_confirmation" || kind === "review_pending") return "submitted";
  if (kind === "accepted" || kind === "delivery_confirmation") return "accepted";
  if (kind === "revised" || kind === "returned_draft") return "revision";
  if (kind === "rejected") return "rejected";
  return "unknown";
}

function recognizedSender(from: string, confirmedSenders: string[]): boolean {
  if (!from) return false;
  if (isCivilCommunicatorServiceAddress(from)) return true;
  return confirmedSenders.map((email) => email.trim().toLowerCase()).includes(from);
}

export function classifyCivilCommunicatorNotice(input: {
  fromEmail: string | null | undefined;
  subject: string | null | undefined;
  body?: string | null;
  text?: string | null;
  html?: string | null;
  confirmedSenders: string[];
}): CivilCommunicatorClassification {
  const from = (input.fromEmail ?? "").trim().toLowerCase();
  const empty: CivilCommunicatorClassification = {
    matched: false,
    status: "unknown",
    kind: "unknown",
    administrative: false,
    officialCommunication: false,
    commId: null,
    parsed: null,
  };
  if (!recognizedSender(from, input.confirmedSenders)) return empty;

  const parsed = parseCivilCommunicatorNotice({
    subject: input.subject,
    text: input.body ?? input.text,
    html: input.html,
  });
  const subject = (input.subject ?? "").toLowerCase();
  const text = `${input.subject ?? ""}\n${input.body ?? ""}`.toLowerCase();

  let kind: CivilCommunicatorNoticeKind = parsed.kind;
  if (kind === "unknown") {
    if (/confidential/.test(text)) kind = "confidential";
    else if (/returned draft|returned as a draft/.test(text)) kind = "returned_draft";
    else if (/verif/.test(subject)) kind = "account_verification";
    else if (/pending review|under review|awaiting review/.test(subject)) kind = "review_pending";
    else if (/submit|submission confirmation/.test(subject)) kind = "submission_confirmation";
  }

  const officialCommunication = kind === "incoming_coparent";
  return {
    matched: true,
    status: statusForKind(kind),
    kind,
    administrative: !officialCommunication,
    officialCommunication,
    commId: parsed.commId,
    parsed,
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
