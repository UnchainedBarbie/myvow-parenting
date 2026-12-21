import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { announceIncomingMessage } from "@/lib/messages/deliver-parent-message";
import { incomingNoticeHref, sageChatHref } from "@/lib/messages/incoming-notice";

type Admin = Parameters<typeof announceIncomingMessage>[0];

const CASE = "case-1";
const RECEIVER = "user-receiver";
const CONVERSATION = "conv-1";
const MESSAGE = "msg-1";

function admin(db: FakeDb): Admin {
  return db as unknown as Admin;
}

function rows(db: FakeDb, table: string) {
  return db.table(table);
}

function household(): FakeDb {
  const db = new FakeDb();
  db.seed("conversations", [{ id: CONVERSATION, case_id: CASE, subject: "test email" }]);
  db.seed("messages", [
    {
      id: MESSAGE,
      case_id: CASE,
      conversation_id: CONVERSATION,
      original_content: "Did gmail connect properly?",
      direction: "incoming",
    },
  ]);
  db.seed("evidence_records", [
    { id: "ev-1", case_id: CASE, message_id: MESSAGE, conversation_id: CONVERSATION, source_status: "captured_original" },
  ]);
  db.seed("evidence_sources", [
    {
      id: "src-1",
      evidence_record_id: "ev-1",
      case_id: CASE,
      provider: "gmail",
      provider_message_id: "gmail-1",
      source_status: "captured_original",
    },
  ]);
  db.seed("users", [{ id: RECEIVER, email: "receiver@example.com" }]);
  return db;
}

async function announce(db: FakeDb, readMessage?: Parameters<typeof announceIncomingMessage>[1]["readMessage"]) {
  return announceIncomingMessage(admin(db), {
    caseId: CASE,
    conversationId: CONVERSATION,
    messageId: MESSAGE,
    recipientUserId: RECEIVER,
    senderName: "Co-parent",
    emailNotice: false,
    readMessage:
      readMessage ??
      (async (messageId, _failed, options) => {
        db.seed("sage_journal_messages", [
          {
            user_id: options?.recipientUserId,
            role: "sage",
            source_message_id: messageId,
            content: "Sage briefing",
          },
        ]);
      }),
  });
}

