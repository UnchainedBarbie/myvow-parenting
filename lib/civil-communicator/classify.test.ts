import assert from "node:assert/strict";
import { classifyCivilCommunicatorNotice, extractCivilCommunicatorCommId } from "@/lib/civil-communicator/classify";
import { civilCommunicatorOutboundDecision } from "@/lib/civil-communicator/outbound";
import { parseCivilCommunicatorNotice } from "@/lib/civil-communicator/parse";
import {
  civilCommunicatorAuthorIds,
  civilCommunicatorMatchDecision,
} from "@/lib/civil-communicator/reconcile";
import { civilCommunicatorReviewNote } from "@/lib/civil-communicator/review-note";
import { CIVIL_COMMUNICATOR_REPLY_EMAIL } from "@/lib/civil-communicator/official";
import { parseRfc822 } from "@/lib/gmail/mime";
import {
  ACCEPTED_CONFERRAL,
  ACCEPTED_MINOR_REVISION,
  ACCEPTED_MINOR_REVISION_HTML,
  INCOMING_EXPENSES,
  INCOMING_EXPENSES_HTML,
  REJECTED_WITH_COMMENT_IDS,
  REVISED_WITH_CODES,
} from "@/lib/civil-communicator/observed-fixtures";

const senders = ["notice@cc-messaging.example"];

const incoming = classifyCivilCommunicatorNotice({
  ...INCOMING_EXPENSES,
  confirmedSenders: [],
});
assert.equal(incoming.kind, "incoming_coparent");
assert.equal(incoming.officialCommunication, true);
assert.equal(incoming.commId, "625818");
assert.equal(incoming.parsed?.communicationBody, "I purchased the supplies for Ashley's home room teacher.");
assert.equal(incoming.parsed?.authorName, "Kevin");
assert.equal(incoming.parsed?.category, "Finance");
assert.equal(incoming.parsed?.subcategory, "Expenses");
assert.equal(incoming.parsed?.fileReferenced, false);
assert.equal(incoming.parsed?.replyByCommId, true);
assert.equal(incoming.parsed?.replyByEmail, true);

const incomingHtml = parseCivilCommunicatorNotice(INCOMING_EXPENSES_HTML);
assert.equal(incomingHtml.kind, "incoming_coparent");
assert.equal(incomingHtml.commId, "625818");
assert.equal(incomingHtml.authorName, "Kevin");
assert.match(incomingHtml.communicationBody ?? "", /home room teacher/);

const accepted = classifyCivilCommunicatorNotice({
  ...ACCEPTED_CONFERRAL,
  confirmedSenders: [],
});
assert.equal(accepted.kind, "accepted");
assert.equal(accepted.officialCommunication, false);
assert.equal(accepted.administrative, true);
assert.equal(accepted.commId, "568786");
assert.equal(accepted.parsed?.category, "Legal");
assert.equal(accepted.parsed?.subcategory, "Conferral");
assert.equal(accepted.parsed?.authorName, "Allison");
assert.notEqual(accepted.kind, "incoming_coparent");

const minor = classifyCivilCommunicatorNotice({
  ...ACCEPTED_MINOR_REVISION,
  confirmedSenders: [],
});
assert.equal(minor.kind, "accepted");
assert.equal(minor.parsed?.minorRevision, true);
assert.deepEqual(minor.parsed?.reviewCodes, ["Minor Revision"]);
assert.equal(minor.parsed?.conversationId, "80589046635");
assert.equal(minor.commId, null);
assert.notEqual(minor.parsed?.conversationId, minor.commId);
assert.match(minor.parsed?.forwardedWording ?? "", /CMAS testing window/);
assert.match(minor.parsed?.forwardedWording ?? "", /Thursday still works/);
assert.match(minor.parsed?.reviewComment ?? "", /testing schedule/);

const rejected = classifyCivilCommunicatorNotice({
  ...REJECTED_WITH_COMMENT_IDS,
  confirmedSenders: [],
});
assert.equal(rejected.kind, "rejected");
assert.equal(rejected.commId, "625900");
assert.notEqual(rejected.commId, "111111");
assert.notEqual(rejected.commId, "222222");
assert.equal(rejected.parsed?.forwarded, false);
assert.equal(rejected.parsed?.forwardedWording, null);
assert.deepEqual(rejected.parsed?.reviewCodes, ["Passive Aggressive", "Repetitive"]);
assert.match(rejected.parsed?.reviewComment ?? "", /111111/);

const revised = classifyCivilCommunicatorNotice({
  ...REVISED_WITH_CODES,
  confirmedSenders: [],
});
assert.equal(revised.kind, "revised");
assert.equal(revised.commId, "568900");
assert.equal(revised.parsed?.reviewCodes.includes("Future Unknown Code"), true);
assert.equal(revised.parsed?.reviewCodes.length, 7);
assert.match(revised.parsed?.forwardedWording ?? "", /Friday pickup time/);
assert.match(revised.parsed?.forwardedWording ?? "", /propose another time/);
assert.match(revised.parsed?.reviewComment ?? "", /333333/);

assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "response@cc-messaging.com",
    subject: "Something else",
    body: "Unlabeled notice",
    confirmedSenders: [],
  }).kind,
  "unknown"
);
assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "other@example.com",
    subject: "Expenses",
    body: INCOMING_EXPENSES.text,
    confirmedSenders: senders,
  }).matched,
  false
);
assert.equal(extractCivilCommunicatorCommId(REJECTED_WITH_COMMENT_IDS.text), "625900");
assert.equal(extractCivilCommunicatorCommId("No identifier here"), null);

