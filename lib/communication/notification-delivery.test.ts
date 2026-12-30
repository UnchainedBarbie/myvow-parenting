/**
 * Run with: npx tsx lib/communication/notification-delivery.test.ts
 * Uses the incoming announcement path. Does not send live email.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { announceIncomingMessage } from "@/lib/messages/deliver-parent-message";
import { releaseDueNotifications, releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";
import {
  communicationHoursFromSettings,
  communicationHoursWindowLabel,
  isWithinCommunicationHours,
} from "@/lib/communication/hours";
import {
  readCompleteCommunicationHours,
  saveCommunicationHoursAndRelease,
} from "@/lib/settings/communication-hours-save";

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

  {
    const db = household("16:01:00", "19:50:00");
    const createdAt = new Date("2026-12-24T22:50:36.770Z"); // 3:50 PM America/Denver
    await announce(db, createdAt);
    const notice = db.table("parent_notifications")[0];
    assert.equal(notice?.hold_reason, "communication_hours");
    assert.equal(notice?.email_pending, true);
    assert.equal(notice?.deferred_until, WINDOW_START.toISOString());

    const editedAt = new Date("2026-12-24T22:52:07.266Z"); // 3:52 PM America/Denver
    db.table("user_settings")[0]!.delivery_end_time = "21:00:00";
    const releasedEarly = await releaseDueNotifications(db as never, editedAt);
    assert.equal(releasedEarly, 0);
    const releasedByFinishedWindow = await releaseHeldNotificationsForUser(db as never, USER, editedAt);
    assert.equal(releasedByFinishedWindow, 0);
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");
    assert.equal(db.table("parent_notifications")[0]?.email_pending, true);
    assert.equal(db.table("messages").length, 1);
  }

  {
    const db = household("16:01:00", "19:50:00");
    const createdAt = new Date("2026-12-24T22:50:36.770Z"); // 3:50 PM America/Denver
    const editedAt = new Date("2026-12-24T22:52:07.266Z"); // 3:52 PM America/Denver
    await announce(db, createdAt);
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");
    assert.equal(db.table("parent_notifications")[0]?.email_pending, true);

    const overnightTrap = communicationHoursFromSettings(
      { delivery_window_enabled: true, delivery_start_time: "16:01", delivery_end_time: "16:00" },
      "America/Denver"
    );
    assert.equal(isWithinCommunicationHours(editedAt, overnightTrap), true);
    assert.equal(readCompleteCommunicationHours({ delivery_end_time: "16:00" }).status, "invalid");
    assert.equal(readCompleteCommunicationHours({ delivery_window_enabled: true, delivery_end_time: "16:50" }).status, "invalid");

    const draft = { enabled: true, start: "16:01", end: "19:50" };
    for (const end of ["16:50", "16:00", "21:00"]) {
      draft.end = end;
      assert.equal(db.table("user_settings")[0]?.delivery_end_time, "19:50:00");
      const releasedWhileEditing = await releaseHeldNotificationsForUser(db as never, USER, editedAt);
      assert.equal(releasedWhileEditing, 0);
      assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");
      assert.equal(db.table("parent_notifications")[0]?.email_pending, true);
    }

    draft.end = "19:50";
    assert.equal(db.table("user_settings")[0]?.delivery_start_time, "16:01:00");
    assert.equal(db.table("user_settings")[0]?.delivery_end_time, "19:50:00");
    const releasedAfterDiscard = await releaseHeldNotificationsForUser(db as never, USER, editedAt);
    assert.equal(releasedAfterDiscard, 0);
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");

    db.failUpdates.user_settings = 1;
    const failed = await saveCommunicationHoursAndRelease(
      db as never,
      USER,
      { delivery_window_enabled: true, delivery_start_time: "16:01", delivery_end_time: "21:00" },
      editedAt
    );
    assert.equal(failed.error, "temporary database error");
    assert.equal(failed.released, 0);
    assert.equal(db.table("user_settings")[0]?.delivery_end_time, "19:50:00");
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");
    assert.equal(db.table("parent_notifications")[0]?.email_pending, true);

    const saved = await saveCommunicationHoursAndRelease(
      db as never,
      USER,
      { delivery_window_enabled: true, delivery_start_time: "16:01", delivery_end_time: "21:00" },
      editedAt
    );
    assert.equal(saved.error, undefined);
    assert.equal(saved.released, 0);
    assert.equal(String(db.table("user_settings")[0]?.delivery_start_time).slice(0, 5), "16:01");
    assert.equal(String(db.table("user_settings")[0]?.delivery_end_time).slice(0, 5), "21:00");
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, "communication_hours");
    assert.equal(db.table("parent_notifications")[0]?.email_pending, true);

    const releasedEarly = await releaseDueNotifications(db as never, editedAt);
    assert.equal(releasedEarly, 0);
    const released = await releaseDueNotifications(db as never, WINDOW_START);
    assert.equal(released, 1);
    assert.equal(db.table("parent_notifications")[0]?.hold_reason, null);
    assert.equal(db.table("parent_notifications")[0]?.deferred_until, null);
    assert.equal(db.table("parent_notifications")[0]?.email_pending, false);
    assert.equal(db.table("messages").length, 1);
  }

  const sync = readFileSync(resolve("lib/gmail/sync.ts"), "utf8");
  const manual = readFileSync(resolve("app/api/gmail/sync/route.ts"), "utf8");
  const cron = readFileSync(resolve("lib/gmail/background-sync.ts"), "utf8");
  assert.match(sync, /announceIncomingMessage/);
  assert.match(manual, /syncGmailConnectionLocked/);
  assert.match(cron, /syncGmailConnectionLocked/);
  const prefs = readFileSync(resolve("components/settings/communication-preferences.tsx"), "utf8");
  assert.match(prefs, /communicationHoursDraftLabel/);
  assert.match(prefs, /overnight window/);
  assert.match(prefs, /delivery_window_enabled: draft\.delivery_window_enabled/);
  assert.match(prefs, /delivery_start_time: start/);
  assert.match(prefs, /delivery_end_time: end/);
  assert.doesNotMatch(prefs, /saveUserSetting/);
  const picker = readFileSync(resolve("components/ui/time-input.tsx"), "utf8");
  assert.doesNotMatch(picker, /fetch\(/);
  const userRoute = readFileSync(resolve("app/api/settings/user/route.ts"), "utf8");
  assert.match(userRoute, /readCompleteCommunicationHours/);
  assert.match(userRoute, /releaseHeldNotificationsForUser/);

  console.log("notification delivery tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
