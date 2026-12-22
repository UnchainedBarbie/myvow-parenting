import {
  CIVIL_COMMUNICATOR_CHARACTER_LIMIT,
  CIVIL_COMMUNICATOR_PLATFORM_URL,
  CIVIL_COMMUNICATOR_REPLY_EMAIL,
  civilCommunicatorOverLimit,
} from "@/lib/civil-communicator/official";

export type CommunicationPlatform = "ordinary_email" | "civil_communicator" | "direct_myvow";

export type CivilOutboundDecision =
  | {
      action: "send";
      routingEmail: string;
      subject: string;
      inReplyTo: string | null;
      warning: string | null;
    }
  | {
      action: "manual";
      reason: string;
      platformUrl: string;
    }
  | {
      action: "block";
      reason: string;
    };

export function observedCivilSubcategory(subject: string | null | undefined): string | null {
  const value = (subject ?? "").replace(/^\s*(re|fw|fwd)\s*:\s*/i, "").trim();
  return value || null;
}

export function subjectIncludesObservedSubcategory(
  subject: string | null | undefined,
  observed: string[]
): boolean {
  const haystack = (subject ?? "").trim().toLowerCase();
  if (!haystack) return false;
  return observed.some((item) => {
    const needle = item.trim().toLowerCase();
    return needle.length > 0 && haystack.includes(needle);
  });
}

/**
 * Decide whether MyVow can submit through Civil Communicator email.
 * New-message subject rules are only applied when a subcategory was already
 * observed on a captured Civil Communicator email for this case. The public
 * documentation does not publish the recognized subcategory list.
 */
export function civilCommunicatorOutboundDecision(input: {
  platform: CommunicationPlatform;
  registeredEmail: string | null;
  gmailAddress: string | null;
  replyAddress: string | null;
  body: string;
  hasAttachments: boolean;
  isReply: boolean;
  capturedReplyMessageId: string | null;
  subject: string | null;
  observedSubcategories: string[];
}): CivilOutboundDecision {
  if (input.platform !== "civil_communicator") {
    return { action: "block", reason: "Civil Communicator is not the selected communication platform." };
  }
  const registered = (input.registeredEmail ?? "").trim().toLowerCase();
  const gmail = (input.gmailAddress ?? "").trim().toLowerCase();
  if (!registered) {
    return {
      action: "block",
      reason: "Save the Civil Communicator registered communication email before sending.",
    };
  }
  if (!gmail || registered !== gmail) {
    return {
      action: "block",
      reason:
        "Civil Communicator requires the registered login email. Connect that Gmail address. MyVow will not send from a different identity.",
    };
  }
  if (input.hasAttachments) {
    return {
      action: "manual",
      reason:
        "Civil Communicator email integration does not support file attachments. Upload the file in the Shared Library, then submit the communication on Civil Communicator.",
      platformUrl: CIVIL_COMMUNICATOR_PLATFORM_URL,
    };
  }
  if (civilCommunicatorOverLimit(input.body)) {
    return {
      action: "manual",
      reason: `Civil Communicator limits a communication to ${CIVIL_COMMUNICATOR_CHARACTER_LIMIT} characters. MyVow will not split, truncate, or change the approved wording. Shorten the message, or copy it and submit it on Civil Communicator.`,
      platformUrl: CIVIL_COMMUNICATOR_PLATFORM_URL,
    };
  }

  const routingEmail = (input.replyAddress ?? "").trim().toLowerCase() || CIVIL_COMMUNICATOR_REPLY_EMAIL;
  if (input.isReply && (input.capturedReplyMessageId ?? "").trim()) {
    return {
      action: "send",
      routingEmail,
      subject: (input.subject ?? "").trim() || "Re: Civil Communicator",
      inReplyTo: input.capturedReplyMessageId,
      warning:
        "Civil Communicator forwards only the response portion of an email reply. A signature block is not forwarded. Review may accept, revise, or reject the communication. Acceptance is not confirmed delivery.",
    };
  }

  if (
    !input.isReply &&
    subjectIncludesObservedSubcategory(input.subject, input.observedSubcategories)
  ) {
    return {
      action: "send",
      routingEmail,
      subject: (input.subject ?? "").trim(),
      inReplyTo: null,
      warning:
        "This new communication uses a subcategory previously seen on a captured Civil Communicator email. Civil Communicator still reviews the submission. Acceptance is not confirmed delivery.",
    };
  }

  return {
    action: "manual",
    reason: input.isReply
      ? "MyVow does not have the captured Civil Communicator notification needed to reply by email. Copy the approved message and submit the reply on Civil Communicator."
      : "Civil Communicator requires a new email subject to include a recognized subcategory. The public documentation does not publish that list. Copy the approved message and submit it on Civil Communicator.",
    platformUrl: CIVIL_COMMUNICATOR_PLATFORM_URL,
  };
}
