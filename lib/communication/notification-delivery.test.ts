/**
 * Run with: npx tsx lib/communication/notification-delivery.test.ts
 * Uses the incoming announcement path. Does not send live email.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { announceIncomingMessage } from "@/lib/messages/deliver-parent-message";
import { releaseDueNotifications } from "@/lib/communication/notification-hold";
import {
  communicationHoursFromSettings,
  communicationHoursWindowLabel,
  isWithinCommunicationHours,
} from "@/lib/communication/hours";

const CASE = "case-1";
const USER = "user-parent";
const CONVERSATION = "conv-1";
const MESSAGE = "msg-1";
const BEFORE_START = new Date("2026-12-24T22:35:40.000Z"); // 3:35 PM America/Denver
const WINDOW_START = new Date("2026-12-24T23:01:00.000Z"); // 4:01 PM America/Denver

function household(start: string, end: string): FakeDb {
  const db = new FakeDb();
  db.seed("users", [{ id: USER, email: "parent@example.com", timezone: "America/Denver" }]);
  db.seed("user_settings", [
    {
      user_id: USER,
      delivery_window_enabled: true,
      delivery_start_time: start,
      delivery_end_time: end,
    },
  ]);
  db.seed("conversations", [{ id: CONVERSATION, case_id: CASE, subject: "testing comm time again" }]);
  db.seed("messages", [
    {
      id: MESSAGE,
      case_id: CASE,
      conversation_id: CONVERSATION,
      original_content: "testing comm time again",
      direction: "incoming",
    },
  ]);
  db.seed("case_members", [
    { id: "m1", case_id: CASE, user_id: USER, role: "parent", membership_status: "active" },
  ]);
  return db;
}

async function announce(db: FakeDb, now: Date) {
  return announceIncomingMessage(db as never, {
    caseId: CASE,
    conversationId: CONVERSATION,
    messageId: MESSAGE,
    recipientUserId: USER,
    senderName: "Co-parent",
    emailNotice: true,
    now,
    readMessage: async () => undefined,
  });
}

async function main() {
  delete process.env.POSTMARK_SERVER_TOKEN;

  const overnight = communicationHoursFromSettings(
    { delivery_window_enabled: true, delivery_start_time: "16:01:00", delivery_end_time: "15:50:00" },
    "America/Denver"
  );
  assert.equal(isWithinCommunicationHours(BEFORE_START, overnight), true);
  assert.match(
    communicationHoursWindowLabel("16:01:00", "15:50:00") ?? "",
    /4:01 PM until 3:50 PM the next day/
  );

  {
    const db = household("16:01:00", "15:50:00");
    await announce(db, BEFORE_START);
    const notice = db.table("parent_notifications")[0];
    assert.equal(notice?.hold_reason, null);
    assert.equal(notice?.deferred_until, null);
    assert.equal(notice?.email_pending, false);
    assert.equal(db.table("messages").length, 1);
  }

  {
    const db = household("16:01:00", "20:00:00");
    const announced = await announce(db, BEFORE_START);
    assert.equal(announced.notified, true);
    const notice = db.table("parent_notifications")[0];
    assert.equal(notice?.hold_reason, "communication_hours");
    assert.equal(notice?.email_pending, true);
    assert.equal(notice?.deferred_until, WINDOW_START.toISOString());
    assert.equal(db.table("messages")[0]?.original_content, "testing comm time again");

    const releasedEarly = await releaseDueNotifications(db as never, new Date(WINDOW_START.getTime() - 60_000));
    assert.equal(releasedEarly, 0);
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");
    assert.equal(db.table("parent_notifications")[0]?.email_pending, true);

    const released = await releaseDueNotifications(db as never, WINDOW_START);
    assert.equal(released, 1);
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, null);
    assert.equal(db.table("parent_notifications")[0]?.deferred_until, null);
    assert.equal(db.table("parent_notifications")[0]?.email_pending, false);
  }

  const sync = readFileSync(resolve("lib/gmail/sync.ts"), "utf8");
  const manual = readFileSync(resolve("app/api/gmail/sync/route.ts"), "utf8");
  const cron = readFileSync(resolve("lib/gmail/background-sync.ts"), "utf8");
  assert.match(sync, /announceIncomingMessage/);
  assert.match(manual, /syncGmailConnectionLocked/);
  assert.match(cron, /syncGmailConnectionLocked/);
  const prefs = readFileSync(resolve("components/settings/communication-preferences.tsx"), "utf8");
  assert.match(prefs, /communicationHoursWindowLabel/);

  console.log("notification delivery tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
