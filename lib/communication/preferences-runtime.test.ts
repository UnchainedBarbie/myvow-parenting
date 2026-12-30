/**
 * Run with: npx tsx lib/communication/preferences-runtime.test.ts
 * Does not send live communications or write production data.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import {
  communicationHoursFromSettings,
  isWithinCommunicationHours,
  nextCommunicationWindowStart,
} from "@/lib/communication/hours";
import { noticeHoldForRecipient, releaseDueNotifications } from "@/lib/communication/notification-hold";
import { expireElapsedCoolOffs, loadActiveCoolOff } from "@/lib/communication/cool-off";
import { ordinarySendBlocked } from "@/lib/communication/send-restrictions";
import {
  cancelScheduledSend,
  holdScheduledSendsForBreak,
  normalizeOutboundChannel,
  revalidateScheduledSend,
  scheduleApprovedSend,
} from "@/lib/communication/scheduled-sends";
import { endCoolOffEarly } from "@/lib/communication/cool-off";
import { releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";
import { zonedCivilTimeToUtc } from "@/lib/communication/hours";
import { classifyCommunication } from "@/lib/reports/communication-record";
import { presentMessageForViewer } from "@/lib/messages/parent-message-visibility";
import { looksPotentiallyUrgent } from "@/lib/communication/urgent";

const USER = "parent-1";
const OTHER = "parent-2";
const CASE = "case-1";
const RealDate = Date;

function installTestClock(now: Date): () => void {
  const frozen = now.getTime();
  class TestDate extends RealDate {
    constructor(value?: string | number | Date) {
      super(value === undefined ? frozen : value);
    }
    static now() {
      return frozen;
    }
  }
  globalThis.Date = TestDate as DateConstructor;
  return () => {
    globalThis.Date = RealDate;
  };
}

async function main() {
  const denverMorning = new Date("2026-12-24T16:00:00.000Z"); // 09:00 America/Denver
  const denverNight = new Date("2026-12-25T06:30:00.000Z"); // 23:30 America/Denver
  const hours = communicationHoursFromSettings(
    { delivery_window_enabled: true, delivery_start_time: "08:00", delivery_end_time: "20:00" },
    "America/Denver"
  );
  assert.equal(isWithinCommunicationHours(denverMorning, hours), true);
  assert.equal(isWithinCommunicationHours(denverNight, hours), false);

  const overnight = communicationHoursFromSettings(
    { delivery_window_enabled: true, delivery_start_time: "22:00", delivery_end_time: "06:00" },
    "America/Denver"
  );
  assert.equal(isWithinCommunicationHours(denverNight, overnight), true);
  assert.equal(isWithinCommunicationHours(denverMorning, overnight), false);
  const next = nextCommunicationWindowStart(denverMorning, overnight);
  assert.ok(next.getTime() > denverMorning.getTime());

  const disabled = communicationHoursFromSettings(
    { delivery_window_enabled: false, delivery_start_time: "08:00", delivery_end_time: "20:00" },
    "America/Denver"
  );
  assert.equal(isWithinCommunicationHours(denverNight, disabled), true);

  const dstMorning = new Date("2026-03-08T12:00:00.000Z"); // 06:00 America/Denver after the spring change
  const dstHours = communicationHoursFromSettings(
    { delivery_window_enabled: true, delivery_start_time: "08:00", delivery_end_time: "20:00" },
    "America/Denver"
  );
  assert.equal(isWithinCommunicationHours(dstMorning, dstHours), false);
  const dstStart = nextCommunicationWindowStart(dstMorning, dstHours);
  assert.equal(dstStart.toISOString(), zonedCivilTimeToUtc(2026, 3, 8, 8 * 60, "America/Denver").toISOString());
  assert.equal(normalizeOutboundChannel("Gmail"), "connected_gmail");
  assert.equal(normalizeOutboundChannel("MyVow email"), "existing_ingest");

  const db = new FakeDb();
  db.seed("users", [
    { id: USER, timezone: "America/Denver", email: "parent@example.com" },
    { id: OTHER, timezone: "America/Denver", email: "other@example.com" },
  ]);
  db.seed("user_settings", [
    {
      user_id: USER,
      delivery_window_enabled: true,
      delivery_start_time: "08:00",
      delivery_end_time: "20:00",
      sending_delay_minutes: 15,
    },
  ]);
  db.seed("case_members", [
    { case_id: CASE, user_id: USER, role: "parent", membership_status: "active" },
    { case_id: "case-2", user_id: USER, role: "parent", membership_status: "active" },
  ]);

  const nightHold = await noticeHoldForRecipient(db as never, { userId: USER, now: denverNight });
  assert.equal(nightHold.holdReason, "communication_hours");
  assert.ok(nightHold.deferredUntil);

  const urgentHold = await noticeHoldForRecipient(db as never, {
    userId: USER,
    now: denverNight,
    messageText: "The hospital called about our child.",
  });
  assert.equal(urgentHold.holdReason, null);

  db.seed("cool_off", [
    { id: "c1", user_id: USER, is_active: true, ends_at: "2026-12-25T08:00:00.000Z", starts_at: "2026-12-25T04:00:00.000Z" },
  ]);
  let restoreClock = installTestClock(denverNight);
  try {
    assert.ok(await loadActiveCoolOff(db as never, USER, denverNight));
    assert.ok(await loadActiveCoolOff(db as never, USER));
    const coolHold = await noticeHoldForRecipient(db as never, { userId: USER, now: denverNight });
    assert.equal(coolHold.holdReason, "cool_off");
    assert.equal(await ordinarySendBlocked(db as never, { userId: USER }), "Sending is paused while you take a break. It will be available again when your break ends.");
    assert.equal(await ordinarySendBlocked(db as never, { userId: USER, urgent: true }), null);

    db.seed("structured_pauses", [
      { id: "p1", conversation_id: "conv-1", mode: "user_mutual", created_by: OTHER, ends_at: "2026-12-26T00:00:00.000Z" },
    ]);
    assert.match(
      (await ordinarySendBlocked(db as never, { userId: USER, conversationId: "conv-1", urgent: true })) ?? "",
      /conversation is paused/
    );

    restoreClock();
    restoreClock = installTestClock(new Date("2026-12-25T09:00:00.000Z"));
    assert.equal(await loadActiveCoolOff(db as never, USER), null);
    assert.equal(await ordinarySendBlocked(db as never, { userId: USER }), null);
  } finally {
    restoreClock();
  }

  db.seed("cases", [{ id: CASE, ingest_email: "case-1@ingest.example.com" }]);
  db.seed("communication_notification_preferences", [
    {
      user_id: USER,
      case_id: CASE,
      preferred_outbound_channel: "existing_ingest",
      communication_platform: "ordinary_email",
    },
  ]);
  restoreClock = installTestClock(denverNight);
  try {
    const scheduled = await scheduleApprovedSend(db as never, {
      userId: USER,
      caseId: CASE,
      sageItemId: "item-1",
      proposalIndex: 0,
      approvedText: "Pickup is at 5.",
      recipientEmail: "other@example.com",
      sendingChannel: "MyVow email",
      sendAttemptId: "attempt-1",
      reviewReceipt: null,
      reviewStatus: "unavailable_acknowledged",
      approvalSource: "sage",
      delayMinutes: 15,
    });
    assert.ok(!("error" in scheduled));
    const duplicate = await scheduleApprovedSend(db as never, {
      userId: USER,
      caseId: CASE,
      sageItemId: "item-1",
      proposalIndex: 0,
      approvedText: "Pickup is at 5.",
      recipientEmail: "other@example.com",
      sendingChannel: "MyVow email",
      sendAttemptId: "attempt-1",
      reviewReceipt: null,
      reviewStatus: "unavailable_acknowledged",
      approvalSource: "sage",
      delayMinutes: 15,
    });
    assert.ok(!("error" in duplicate));
    assert.equal(duplicate.id, scheduled.id);
    assert.equal(db.table("scheduled_outgoing_sends").length, 1);
    assert.equal(db.table("scheduled_outgoing_sends")[0]?.approved_text, "Pickup is at 5.");
    assert.equal(await holdScheduledSendsForBreak(db as never, USER), 1);
    assert.equal(db.table("scheduled_outgoing_sends")[0]?.status, "held");
    assert.equal(await cancelScheduledSend(db as never, { userId: USER, sageItemId: "item-1", proposalIndex: 0 }), true);
    assert.equal(db.table("scheduled_outgoing_sends")[0]?.status, "cancelled");
  } finally {
    restoreClock();
  }

  db.tables.cool_off = [];
  db.tables.structured_pauses = [];
  db.seed("case_members", [
    { id: "m1", case_id: CASE, user_id: USER, role: "parent", membership_status: "active", display_name: "Parent" },
    {
      id: "m2",
      case_id: CASE,
      user_id: OTHER,
      role: "parent",
      membership_status: "active",
      display_name: "Other",
      external_email: "other@example.com",
    },
  ]);
  db.seed("conversations", [{ id: "conv-1", case_id: CASE, coparent_email: "other@example.com" }]);
  assert.equal(
    await revalidateScheduledSend(db as never, {
      user_id: USER,
      case_id: CASE,
      conversation_id: "conv-1",
      recipient_email: "other@example.com",
      sending_channel: "existing_ingest",
      communication_platform: "ordinary_email",
    }),
    null
  );

  db.table("communication_notification_preferences")[0]!.preferred_outbound_channel = "connected_gmail";
  assert.match(
    (await revalidateScheduledSend(db as never, {
      user_id: USER,
      case_id: CASE,
      conversation_id: "conv-1",
      recipient_email: "other@example.com",
      sending_channel: "existing_ingest",
      communication_platform: "ordinary_email",
    })) ?? "",
    /sending platform changed/
  );
  db.table("communication_notification_preferences")[0]!.preferred_outbound_channel = "existing_ingest";

  db.seed("gmail_connections", [
    {
      id: "g1",
      user_id: USER,
      case_id: CASE,
      gmail_address: "parent@gmail.example.com",
      encrypted_refresh_token: "enc",
      status: "expired",
    },
  ]);
  db.table("communication_notification_preferences")[0]!.preferred_outbound_channel = "connected_gmail";
  assert.match(
    (await revalidateScheduledSend(db as never, {
      user_id: USER,
      case_id: CASE,
      conversation_id: "conv-1",
      recipient_email: "other@example.com",
      sending_channel: "connected_gmail",
      communication_platform: "ordinary_email",
    })) ?? "",
    /Gmail/
  );
  db.table("communication_notification_preferences")[0]!.preferred_outbound_channel = "existing_ingest";
  db.tables.gmail_connections = [];

  db.table("communication_notification_preferences")[0]!.communication_platform = "civil_communicator";
  assert.match(
    (await revalidateScheduledSend(db as never, {
      user_id: USER,
      case_id: CASE,
      conversation_id: "conv-1",
      recipient_email: "other@example.com",
      sending_channel: "existing_ingest",
      communication_platform: "ordinary_email",
    })) ?? "",
    /communication platform changed/
  );
  db.table("communication_notification_preferences")[0]!.communication_platform = "ordinary_email";

  const replaced = db.table("case_members").find((row) => row.id === "m2");
  if (replaced) replaced.membership_status = "replaced";
  db.seed("case_members", [
    {
      id: "m3",
      case_id: CASE,
      user_id: null,
      role: "parent",
      membership_status: "active",
      display_name: "New co-parent",
      external_email: "new@example.com",
    },
  ]);
  db.seed("messages", [
    {
      id: "msg-old",
      case_id: CASE,
      conversation_id: "conv-1",
      direction: "incoming",
      sender_external_email: "other@example.com",
      original_content: "Can you pick up Friday?",
    },
  ]);
  assert.match(
    (await revalidateScheduledSend(db as never, {
      user_id: USER,
      case_id: CASE,
      conversation_id: "conv-1",
      recipient_email: "other@example.com",
      sending_channel: "existing_ingest",
      communication_platform: "ordinary_email",
    })) ?? "",
    /previous co-parent|replaced|inactive|cannot receive|will not send/i
  );

  db.seed("parent_notifications", [
    {
      id: "n1",
      user_id: USER,
      case_id: CASE,
      deferred_until: "2026-12-25T15:00:00.000Z",
      hold_reason: "communication_hours",
      email_pending: false,
    },
  ]);
  const released = await releaseDueNotifications(db as never, new Date("2026-12-25T16:00:00.000Z"));
  assert.equal(released, 1);
  assert.equal(db.table("parent_notifications")[0]?.hold_reason, null);

  db.seed("cool_off", [
    { id: "c1", user_id: USER, is_active: true, ends_at: "2026-12-25T08:00:00.000Z", starts_at: "2026-12-25T04:00:00.000Z" },
  ]);
  restoreClock = installTestClock(new Date("2026-12-25T09:00:00.000Z"));
  try {
    assert.equal(await loadActiveCoolOff(db as never, USER), null);
    const expired = await expireElapsedCoolOffs(db as never, new Date("2026-12-25T09:00:00.000Z"));
    assert.deepEqual(expired, [USER]);
    assert.equal(db.table("cool_off")[0]?.is_active, false);
    assert.equal(await ordinarySendBlocked(db as never, { userId: USER }), null);
  } finally {
    restoreClock();
  }

  db.seed("cool_off", [
    { id: "c2", user_id: USER, is_active: true, ends_at: "2026-12-26T08:00:00.000Z", starts_at: "2026-12-25T04:00:00.000Z" },
  ]);
  db.seed("parent_notifications", [
    {
      id: "n2",
      user_id: USER,
      case_id: CASE,
      deferred_until: "2026-12-26T08:00:00.000Z",
      hold_reason: "cool_off",
      email_pending: false,
    },
  ]);
  await endCoolOffEarly(db as never, USER, new Date("2026-12-25T10:00:00.000Z"));
  assert.equal(await loadActiveCoolOff(db as never, USER, new Date("2026-12-25T10:00:00.000Z")), null);
  await releaseHeldNotificationsForUser(db as never, USER, new Date("2026-12-25T10:00:00.000Z"));
  assert.equal(
    db.table("parent_notifications").find((row) => row.id === "n2")?.hold_reason,
    "communication_hours"
  );
  db.table("user_settings")[0]!.delivery_window_enabled = false;
  const releasedAfterBreak = await releaseHeldNotificationsForUser(
    db as never,
    USER,
    new Date("2026-12-25T10:00:00.000Z")
  );
  assert.ok(releasedAfterBreak >= 1);
  assert.equal(db.table("parent_notifications").find((row) => row.id === "n2")?.hold_reason, null);

  db.seed("parent_notifications", [
    {
      id: "n3",
      user_id: USER,
      case_id: "case-2",
      deferred_until: "2026-12-25T15:00:00.000Z",
      hold_reason: "communication_hours",
      email_pending: false,
    },
  ]);
  const releasedAfterDisable = await releaseHeldNotificationsForUser(
    db as never,
    USER,
    denverNight
  );
  assert.ok(releasedAfterDisable >= 1);
  assert.equal(
    db.table("parent_notifications").find((row) => row.id === "n3")?.hold_reason,
    null
  );
  restoreClock = installTestClock(new Date("2026-12-25T10:00:00.000Z"));
  try {
    assert.equal(await loadActiveCoolOff(db as never, USER), null);
    assert.equal(await ordinarySendBlocked(db as never, { userId: USER }), null);
  } finally {
    restoreClock();
  }

  assert.equal(
    classifyCommunication({
      status: "pending",
      deliveryStatus: "buffered",
      deliveredAt: null,
      senderIsParent: true,
      selfForward: false,
      sageOrJournal: false,
      direction: "incoming",
    }).include,
    true
  );
  assert.equal(
    presentMessageForViewer(
      { sender_id: OTHER, direction: "outgoing", delivery_status: "pending", delivered_at: null },
      USER
    ).show,
    false
  );
  assert.equal(looksPotentiallyUrgent("This is urgent, the hospital called."), true);

  const ingest = readFileSync(resolve("lib/messages/ingest-message.ts"), "utf8");
  assert.doesNotMatch(ingest, /deliveryStatus = "buffered"/);
  assert.doesNotMatch(ingest, /deliveryStatus = "pending"/);
  const record = readFileSync(resolve("lib/reports/communication-record.ts"), "utf8");
  assert.match(record, /receivedIncoming/);
  const migration = readFileSync(resolve("supabase/migrations/20261224140000_communication_preferences.sql"), "utf8");
  assert.match(migration, /sending_delay_minutes/);
  assert.match(migration, /scheduled_outgoing_sends/);
  assert.match(migration, /NOTIFY pgrst, 'reload schema'/);
  assert.doesNotMatch(migration, /DROP COLUMN/);
  const schemaFix = readFileSync(resolve("supabase/migrations/20261224153000_communication_preferences_schema_fix.sql"), "utf8");
  assert.match(schemaFix, /delivery_window_enabled boolean NOT NULL DEFAULT false/);
  assert.match(schemaFix, /delivery_start_time time/);
  assert.match(schemaFix, /delivery_end_time time/);
  assert.match(schemaFix, /cancelled_at timestamptz/);
  assert.match(schemaFix, /is_active boolean NOT NULL DEFAULT true/);
  assert.match(schemaFix, /NOTIFY pgrst, 'reload schema'/);
  assert.doesNotMatch(schemaFix, /DROP COLUMN/);
  assert.doesNotMatch(schemaFix, /DROP TABLE/);
  const settingsFix = readFileSync(resolve("supabase/migrations/20261224160000_settings_schema_audit_fix.sql"), "utf8");
  assert.match(settingsFix, /user_settings_user_id_key UNIQUE \(user_id\)/);
  assert.match(settingsFix, /duplicate user_id rows; unique constraint was not added/);
  assert.match(settingsFix, /i\.indpred IS NULL/);
  assert.match(settingsFix, /i\.indisvalid/);
  assert.match(settingsFix, /i\.indnkeyatts = 1/);
  assert.match(settingsFix, /vow_references boolean NOT NULL DEFAULT true/);
  assert.match(settingsFix, /kids_invites/);
  assert.match(settingsFix, /ENABLE ROW LEVEL SECURITY/);
  assert.match(settingsFix, /REVOKE ALL ON public\.kids_invites FROM anon/);
  assert.match(settingsFix, /REVOKE ALL ON public\.kids_invites FROM authenticated/);
  assert.match(settingsFix, /GRANT ALL ON public\.kids_invites TO service_role/);
  assert.match(settingsFix, /kids_invites_case_id_fkey/);
  assert.match(settingsFix, /kids_invites_child_member_id_fkey/);
  assert.match(settingsFix, /school_calendar_id uuid/);
  assert.match(settingsFix, /children_school_calendar_id_fkey/);
  assert.match(settingsFix, /REFERENCES public\.school_calendars\(id\)/);
  assert.match(settingsFix, /child_id IS NULL/);
  assert.match(settingsFix, /UPDATE public\.cool_off/);
  assert.match(settingsFix, /cancelled_at IS NOT NULL/);
  assert.match(settingsFix, /quiet_hours_enabled boolean DEFAULT false/);
  assert.match(settingsFix, /NOTIFY pgrst, 'reload schema'/);
  assert.doesNotMatch(settingsFix, /DELETE FROM/);
  assert.doesNotMatch(settingsFix, /DROP TABLE/);
  assert.doesNotMatch(settingsFix, /GRANT .* ON public\.kids_invites TO anon/);
  assert.doesNotMatch(settingsFix, /GRANT .* ON public\.kids_invites TO authenticated/);
  const userSettingsRoute = readFileSync(resolve("app/api/settings/user/route.ts"), "utf8");
  assert.match(userSettingsRoute, /onConflict: "user_id"/);
  const holidayRoute = readFileSync(resolve("app/api/holiday-custody/route.ts"), "utf8");
  assert.match(holidayRoute, /fallbackSelect/);
  const prefs = readFileSync(resolve("components/settings/communication-preferences.tsx"), "utf8");
  assert.match(prefs, /Receiving communications/);
  assert.match(prefs, /Sending communications/);
  assert.match(prefs, /Taking a break/);
  assert.match(prefs, /useSettingsSaveSection/);
  assert.match(prefs, /delivery_window_enabled: draft\.delivery_window_enabled/);
  assert.match(prefs, /Could not save communication preferences/);
  assert.doesNotMatch(prefs, /saveUserSetting/);
  const sage = readFileSync(resolve("components/sage/sage-inbox.tsx"), "utf8");
  assert.match(sage, /SageBreakControl/);
  const sageBreak = readFileSync(resolve("components/sage/sage-break-control.tsx"), "utf8");
  assert.match(sageBreak, /COOL_OFF_HOUR_OPTIONS/);
  assert.doesNotMatch(sageBreak, /hours: 4/);
  assert.match(prefs, /COOL_OFF_HOUR_OPTIONS/);
  const approve = readFileSync(resolve("app/api/messages/approve/route.ts"), "utf8");
  const inbox = readFileSync(resolve("app/api/sage-inbox/route.ts"), "utf8");
  assert.match(approve, /reviewGate\(/);
  assert.match(inbox, /reviewGate\(/);
  assert.match(approve, /ordinarySendBlocked/);
  assert.match(inbox, /ordinarySendBlocked/);
  assert.match(approve, /scheduleApprovedSend/);
  assert.match(inbox, /cancelScheduledSend/);
  assert.match(prefs, /Cancel/);
  const notices = readFileSync(resolve("app/api/notifications/route.ts"), "utf8");
  assert.match(notices, /deferred_until/);
  const maintenance = readFileSync(resolve("lib/communication/maintenance.ts"), "utf8");
  assert.match(maintenance, /releaseDueNotifications/);
  assert.match(maintenance, /transmitDueScheduledSends/);
  const cron = readFileSync(resolve("app/api/cron/communication-maintenance/route.ts"), "utf8");
  assert.match(cron, /cronRequestAuthorized/);
  const gmailCron = readFileSync(resolve("app/api/cron/gmail-sync/route.ts"), "utf8");
  assert.match(gmailCron, /runCommunicationMaintenance/);
  const scheduledRoute = readFileSync(resolve("app/api/messages/scheduled-sends/route.ts"), "utf8");
  assert.match(scheduledRoute, /eq\("user_id", user.id\)/);
  const compose = readFileSync(resolve("components/messages/compose-bar.tsx"), "utf8");
  assert.match(compose, /Urgent child-related communication/);
  assert.doesNotMatch(compose, /Emergency message/);
  const ingestAnnounce = readFileSync(resolve("lib/gmail/sync.ts"), "utf8");
  assert.match(ingestAnnounce, /announceIncomingMessage/);
  const postmark = readFileSync(resolve("app/api/ingest/email/route.ts"), "utf8");
  assert.match(postmark, /announceIncomingMessage/);

  console.log("communication preferences runtime tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
