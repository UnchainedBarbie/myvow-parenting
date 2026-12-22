import assert from "node:assert/strict";
import { classifyCivilCommunicatorNotice, extractCivilCommunicatorCommId } from "@/lib/civil-communicator/classify";
import { civilCommunicatorOutboundDecision } from "@/lib/civil-communicator/outbound";
import { CIVIL_COMMUNICATOR_REPLY_EMAIL } from "@/lib/civil-communicator/official";

const senders = ["notice@cc-messaging.example"];

assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "notice@cc-messaging.example",
    subject: "New Communication",
    body: "Pickup is at 5.",
    confirmedSenders: senders,
  }).kind,
  "incoming_coparent"
);
assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "notice@cc-messaging.example",
    subject: "Confidential communication",
    body: "Log in to view this message.",
    confirmedSenders: senders,
  }).kind,
  "confidential"
);
assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "notice@cc-messaging.example",
    subject: "Review Action Report: Rejected",
    confirmedSenders: senders,
  }).status,
  "rejected"
);
assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "notice@cc-messaging.example",
    subject: "Something else",
    body: "Unlabeled notice",
    confirmedSenders: senders,
  }).kind,
  "unknown"
);
assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "other@example.com",
    subject: "New Communication",
    confirmedSenders: senders,
  }).matched,
  false
);
assert.equal(extractCivilCommunicatorCommId("Re: Comm ID: AB-1234"), "AB-1234");
assert.equal(extractCivilCommunicatorCommId("No identifier here"), null);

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
