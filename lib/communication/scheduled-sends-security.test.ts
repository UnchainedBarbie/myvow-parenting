/**
 * Run with: npx tsx lib/communication/scheduled-sends-security.test.ts
 * Does not send live communications or write production data.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FakeDb } from "@/lib/messages/fake-admin";
import { issueReviewReceipt } from "@/lib/messages/review-receipt";
import {
  cancelScheduledSend,
  recoverInterruptedScheduledSends,
  scheduleApprovedSend,
  supersedeScheduledSend,
  transmitDueScheduledSends,
  verifyScheduledApproval,
} from "@/lib/communication/scheduled-sends";

const USER = "parent-1";
const OTHER = "parent-2";
const CASE = "case-1";
const TEXT = "Pickup is at 5.";

function seedReady(db: FakeDb) {
  db.seed("users", [
    { id: USER, timezone: "America/Denver", email: "parent@example.com" },
    { id: OTHER, timezone: "America/Denver", email: "other@example.com" },
  ]);
  db.seed("cases", [{ id: CASE, ingest_email: "case-1@ingest.example.com" }]);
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
  db.seed("communication_notification_preferences", [
    {
      user_id: USER,
      case_id: CASE,
      preferred_outbound_channel: "existing_ingest",
      communication_platform: "ordinary_email",
    },
  ]);
  db.seed("conversations", [{ id: "conv-1", case_id: CASE, coparent_email: "other@example.com" }]);
  db.uniqueKeys.scheduled_outgoing_sends = [["user_id", "send_attempt_id"]];
}

async function scheduleOne(db: FakeDb, attemptId: string, receipt: string | null) {
  return scheduleApprovedSend(db as never, {
    userId: USER,
    caseId: CASE,
    approvedText: TEXT,
    recipientEmail: "other@example.com",
    conversationId: "conv-1",
    sendingChannel: "MyVow email",
    communicationPlatform: "ordinary_email",
    sendAttemptId: attemptId,
    reviewReceipt: receipt,
    reviewStatus: receipt ? "reviewed" : "unavailable_acknowledged",
    approvalSource: "messages",
    delayMinutes: 5,
  });
}

async function main() {
  process.env.REVIEW_RECEIPT_SECRET = "test-review-secret";
  const receipt = issueReviewReceipt({
    userId: USER,
    draft: TEXT,
    status: "reviewed",
    key: "test-review-secret",
  });
  assert.ok(receipt);

  const migration = readFileSync(resolve("supabase/migrations/20261224140000_communication_preferences.sql"), "utf8");
  assert.match(migration, /GRANT SELECT ON public.scheduled_outgoing_sends TO authenticated/);
  assert.match(migration, /REVOKE ALL ON public.scheduled_outgoing_sends FROM authenticated/);
  assert.doesNotMatch(migration, /GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_outgoing_sends TO authenticated/);
  assert.match(migration, /FOR SELECT/);
  assert.match(migration, /scheduled_outgoing_sends_attempt_once/);
  assert.match(migration, /claim_scheduled_outgoing_send/);
  assert.match(migration, /cancel_scheduled_outgoing_send/);
  assert.match(migration, /Approved scheduled-send fields cannot be changed/);
  assert.match(migration, /NEW.subject IS DISTINCT FROM OLD.subject/);
  assert.match(migration, /NEW.conversation_id IS DISTINCT FROM OLD.conversation_id/);
  assert.match(migration, /NEW.email_thread_id IS DISTINCT FROM OLD.email_thread_id/);
  assert.match(migration, /NEW.urgent IS DISTINCT FROM OLD.urgent/);
  assert.match(migration, /AND scheduled_for <= p_now/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.claim_scheduled_outgoing_send\(uuid, text, timestamptz\) FROM PUBLIC/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.claim_scheduled_outgoing_send\(uuid, text, timestamptz\) FROM anon/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.claim_scheduled_outgoing_send\(uuid, text, timestamptz\) FROM authenticated/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.cancel_scheduled_outgoing_send\(uuid, uuid, timestamptz\) FROM PUBLIC/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.cancel_scheduled_outgoing_send\(uuid, uuid, timestamptz\) FROM anon/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.cancel_scheduled_outgoing_send\(uuid, uuid, timestamptz\) FROM authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public.claim_scheduled_outgoing_send\(uuid, text, timestamptz\) TO service_role/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public.cancel_scheduled_outgoing_send\(uuid, uuid, timestamptz\) TO service_role/);
  assert.match(migration, /has_function_privilege\('anon', claim_sig, 'EXECUTE'\)/);
  assert.match(migration, /has_function_privilege\('authenticated', claim_sig, 'EXECUTE'\)/);
  assert.match(migration, /has_function_privilege\('service_role', claim_sig, 'EXECUTE'\)/);
  assert.match(migration, /a.grantee = 0/);
  assert.match(migration, /An uncertain scheduled send can only be reconciled as sent/);

  const vercel = JSON.parse(readFileSync(resolve("vercel.json"), "utf8")) as {
    schedules?: Record<string, { schedule?: string }>;
  };
  assert.equal(Object.keys(vercel.schedules ?? {}).length, 1);
  assert.equal(vercel.schedules?.["gmail-sync"]?.schedule, "*/15 * * * *");
  assert.equal(vercel.schedules?.["communication-maintenance"], undefined);

  const gmailCron = readFileSync(resolve("app/api/cron/gmail-sync/route.ts"), "utf8");
  assert.match(gmailCron, /runCommunicationMaintenance/);
  assert.match(gmailCron, /Gmail background sync failed/);

  let deliveries = 0;
  const deliverOk = async () => {
    deliveries += 1;
    return {
      ok: true as const,
      messageId: "msg-1",
      deliveryStatus: "email_accepted",
      recipientEmail: "other@example.com",
      recipientUserId: OTHER,
      created: true,
      attachment: { attached: false },
      transmissionStatus: "sent" as const,
      sendError: null,
      sendingChannel: "MyVow email",
      sendingAddress: "case-1@ingest.example.com",
      sentAt: new Date().toISOString(),
    };
  };

  const notDueDb = new FakeDb();
  seedReady(notDueDb);
  const notDue = await scheduleOne(notDueDb, "attempt-secure-not-due", receipt);
  assert.ok(!("error" in notDue));
  notDueDb.table("scheduled_outgoing_sends")[0]!.scheduled_for = "2026-12-24T12:10:00.000Z";
  let notDueDeliveries = 0;
  const notDueResult = await transmitDueScheduledSends(notDueDb as never, new Date("2026-12-24T12:01:00.000Z"), {
    deliver: (async () => {
      notDueDeliveries += 1;
      return deliverOk();
    }) as never,
  });
  assert.equal(notDueResult.sent, 0);
  assert.equal(notDueDeliveries, 0);
  assert.equal(notDueDb.table("scheduled_outgoing_sends")[0]?.status, "scheduled");

  const db = new FakeDb();
  seedReady(db);
  const scheduled = await scheduleOne(db, "attempt-secure-1", receipt);
  assert.ok(!("error" in scheduled));
  const row = db.table("scheduled_outgoing_sends")[0]!;
  assert.equal(row.approved_text, TEXT);
  assert.equal(row.recipient_email, "other@example.com");
  assert.equal(row.send_attempt_id, "attempt-secure-1");
  assert.equal(await verifyScheduledApproval(db as never, row as never), null);

  const tampered = { ...row, approved_text: "Changed after approval." };
  assert.match((await verifyScheduledApproval(db as never, tampered as never)) ?? "", /hash|receipt|review/i);

  const missingApproval = { ...row, review_status: null, review_receipt: null };
  assert.match((await verifyScheduledApproval(db as never, missingApproval as never)) ?? "", /review and approval/);

  db.table("scheduled_outgoing_sends")[0]!.scheduled_for = "2026-12-24T12:00:00.000Z";
  const first = transmitDueScheduledSends(db as never, new Date("2026-12-24T12:01:00.000Z"), {
    deliver: deliverOk as never,
  });
  const second = transmitDueScheduledSends(db as never, new Date("2026-12-24T12:01:00.000Z"), {
    deliver: deliverOk as never,
  });
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one.sent + two.sent, 1);
  assert.equal(deliveries, 1);
  assert.equal(db.table("scheduled_outgoing_sends")[0]?.status, "sent");

  const replay = await scheduleOne(db, "attempt-secure-1", receipt);
  assert.ok("error" in replay);
  assert.match(replay.error, /already used/);

  const cancelledDb = new FakeDb();
  seedReady(cancelledDb);
  const toCancel = await scheduleOne(cancelledDb, "attempt-secure-2", receipt);
  assert.ok(!("error" in toCancel));
  cancelledDb.table("scheduled_outgoing_sends")[0]!.scheduled_for = "2026-12-24T12:00:00.000Z";
  assert.equal(await cancelScheduledSend(cancelledDb as never, { userId: USER, id: toCancel.id }), true);
  let cancelledDeliveries = 0;
  const afterCancel = await transmitDueScheduledSends(cancelledDb as never, new Date("2026-12-24T12:01:00.000Z"), {
    deliver: (async () => {
      cancelledDeliveries += 1;
      return deliverOk();
    }) as never,
  });
  assert.equal(afterCancel.sent, 0);
  assert.equal(cancelledDeliveries, 0);
  assert.equal(cancelledDb.table("scheduled_outgoing_sends")[0]?.status, "cancelled");

  const raceDb = new FakeDb();
  seedReady(raceDb);
  const raced = await scheduleOne(raceDb, "attempt-secure-3", receipt);
  assert.ok(!("error" in raced));
  raceDb.table("scheduled_outgoing_sends")[0]!.status = "sending";
  assert.equal(await cancelScheduledSend(raceDb as never, { userId: USER, id: raced.id }), false);
  assert.equal(raceDb.table("scheduled_outgoing_sends")[0]?.status, "sending");

  const editDb = new FakeDb();
  seedReady(editDb);
  const editable = await scheduleOne(editDb, "attempt-secure-4", receipt);
  assert.ok(!("error" in editable));
  assert.equal(await supersedeScheduledSend(editDb as never, { userId: USER, id: editable.id }), true);
  assert.equal(editDb.table("scheduled_outgoing_sends")[0]?.status, "superseded");
  const editedReplay = await scheduleOne(editDb, "attempt-secure-4", receipt);
  assert.ok("error" in editedReplay);

  const uncertainDb = new FakeDb();
  seedReady(uncertainDb);
  const uncertainSend = await scheduleOne(uncertainDb, "attempt-secure-5", receipt);
  assert.ok(!("error" in uncertainSend));
  uncertainDb.table("scheduled_outgoing_sends")[0]!.scheduled_for = "2026-12-24T12:00:00.000Z";
  let uncertainDeliveries = 0;
  const uncertainResult = await transmitDueScheduledSends(uncertainDb as never, new Date("2026-12-24T12:01:00.000Z"), {
    deliver: (async () => {
      uncertainDeliveries += 1;
      return {
        ok: true as const,
        messageId: "msg-uncertain",
        deliveryStatus: "transmission_uncertain",
        recipientEmail: "other@example.com",
        recipientUserId: OTHER,
        created: true,
        attachment: { attached: false },
        transmissionStatus: "transmission_uncertain" as const,
        sendError: "timeout",
        sendingChannel: "MyVow email",
        sendingAddress: "case-1@ingest.example.com",
        sentAt: null,
      };
    }) as never,
  });
  assert.equal(uncertainResult.uncertain, 1);
  assert.equal(uncertainDb.table("scheduled_outgoing_sends")[0]?.status, "uncertain");
  const uncertainRetry = await transmitDueScheduledSends(uncertainDb as never, new Date("2026-12-24T12:20:00.000Z"), {
    deliver: (async () => {
      uncertainDeliveries += 1;
      return deliverOk();
    }) as never,
  });
  assert.equal(uncertainRetry.sent, 0);
  assert.equal(uncertainDeliveries, 1);
  assert.equal(uncertainDb.table("scheduled_outgoing_sends")[0]?.status, "uncertain");

  const reconcileDb = new FakeDb();
  seedReady(reconcileDb);
  reconcileDb.seed("scheduled_outgoing_sends", [
    {
      id: "send-uncertain-evidence",
      user_id: USER,
      case_id: CASE,
      approved_text: TEXT,
      recipient_email: "other@example.com",
      send_attempt_id: "attempt-secure-uncertain-sent",
      review_status: "unavailable_acknowledged",
      approval_source: "messages",
      approved_at: "2026-12-24T12:00:00.000Z",
      scheduled_for: "2026-12-24T12:00:00.000Z",
      status: "uncertain",
      result_message_id: "msg-evidence",
      claim_token: "token-evidence",
    },
  ]);
  reconcileDb.seed("messages", [
    {
      id: "msg-evidence",
      case_id: CASE,
      sender_id: USER,
      original_content: TEXT,
      delivery_status: "transmission_uncertain",
      created_at: "2026-12-24T12:00:30.000Z",
    },
  ]);
  reconcileDb.seed("evidence_records", [{ id: "ev-1", message_id: "msg-evidence" }]);
  reconcileDb.seed("evidence_sources", [
    {
      id: "src-1",
      evidence_record_id: "ev-1",
      source_status: "captured_original",
      rfc_message_id: "<msg-evidence@myvow.in>",
    },
  ]);
  let reconcileDeliveries = 0;
  const reconciled = await transmitDueScheduledSends(reconcileDb as never, new Date("2026-12-24T12:20:00.000Z"), {
    deliver: (async () => {
      reconcileDeliveries += 1;
      return deliverOk();
    }) as never,
  });
  assert.equal(reconciled.sent, 0);
  assert.equal(reconcileDeliveries, 0);
  assert.equal(reconcileDb.table("scheduled_outgoing_sends")[0]?.status, "sent");

  const interrupted = new FakeDb();
  seedReady(interrupted);
  interrupted.seed("scheduled_outgoing_sends", [
    {
      id: "send-stuck",
      user_id: USER,
      case_id: CASE,
      approved_text: TEXT,
      approved_text_hash: "unused",
      recipient_email: "other@example.com",
      send_attempt_id: "attempt-secure-6",
      review_status: "unavailable_acknowledged",
      approval_source: "messages",
      approved_at: "2026-12-24T12:00:00.000Z",
      scheduled_for: "2026-12-24T12:00:00.000Z",
      status: "sending",
      claimed_at: "2026-12-24T12:00:00.000Z",
      claim_token: "token-stuck",
    },
  ]);
  interrupted.seed("messages", [
    {
      id: "msg-stuck",
      case_id: CASE,
      sender_id: USER,
      original_content: TEXT,
      ai_rewritten_content: TEXT,
      delivery_status: "transmission_uncertain",
      created_at: "2026-12-24T12:00:30.000Z",
    },
  ]);
  assert.equal(await recoverInterruptedScheduledSends(interrupted as never, new Date("2026-12-24T12:20:00.000Z")), 1);
  assert.equal(interrupted.table("scheduled_outgoing_sends")[0]?.status, "uncertain");

  const interruptedNoMessage = new FakeDb();
  seedReady(interruptedNoMessage);
  interruptedNoMessage.seed("scheduled_outgoing_sends", [
    {
      id: "send-stuck-2",
      user_id: USER,
      case_id: CASE,
      approved_text: TEXT,
      recipient_email: "other@example.com",
      send_attempt_id: "attempt-secure-7",
      review_status: "unavailable_acknowledged",
      approval_source: "messages",
      approved_at: "2026-12-24T12:00:00.000Z",
      scheduled_for: "2026-12-24T12:00:00.000Z",
      status: "sending",
      claimed_at: "2026-12-24T12:00:00.000Z",
      claim_token: "token-stuck-2",
    },
  ]);
  assert.equal(
    await recoverInterruptedScheduledSends(interruptedNoMessage as never, new Date("2026-12-24T12:20:00.000Z")),
    1
  );
  assert.equal(interruptedNoMessage.table("scheduled_outgoing_sends")[0]?.status, "uncertain");
  let recoveredDeliveries = 0;
  const recoveredRetry = await transmitDueScheduledSends(
    interruptedNoMessage as never,
    new Date("2026-12-24T12:21:00.000Z"),
    {
      deliver: (async () => {
        recoveredDeliveries += 1;
        return deliverOk();
      }) as never,
    }
  );
  assert.equal(recoveredRetry.sent, 0);
  assert.equal(recoveredDeliveries, 0);
  assert.equal(interruptedNoMessage.table("scheduled_outgoing_sends")[0]?.status, "uncertain");

  const staleWorker = new FakeDb();
  seedReady(staleWorker);
  staleWorker.seed("scheduled_outgoing_sends", [
    {
      id: "send-stale-worker",
      user_id: USER,
      case_id: CASE,
      approved_text: TEXT,
      recipient_email: "other@example.com",
      send_attempt_id: "attempt-secure-stale",
      review_status: "unavailable_acknowledged",
      approval_source: "messages",
      approved_at: "2026-12-24T12:00:00.000Z",
      scheduled_for: "2026-12-24T12:00:00.000Z",
      status: "sending",
      claimed_at: "2026-12-24T12:00:00.000Z",
      claim_token: "token-current",
    },
  ]);
  assert.equal(await recoverInterruptedScheduledSends(staleWorker as never, new Date("2026-12-24T12:20:00.000Z")), 1);
  assert.equal(staleWorker.table("scheduled_outgoing_sends")[0]?.status, "uncertain");
  const expiredOverwrite = await staleWorker
    .from("scheduled_outgoing_sends")
    .update({ status: "sent", last_error: null })
    .eq("id", "send-stale-worker")
    .eq("status", "sending")
    .eq("claim_token", "token-expired")
    .select("id");
  assert.equal(((expiredOverwrite.data ?? []) as unknown[]).length, 0);
  const currentTokenOverwrite = await staleWorker
    .from("scheduled_outgoing_sends")
    .update({ status: "scheduled" })
    .eq("id", "send-stale-worker")
    .eq("status", "sending")
    .eq("claim_token", "token-current")
    .select("id");
  assert.equal(((currentTokenOverwrite.data ?? []) as unknown[]).length, 0);
  assert.equal(staleWorker.table("scheduled_outgoing_sends")[0]?.status, "uncertain");

  const wrongToken = new FakeDb();
  seedReady(wrongToken);
  wrongToken.seed("scheduled_outgoing_sends", [
    {
      id: "send-wrong-token",
      user_id: USER,
      case_id: CASE,
      approved_text: TEXT,
      recipient_email: "other@example.com",
      send_attempt_id: "attempt-secure-token",
      review_status: "unavailable_acknowledged",
      approval_source: "messages",
      approved_at: "2026-12-24T12:00:00.000Z",
      scheduled_for: "2026-12-24T12:00:00.000Z",
      status: "sending",
      claimed_at: "2026-12-24T12:00:00.000Z",
      claim_token: "token-owner",
    },
  ]);
  const mismatched = await wrongToken
    .from("scheduled_outgoing_sends")
    .update({ status: "uncertain" })
    .eq("id", "send-wrong-token")
    .eq("status", "sending")
    .eq("claim_token", "token-other")
    .select("id");
  assert.equal(((mismatched.data ?? []) as unknown[]).length, 0);
  assert.equal(wrongToken.table("scheduled_outgoing_sends")[0]?.status, "sending");
  assert.equal(await recoverInterruptedScheduledSends(wrongToken as never, new Date("2026-12-24T12:20:00.000Z")), 1);
  assert.equal(wrongToken.table("scheduled_outgoing_sends")[0]?.status, "uncertain");

  const providerDb = new FakeDb();
  seedReady(providerDb);
  const providerSend = await scheduleOne(providerDb, "attempt-secure-8", receipt);
  assert.ok(!("error" in providerSend));
  providerDb.table("scheduled_outgoing_sends")[0]!.scheduled_for = "2026-12-24T12:00:00.000Z";
  providerDb.table("communication_notification_preferences")[0]!.preferred_outbound_channel = "connected_gmail";
  let providerDeliveries = 0;
  const providerResult = await transmitDueScheduledSends(providerDb as never, new Date("2026-12-24T12:01:00.000Z"), {
    deliver: (async () => {
      providerDeliveries += 1;
      return deliverOk();
    }) as never,
  });
  assert.equal(providerResult.failed, 1);
  assert.equal(providerDeliveries, 0);
  assert.match(String(providerDb.table("scheduled_outgoing_sends")[0]?.last_error ?? ""), /platform changed|Gmail/);

  const membershipDb = new FakeDb();
  seedReady(membershipDb);
  const membershipSend = await scheduleOne(membershipDb, "attempt-secure-9", receipt);
  assert.ok(!("error" in membershipSend));
  membershipDb.table("scheduled_outgoing_sends")[0]!.scheduled_for = "2026-12-24T12:00:00.000Z";
  membershipDb.table("case_members")[0]!.membership_status = "replaced";
  const membershipResult = await transmitDueScheduledSends(
    membershipDb as never,
    new Date("2026-12-24T12:01:00.000Z"),
    { deliver: deliverOk as never }
  );
  assert.equal(membershipResult.failed, 1);
  assert.match(String(membershipDb.table("scheduled_outgoing_sends")[0]?.last_error ?? ""), /active parent/);

  console.log("scheduled send security tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
