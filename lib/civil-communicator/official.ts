/**
 * Facts taken only from Civil Communicator's public documentation.
 * Sources:
 * - https://www.support.civilcommunicator.com/email-integration
 * - https://www.civilcommunicator.com/review-process
 * - https://www.support.civilcommunicator.com/new-communication
 * - https://www.support.civilcommunicator.com/reply
 *
 * The public pages do not publish the recognized subcategory list or an exact
 * subject-line template. MyVow must not invent those values.
 */

export const CIVIL_COMMUNICATOR_REPLY_EMAIL = "response@cc-messaging.com";
export const CIVIL_COMMUNICATOR_CHARACTER_LIMIT = 1000;
export const CIVIL_COMMUNICATOR_PLATFORM_URL = "https://www.civilcommunicator.com";

export const CIVIL_COMMUNICATOR_DOCUMENTED = {
  newCommunicationByEmail: true,
  replyByEmail: true,
  replyEmail: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  registeredSenderMustBeLoginEmail: true,
  characterLimit: CIVIL_COMMUNICATOR_CHARACTER_LIMIT,
  providerSplitsRepliesOverLimit: true,
  emailAttachmentsSupported: false,
  attachmentsUseSharedLibrary: true,
  signatureBlockNotForwarded: true,
  confidentialViewRequiresLogin: true,
  confidentialNoticeIsNoReply: true,
  returnedDraftIsNoReply: true,
  reviewActionReportIsNoReply: true,
  reviewActions: ["Accept", "Revise", "Reject"] as const,
  acceptedOrRevisedNotifiesOtherParty: true,
  rejectedIsNotForwarded: true,
  newEmailSubjectMustIncludeRecognizedSubcategory: true,
  publishedSubcategoryList: false,
  publishedExactSubjectFormat: false,
} as const;

export function civilCommunicatorCharacterCount(text: string): number {
  return [...text].length;
}

export function civilCommunicatorOverLimit(text: string): boolean {
  return civilCommunicatorCharacterCount(text) > CIVIL_COMMUNICATOR_CHARACTER_LIMIT;
}
