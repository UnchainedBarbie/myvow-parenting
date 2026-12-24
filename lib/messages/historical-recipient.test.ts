import assert from "node:assert/strict";
import { FakeDb } from "@/lib/messages/fake-admin";
import {
  HISTORICAL_SEND_BLOCK,
  REPLACED_RECIPIENT_BLOCK,
  decideHistoricalRecipient,
  loadConversationSendGuard,
} from "@/lib/messages/historical-recipient";
import { prepareOutgoingProposals } from "@/lib/messages/reply-recipient";
import { isSendableMessageProposal } from "@/lib/messages/proposal-send";
import { deliverParentMessage } from "@/lib/messages/deliver-parent-message";

const CASE = "case-1";
const ALLISON = "user-allison";

const members = [
  {
    id: "m-allison",
    user_id: ALLISON,
    role: "parent",
    display_name: "Allison",
    membership_status: "active",
  },
  {
    id: "m-old",
    user_id: null,
    role: "parent",
    display_name: "CoParent Test",
    external_email: "coparent.test@example.com",
    civil_communicator_author_name: "CoParent Test",
    membership_status: "replaced",
  },
  {
    id: "m-kevin",
    user_id: null,
    role: "parent",
    display_name: "Kevin",
    external_email: "kevin@example.com",
    civil_communicator_author_name: "Kevin",
    membership_status: "active",
  },
];

{
  const decision = decideHistoricalRecipient({
    senderId: ALLISON,
    members,
    conversationEmail: "coparent.test@example.com",
    incoming: [{ senderEmail: "coparent.test@example.com", authorName: "CoParent Test" }],
  });
  assert.equal(decision.historical, true);
  assert.equal(decision.blocked, true);
  assert.equal(decision.recipientName, "CoParent Test");
  assert.equal(decision.recipientEmail, "coparent.test@example.com");
  assert.equal(decision.reason, HISTORICAL_SEND_BLOCK);
}

{
  const decision = decideHistoricalRecipient({
    senderId: ALLISON,
    members,
    incoming: [{ senderEmail: "response@cc-messaging.com", authorName: "Kevin" }],
  });
  assert.equal(decision.historical, false);
  assert.equal(decision.blocked, false);
}

{
  const decision = decideHistoricalRecipient({
    senderId: ALLISON,
    members,
    incoming: [{ senderEmail: "response@cc-messaging.com", authorName: "CoParent Test" }],
  });
  assert.equal(decision.historical, true);
  assert.equal(decision.recipientName, "CoParent Test");
}

async function main() {
  const db = new FakeDb();
  db.seed("cases", [{ id: CASE, ingest_email: "case-1@ingest.example.com" }]);
  db.seed("case_members", members.map((row) => ({ ...row, case_id: CASE })));
  db.seed("users", [{ id: ALLISON, email: "allison@example.com", full_name: "Allison" }]);
  db.seed("communication_notification_preferences", [
    {
      user_id: ALLISON,
      case_id: CASE,
      communication_platform: "civil_communicator",
      registered_communication_email: "allison.gmail@example.com",
    },
  ]);
  db.seed("gmail_connections", [
    {
      id: "g1",
      user_id: ALLISON,
      case_id: CASE,
      gmail_address: "allison.gmail@example.com",
      encrypted_refresh_token: "enc",
      scopes: ["https://www.googleapis.com/auth/gmail.send"],
      status: "connected",
    },
  ]);
  db.seed("conversations", [
    { id: "conv-old", case_id: CASE, coparent_email: "coparent.test@example.com", subject: "Pickup" },
    { id: "conv-kevin", case_id: CASE, coparent_email: "kevin@example.com", subject: "Schedule" },
  ]);
  db.seed("messages", [
    {
      id: "msg-old",
      case_id: CASE,
      conversation_id: "conv-old",
      direction: "incoming",
      sender_external_email: "coparent.test@example.com",
      original_content: "Can you pick up Friday?",
    },
    {
      id: "msg-kevin",
      case_id: CASE,
      conversation_id: "conv-kevin",
      direction: "incoming",
      sender_external_email: "kevin@example.com",
      original_content: "Can you confirm Saturday?",
    },
  ]);

  const historical = await loadConversationSendGuard(db as never, {
    caseId: CASE,
    senderId: ALLISON,
    conversationId: "conv-old",
  });
  assert.equal(historical.blocked, true);
  assert.equal(historical.recipientName, "CoParent Test");

  const preparedHistorical = await prepareOutgoingProposals(db as never, {
    caseId: CASE,
    senderId: ALLISON,
    conversationId: "conv-old",
    proposals: [{ type: "reply_coparent", draft: "Friday works.", recipient_email: null }],
  });
  assert.equal(preparedHistorical[0]?.recipient_name, "CoParent Test");
  assert.equal(preparedHistorical[0]?.recipient_email, "coparent.test@example.com");
  assert.equal(preparedHistorical[0]?.channel_error, HISTORICAL_SEND_BLOCK);
  assert.equal(preparedHistorical[0]?.routing_email ?? null, null);
  assert.notEqual(preparedHistorical[0]?.communication_platform, "civil_communicator");
  assert.equal(isSendableMessageProposal(preparedHistorical[0]), false);
  assert.equal(db.table("messages").filter((row) => row.direction === "outgoing").length, 0);

  const preparedCurrent = await prepareOutgoingProposals(db as never, {
    caseId: CASE,
    senderId: ALLISON,
    conversationId: "conv-kevin",
    proposals: [{ type: "reply_coparent", draft: "Saturday works.", recipient_email: null }],
  });
  assert.equal(preparedCurrent[0]?.recipient_name, "Kevin");
  assert.equal(preparedCurrent[0]?.communication_platform, "civil_communicator");
  assert.equal((preparedCurrent[0]?.channel_error ?? "").includes("previous co-parent"), false);

  const blockedSend = await deliverParentMessage(db as never, {
    caseId: CASE,
    senderId: ALLISON,
    body: "Friday works.",
    recipientEmail: "coparent.test@example.com",
    conversationId: "conv-old",
    transmit: async () => {
      throw new Error("historical send must not transmit");
    },
  });
  assert.equal(blockedSend.ok, false);
  if (!blockedSend.ok) assert.match(blockedSend.message, /previous co-parent|replaced or inactive/i);

  const blockedRecipient = await loadConversationSendGuard(db as never, {
    caseId: CASE,
    senderId: ALLISON,
    recipientEmail: "coparent.test@example.com",
  });
  assert.equal(blockedRecipient.blocked, true);
  assert.equal(blockedRecipient.reason, REPLACED_RECIPIENT_BLOCK);

  console.log("historical recipient tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