async function main() {
  delete process.env.POSTMARK_SERVER_TOKEN;

  // New incoming communication creates one private Sage chat and one notice.
  {
    const db = household();
    const result = await announce(db, async () => undefined);
    assert.equal(result.createdNotice, true);
    assert.equal(result.startedReading, true);
    assert.equal(rows(db, "sage_sessions").length, 1);
    assert.equal(rows(db, "sage_sessions")[0].user_id, RECEIVER);
    assert.equal(rows(db, "sage_sessions")[0].conversation_id, CONVERSATION);
    assert.equal(rows(db, "sage_journal_messages").length, 1);
    assert.equal(rows(db, "sage_journal_messages")[0].source_message_id, MESSAGE);
    assert.equal(rows(db, "parent_notifications").length, 1);
    assert.equal((sageChatHref(String(rows(db, "sage_sessions")[0].id)) ?? "").startsWith("/sage/"), true);
  }

  // Related incoming communication reuses the existing Sage chat.
  {
    const db = household();
    await announce(db, async () => undefined);
    db.seed("messages", [
      {
        id: "msg-2",
        case_id: CASE,
        conversation_id: CONVERSATION,
        original_content: "Following up on the test email.",
        direction: "incoming",
      },
    ]);
    const second = await announceIncomingMessage(admin(db), {
      caseId: CASE,
      conversationId: CONVERSATION,
      messageId: "msg-2",
      recipientUserId: RECEIVER,
      senderName: "Co-parent",
      emailNotice: false,
      readMessage: async () => undefined,
    });
    assert.equal(second.startedReading, true);
    assert.equal(rows(db, "sage_sessions").length, 1);
    assert.equal(rows(db, "sage_journal_messages").length, 2);
    assert.equal(rows(db, "messages").length, 2);
  }

  // Retrying the same official message does not duplicate the Sage turn or notice.
  {
    const db = household();
    await announce(db);
    const again = await announce(db);
    assert.equal(again.startedReading, false);
    assert.equal(again.createdNotice, false);
    assert.equal(rows(db, "sage_journal_messages").length, 1);
    assert.equal(rows(db, "parent_notifications").length, 1);
    assert.equal(rows(db, "messages").length, 1);
  }

  // Deleting the private chat keeps the official message and evidence.
  {
    const db = household();
    await announce(db, async () => undefined);
    const sessionId = String(rows(db, "sage_sessions")[0].id);
    db.tables.sage_journal_messages = rows(db, "sage_journal_messages").filter((row) => row.session_id !== sessionId);
    db.tables.sage_sessions = [];
    assert.equal(rows(db, "messages").length, 1);
    assert.equal(rows(db, "evidence_records").length, 1);
    assert.equal(rows(db, "evidence_sources").length, 1);
    assert.equal(rows(db, "sage_sessions").length, 0);
  }

  // A later incoming communication can recreate the working chat.
  {
    const db = household();
    await announce(db, async () => undefined);
    db.tables.sage_journal_messages = [];
    db.tables.sage_sessions = [];
    db.seed("messages", [
      {
        id: "msg-3",
        case_id: CASE,
        conversation_id: CONVERSATION,
        original_content: "A later authorized message.",
        direction: "incoming",
      },
    ]);
    await announceIncomingMessage(admin(db), {
      caseId: CASE,
      conversationId: CONVERSATION,
      messageId: "msg-3",
      recipientUserId: RECEIVER,
      senderName: "Co-parent",
      emailNotice: false,
      readMessage: async () => undefined,
    });
    assert.equal(rows(db, "sage_sessions").length, 1);
    assert.equal(rows(db, "messages").length, 2);
    assert.equal(rows(db, "evidence_sources").length, 1);
  }

  assert.equal(incomingNoticeHref({ sessionId: "sess-1", conversationId: CONVERSATION }), "/sage/sess-1");

  // Email notices keep duplicate prevention and open the private Sage chat.
  {
    const db = household();
    const first = await announceIncomingMessage(admin(db), {
      caseId: CASE,
      conversationId: CONVERSATION,
      messageId: MESSAGE,
      recipientUserId: RECEIVER,
      senderName: "Co-parent",
      readMessage: async () => undefined,
    });
    assert.equal(first.createdNotice, true);
    assert.equal(rows(db, "parent_notifications").length, 1);
    assert.equal(rows(db, "sage_sessions").length, 1);
    const again = await announceIncomingMessage(admin(db), {
      caseId: CASE,
      conversationId: CONVERSATION,
      messageId: MESSAGE,
      recipientUserId: RECEIVER,
      senderName: "Co-parent",
      readMessage: async () => undefined,
    });
    assert.equal(again.createdNotice, false);
    assert.equal(rows(db, "parent_notifications").length, 1);
  }

  const root = process.cwd();
  const gmail = readFileSync(join(root, "lib/gmail/sync.ts"), "utf8");
  const postmark = readFileSync(join(root, "app/api/ingest/email/route.ts"), "utf8");
  const deliver = readFileSync(join(root, "lib/messages/deliver-parent-message.ts"), "utf8");
  const sessionDelete = readFileSync(join(root, "app/api/sage/sessions/[id]/route.ts"), "utf8");
  assert.match(gmail, /announceIncomingMessage\(/);
  assert.match(gmail, /announceImportedMessage\(/);
  assert.equal(gmail.includes("processInboundMessageForSage("), false);
  assert.match(postmark, /announceIncomingMessage\(/);
  assert.equal(postmark.includes("processInboundMessageForSage("), false);
  assert.match(deliver, /announceIncomingMessage/);
  assert.match(deliver, /incomingEmailNoticeEnabled/);
  assert.match(deliver, /sendNeutralMessageNotice\(\{ to: email, deepLink \}\)/);
  assert.equal(deliver.includes('sendNeutralMessageNotice({ to: email })'), false);
  assert.match(sessionDelete, /Does not touch expenses/);
  assert.equal(sessionDelete.includes('.from("messages")'), false);
  assert.equal(sessionDelete.includes('.from("evidence_'), false);

  console.log("incoming sage chat tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
