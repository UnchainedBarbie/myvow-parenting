/**
 * Run with: npx tsx lib/cases/coparent-email.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { saveOrdinaryCoparentEmail } from "@/lib/cases/coparent-email";
import { holdScheduledSendsForRecipientChange, confirmHeldScheduledSends } from "@/lib/communication/scheduled-sends";
import { HISTORICAL_SEND_BLOCK, loadConversationSendGuard } from "@/lib/messages/historical-recipient";
import { resolveReplyRecipient } from "@/lib/messages/reply-recipient";

const CASE = "case-1";
const ALLISON = "user-allison";
const FORMER = "user-former";

function db() {
  const database = new FakeDb();
  database.seed("case_members", [
    {
      id: "m-allison",
      case_id: CASE,
      user_id: ALLISON,
      role: "parent",
      display_name: "Allison",
      external_email: "allison.spink@gmail.com",
      membership_status: "active",
    },
    {
      id: "m-kevin",
      case_id: CASE,
      user_id: null,
      role: "parent",
      display_name: "Kevin",
      first_name: "Kevin",
      last_name: "Walker",
      external_email: null,
      civil_communicator_author_name: "Kevin",
      participation_kind: "external",
      membership_status: "active",
    },
  ]);
  database.seed("case_member_emails", [
    { case_id: CASE, case_member_id: "m-allison", email: "allison.spink@gmail.com", is_reply: true },
  ]);
  database.seed("civil_communicator_senders", [
    { case_id: CASE, email: "response@cc-messaging.com" },
    { case_id: CASE, email: "no-reply@cc-messaging.com" },
  ]);
  database.seed("scheduled_outgoing_sends", [
    {
      id: "send-old",
      user_id: ALLISON,
      case_id: CASE,
      recipient_email: "old@example.com",
      communication_platform: "ordinary_email",
      status: "scheduled",
    },
    {
      id: "send-civil",
      user_id: ALLISON,
      case_id: CASE,
      recipient_email: "response@cc-messaging.com",
      communication_platform: "civil_communicator",
      status: "scheduled",
    },
  ]);
  database.seed("conversations", [
    { id: "conv-old", case_id: CASE, coparent_email: "allison@theholisticaccountant.com" },
  ]);
  database.seed("messages", [
    {
      id: "msg-old",
      case_id: CASE,
      conversation_id: "conv-old",
      direction: "incoming",
      sender_id: FORMER,
      sender_external_email: "allison@theholisticaccountant.com",
    },
  ]);
  database.seed("communication_notification_preferences", [
    { user_id: ALLISON, case_id: CASE, communication_platform: "ordinary_email" },
  ]);
  return database;
}

async function main() {
  const unconfirmed = await saveOrdinaryCoparentEmail(db() as never, {
    caseId: CASE,
    viewerId: ALLISON,
    email: "allison@theholisticaccountant.com",
    confirm: false,
  });
  assert.equal(unconfirmed.ok, false);

  const database = db();
  const saved = await saveOrdinaryCoparentEmail(database as never, {
    caseId: CASE,
    viewerId: ALLISON,
    email: "allison@theholisticaccountant.com",
    confirm: true,
  });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.email, "allison@theholisticaccountant.com");
  const kevin = database.table("case_members").find((row) => row.id === "m-kevin");
  assert.equal(kevin?.display_name, "Kevin");
  assert.equal(kevin?.external_email, "allison@theholisticaccountant.com");
  assert.equal(kevin?.civil_communicator_author_name, "Kevin");
  assert.equal(
    database.table("case_member_emails").some((row) => row.email === "allison@theholisticaccountant.com" && row.case_member_id === "m-kevin"),
    true
  );
  assert.equal(database.table("civil_communicator_senders").length, 2);
  assert.equal(database.table("messages")[0]?.sender_id, FORMER);
  assert.equal(database.table("conversations")[0]?.coparent_email, "allison@theholisticaccountant.com");

  const held = await holdScheduledSendsForRecipientChange(database as never, {
    userId: ALLISON,
    caseId: CASE,
    previousEmail: saved.previousEmail,
    nextEmail: saved.email,
  });
  assert.equal(held, 1);
  assert.equal(database.table("scheduled_outgoing_sends").find((row) => row.id === "send-old")?.status, "held");
  assert.equal(database.table("scheduled_outgoing_sends").find((row) => row.id === "send-old")?.hold_reason, "recipient_changed");
  assert.equal(database.table("scheduled_outgoing_sends").find((row) => row.id === "send-civil")?.status, "scheduled");
  await confirmHeldScheduledSends(database as never, ALLISON);
  assert.equal(database.table("scheduled_outgoing_sends").find((row) => row.id === "send-old")?.status, "held");

  const historical = await loadConversationSendGuard(database as never, {
    caseId: CASE,
    senderId: ALLISON,
    conversationId: "conv-old",
  });
  assert.equal(historical.blocked, true);
  assert.equal(historical.reason, HISTORICAL_SEND_BLOCK);
  assert.equal(historical.recipientEmail, "allison@theholisticaccountant.com");

  const routed = await resolveReplyRecipient(database as never, {
    caseId: CASE,
    senderId: ALLISON,
  });
  assert.equal("email" in routed ? routed.email : routed.error, "allison@theholisticaccountant.com");

  const oldThread = await resolveReplyRecipient(database as never, {
    caseId: CASE,
    senderId: ALLISON,
    conversationId: "conv-old",
  });
  assert.equal("error" in oldThread, true);

  const removed = await saveOrdinaryCoparentEmail(database as never, {
    caseId: CASE,
    viewerId: ALLISON,
    email: null,
    confirm: true,
  });
  assert.equal(removed.ok, true);
  const kevinAfter = database.table("case_members").find((row) => row.id === "m-kevin");
  assert.equal(kevinAfter?.display_name, "Kevin");
  assert.equal(kevinAfter?.external_email, null);
  assert.equal(
    database.table("case_member_emails").some((row) => row.case_member_id === "m-kevin"),
    false
  );
  assert.equal(database.table("civil_communicator_senders").length, 2);
  assert.equal(database.table("messages")[0]?.sender_id, FORMER);

  const channels = readFileSync(resolve("components/settings/communication-channels.tsx"), "utf8");
  assert.match(channels, /Co-parent email/);
  assert.match(channels, /actionLabel=\{coparentEmail \? "Edit" : "Add"\}/);
  assert.match(channels, /confirm: true/);
  assert.doesNotMatch(channels, /allison@theholisticaccountant\.com/);
  assert.doesNotMatch(channels, /history_id/);

  console.log("coparent email tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
