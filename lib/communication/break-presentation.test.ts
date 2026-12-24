/**
 * Run with: npx tsx lib/communication/break-presentation.test.ts
 * Presentation only. Does not send mail or change stored messages.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { endCoolOffEarly } from "@/lib/communication/cool-off";
import {
  conversationIsHeld,
  loadBreakHold,
  messageIsHeld,
  quietHeldConversation,
  sessionIsHeld,
  wantsHeldCommunications,
} from "@/lib/communication/break-presentation";
import { classifyCommunication } from "@/lib/reports/communication-record";
import { latestThreadPreview } from "@/lib/messages/thread-preview";

const USER = "parent-1";
const OTHER = "parent-2";
const CASE = "case-1";
const START = "2026-12-24T22:00:00.000Z";
const END = "2026-12-25T02:00:00.000Z";
const DURING = new Date("2026-12-24T23:00:00.000Z");

function household(active: boolean, endsAt = END): FakeDb {
  const db = new FakeDb();
  db.seed("case_members", [{ case_id: CASE, user_id: USER }]);
  db.seed("cool_off", [
    {
      id: "break-1",
      user_id: USER,
      is_active: active,
      starts_at: START,
      ends_at: endsAt,
    },
  ]);
  db.seed("messages", [
    {
      id: "before",
      case_id: CASE,
      conversation_id: "conv-old",
      sender_id: OTHER,
      direction: "incoming",
      original_content: "Earlier note",
      created_at: "2026-12-24T21:00:00.000Z",
      read_at: null,
    },
    {
      id: "routine",
      case_id: CASE,
      conversation_id: "conv-new",
      sender_id: OTHER,
      direction: "incoming",
      original_content: "Pickup is at 4.",
      created_at: "2026-12-24T22:30:00.000Z",
      read_at: null,
    },
    {
      id: "urgent",
      case_id: CASE,
      conversation_id: "conv-urgent",
      sender_id: OTHER,
      direction: "incoming",
      original_content: "This is urgent, the hospital called.",
      created_at: "2026-12-24T22:40:00.000Z",
      read_at: null,
    },
  ]);
  db.seed("sage_sessions", [
    { id: "private-1", user_id: USER, conversation_id: null, title: "Thinking" },
    { id: "chat-new", user_id: USER, conversation_id: "conv-new", title: "Pickup" },
    { id: "chat-urgent", user_id: USER, conversation_id: "conv-urgent", title: "Hospital" },
    { id: "chat-old", user_id: USER, conversation_id: "conv-old", title: "Earlier" },
  ]);
  return db;
}

async function main() {
  assert.equal(wantsHeldCommunications("1"), true);
  assert.equal(wantsHeldCommunications(null), false);

  const idle = await loadBreakHold(household(false) as never, USER, DURING);
  assert.equal(idle.active, false);
  assert.equal(conversationIsHeld(idle, "conv-new"), false);

  const db = household(true);
  const hold = await loadBreakHold(db as never, USER, DURING);
  assert.equal(hold.active, true);
  assert.equal(conversationIsHeld(hold, "conv-new"), true);
  assert.equal(messageIsHeld(hold, "routine"), true);
  assert.equal(conversationIsHeld(hold, "conv-urgent"), false);
  assert.equal(messageIsHeld(hold, "urgent"), false);
  assert.equal(conversationIsHeld(hold, "conv-old"), false);
  assert.equal(sessionIsHeld(hold, { conversation_id: null }), false);
  assert.equal(sessionIsHeld(hold, { conversation_id: "conv-new" }), true);
  assert.equal(sessionIsHeld(hold, { conversation_id: "conv-urgent" }), false);

  const quiet = quietHeldConversation(
    {
      id: "conv-new",
      created_at: "2026-12-24T20:00:00.000Z",
      last_message_preview: "Pickup is at 4.",
      last_message_created_at: "2026-12-24T22:30:00.000Z",
      unread_count: 1,
      updated_at: "2026-12-24T22:30:00.000Z",
    },
    hold,
    [
      {
        id: "older",
        created_at: "2026-12-24T20:10:00.000Z",
        direction: "outgoing",
        read_at: "2026-12-24T20:11:00.000Z",
        original_content: "See you then.",
      },
      {
        id: "routine",
        created_at: "2026-12-24T22:30:00.000Z",
        direction: "incoming",
        read_at: null,
        original_content: "Pickup is at 4.",
      },
    ],
    latestThreadPreview
  );
  assert.equal(quiet.last_message_preview, "See you then.");
  assert.equal(quiet.unread_count, 0);
  assert.equal(quiet.updated_at, "2026-12-24T20:10:00.000Z");

  assert.equal(db.table("messages").length, 3);
  assert.equal(db.table("messages").find((row) => row.id === "routine")?.read_at, null);
  assert.equal(
    classifyCommunication({
      status: "delivered",
      deliveryStatus: "received",
      deliveredAt: "2026-12-24T22:30:00.000Z",
      senderIsParent: true,
      selfForward: false,
      sageOrJournal: false,
      direction: "incoming",
    }).include,
    true
  );

  await endCoolOffEarly(db as never, USER, DURING);
  const afterEarly = await loadBreakHold(db as never, USER, DURING);
  assert.equal(afterEarly.active, false);
  assert.equal(conversationIsHeld(afterEarly, "conv-new"), false);

  const expired = await loadBreakHold(household(true, "2026-12-24T22:45:00.000Z") as never, USER, DURING);
  assert.equal(expired.active, false);
  assert.equal(sessionIsHeld(expired, { conversation_id: "conv-new" }), false);

  const sessions = readFileSync(resolve("app/api/sage/sessions/route.ts"), "utf8");
  const inbox = readFileSync(resolve("app/api/sage-inbox/route.ts"), "utf8");
  const openItems = readFileSync(resolve("app/api/open-items/route.ts"), "utf8");
  const conversations = readFileSync(resolve("app/api/messages/conversations/route.ts"), "utf8");
  const sessionById = readFileSync(resolve("app/api/sage/sessions/[id]/route.ts"), "utf8");
  const conversationById = readFileSync(resolve("app/api/messages/conversations/[id]/route.ts"), "utf8");
  const ingest = readFileSync(resolve("lib/messages/ingest-message.ts"), "utf8");
  const sage = readFileSync(resolve("lib/sage/process-inbox-item.ts"), "utf8");
  const record = readFileSync(resolve("lib/reports/communication-record.ts"), "utf8");
  const release = readFileSync(resolve("app/api/messages/cool-off/release/route.ts"), "utf8");
  assert.match(sessions, /include_held/);
  assert.match(sessions, /sessionIsHeld/);
  assert.match(inbox, /messageIsHeld/);
  assert.match(openItems, /messageIsHeld/);
  assert.match(conversations, /quietHeldConversation/);
  assert.doesNotMatch(sessionById, /sessionIsHeld|loadBreakHold/);
  assert.doesNotMatch(conversationById, /quietHeldConversation|loadBreakHold/);
  assert.doesNotMatch(ingest, /deliveryStatus = "buffered"/);
  assert.doesNotMatch(ingest, /loadBreakHold/);
  assert.match(sage, /ensureConversationSession/);
  assert.match(sage, /sage_journal_messages/);
  assert.doesNotMatch(sage, /loadBreakHold/);
  assert.match(record, /receivedIncoming/);
  assert.doesNotMatch(record, /cool_off|loadBreakHold/);
  assert.match(release, /no longer buffered/);

  console.log("break presentation tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