const htmlReview = classifyCivilCommunicatorNotice({
  ...ACCEPTED_MINOR_REVISION_HTML,
  confirmedSenders: [],
});
assert.equal(htmlReview.kind, "accepted");
assert.equal(htmlReview.parsed?.minorRevision, true);
assert.equal(htmlReview.parsed?.conversationId, "80589046635");
assert.equal(htmlReview.commId, null);
assert.match(htmlReview.parsed?.forwardedWording ?? "", /Thursday still works/);

const mimeIncoming = parseRfc822(`From: Civil Communicator <response@cc-messaging.com>
To: parent@example.com
Subject: Expenses
Message-ID: <incoming-625818@cc>
MIME-Version: 1.0
Content-Type: text/html; charset=UTF-8

${INCOMING_EXPENSES_HTML.html}`);
const mimeClassified = classifyCivilCommunicatorNotice({
  fromEmail: "response@cc-messaging.com",
  subject: mimeIncoming.subject,
  body: mimeIncoming.text,
  html: mimeIncoming.html,
  confirmedSenders: [],
});
assert.equal(mimeClassified.kind, "incoming_coparent");
assert.equal(mimeClassified.commId, "625818");
assert.equal(mimeClassified.parsed?.authorName, "Kevin");
assert.notEqual(mimeClassified.parsed?.authorName, "response@cc-messaging.com");

assert.deepEqual(civilCommunicatorMatchDecision("625900", ["msg-1"]), {
  matchedMessageId: "msg-1",
  ambiguous: false,
});
assert.equal(civilCommunicatorMatchDecision("625900", []).ambiguous, true);
assert.equal(civilCommunicatorMatchDecision("625900", ["msg-1", "msg-2"]).matchedMessageId, null);
assert.equal(civilCommunicatorMatchDecision(null, ["msg-1"]).ambiguous, true);
assert.deepEqual(
  civilCommunicatorAuthorIds("Kevin", [
    { user_id: "user-kevin", display_name: "Kevin Parent" },
    { user_id: "user-allison", display_name: "Allison Spink" },
  ]),
  ["user-kevin"]
);
assert.deepEqual(
  civilCommunicatorAuthorIds("Kevin", [
    { user_id: "user-kevin", display_name: "Kevin Parent" },
    { user_id: "user-kevin-2", display_name: "Kevin Other" },
  ]),
  ["user-kevin", "user-kevin-2"]
);

assert.notEqual(incoming.parsed?.communicationBody, INCOMING_EXPENSES.text);
assert.equal(rejected.parsed?.forwardedWording, null);
assert.notEqual(minor.parsed?.forwardedWording, ACCEPTED_MINOR_REVISION.text);
assert.equal(
  classifyCivilCommunicatorNotice({ ...INCOMING_EXPENSES, confirmedSenders: [] }).commId,
  incoming.commId
);

const note = civilCommunicatorReviewNote({
  kind: "revised",
  parsed: revised.parsed,
  submittedWording: "You always ignore pickup.",
});
assert.match(note, /Review action: Revised/);
assert.match(note, /Future Unknown Code/);
assert.match(note, /external review data/);
assert.match(note, /Submitted wording/);
assert.match(note, /Forwarded wording differs/);

const rejectedNote = civilCommunicatorReviewNote({
  kind: "rejected",
  parsed: rejected.parsed,
});
assert.match(rejectedNote, /not forwarded/);
assert.match(rejectedNote, /not received by the co-parent/);

const reply = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "parent@gmail.com",
  gmailAddress: "parent@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "I can do 5.",
  hasAttachments: false,
  isReply: true,
  capturedReplyMessageId: "<notice@cc>",
  subject: "Re: Pickup",
  observedSubcategories: [],
});
assert.equal(reply.action, "send");
if (reply.action === "send") assert.equal(reply.routingEmail, CIVIL_COMMUNICATOR_REPLY_EMAIL);

const tooLong = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "parent@gmail.com",
  gmailAddress: "parent@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "x".repeat(1001),
  hasAttachments: false,
  isReply: true,
  capturedReplyMessageId: "<notice@cc>",
  subject: "Re: Pickup",
  observedSubcategories: [],
});
assert.equal(tooLong.action, "manual");

const attachment = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "parent@gmail.com",
  gmailAddress: "parent@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "See attached.",
  hasAttachments: true,
  isReply: true,
  capturedReplyMessageId: "<notice@cc>",
  subject: "Re: Pickup",
  observedSubcategories: [],
});
assert.equal(attachment.action, "manual");

const newMessage = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "parent@gmail.com",
  gmailAddress: "parent@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "Can we change pickup?",
  hasAttachments: false,
  isReply: false,
  capturedReplyMessageId: null,
  subject: "Schedule change",
  observedSubcategories: [],
});
assert.equal(newMessage.action, "manual");

const observedNew = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "parent@gmail.com",
  gmailAddress: "parent@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "I purchased the supplies.",
  hasAttachments: false,
  isReply: false,
  capturedReplyMessageId: null,
  subject: "Expenses",
  observedSubcategories: ["Expenses", "Conferral"],
});
assert.equal(observedNew.action, "send");

const wrongIdentity = civilCommunicatorOutboundDecision({
  platform: "civil_communicator",
  registeredEmail: "registered@example.com",
  gmailAddress: "other@gmail.com",
  replyAddress: CIVIL_COMMUNICATOR_REPLY_EMAIL,
  body: "Hello",
  hasAttachments: false,
  isReply: true,
  capturedReplyMessageId: "<notice@cc>",
  subject: "Re: Pickup",
  observedSubcategories: [],
});
assert.equal(wrongIdentity.action, "block");

console.log("civil communicator tests passed");
