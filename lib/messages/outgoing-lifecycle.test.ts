import assert from "node:assert/strict";
import { FakeDb } from "@/lib/messages/fake-admin";
import { deliverParentMessage } from "@/lib/messages/deliver-parent-message";
import {
  canRetryOutgoing,
  canUndoOutgoing,
  civilCommunicatorReviewLabel,
  outgoingLifecycle,
  outgoingMessageCaption,
  outgoingStatusLabel,
  transmissionConfirmed,
} from "@/lib/messages/outgoing-lifecycle";
import { originalActionLabel } from "@/lib/sage/original-message";

type Admin = Parameters<typeof deliverParentMessage>[0];

const CASE = "case-1";
const ASHLEY = "user-ashley";
const KEVIN = "user-kevin";

function household(): FakeDb {
  const db = new FakeDb();
  db.seed("cases", [{ id: CASE, ingest_email: "case-1@ingest.example.com" }]);
  db.seed("case_members", [
    { id: "m-ashley", case_id: CASE, user_id: ASHLEY, role: "parent", is_primary: true, display_name: "Ashley" },
    { id: "m-kevin", case_id: CASE, user_id: KEVIN, role: "parent", is_primary: false, display_name: "Kevin" },
  ]);
  db.seed("case_member_emails", [
    { case_id: CASE, case_member_id: "m-ashley", email: "ashley.reply@example.com" },
    { case_id: CASE, case_member_id: "m-kevin", email: "kevin.reply@example.com" },
  ]);
  db.seed("users", [
    { id: ASHLEY, email: "ashley@example.com", full_name: "Ashley Example" },
    { id: KEVIN, email: "kevin@example.com", full_name: "Kevin Example" },
  ]);
  return db;
}

function admin(db: FakeDb): Admin {
  return db as unknown as Admin;
}

async function main() {
  assert.equal(outgoingLifecycle({ approved: false }), "draft");
  assert.equal(outgoingLifecycle({ approved: true }), "approved");
  assert.equal(outgoingLifecycle({ approved: true, send_claim_at: "2026-12-21T01:40:30.000Z" }), "sending");
  assert.equal(
    outgoingLifecycle({
      approved: true,
      executed: true,
      result_message_id: "msg-1",
      delivery_status: "email_accepted",
    }),
    "sent"
  );
  assert.equal(
    outgoingLifecycle({
      approved: true,
      result_message_id: "msg-1",
      delivery_status: "send_failed",
      transmission_status: "send_failed",
    }),
    "send_failed"
  );
  assert.equal(
    outgoingLifecycle({
      approved: true,
      executed: true,
      result_message_id: "msg-1",
      delivery_status: "sent",
    }),
    "transmission_uncertain"
  );
  assert.equal(transmissionConfirmed({ deliveryStatus: "sent" }), false);
  assert.equal(transmissionConfirmed({ deliveryStatus: "email_accepted" }), true);
  assert.equal(outgoingStatusLabel("transmission_uncertain"), "Transmission uncertain");
  assert.equal(outgoingMessageCaption("draft"), "Sage's draft");
  assert.equal(outgoingMessageCaption("approved"), "Approved Message");
  assert.equal(outgoingMessageCaption("sent"), "Sent Message");
  assert.equal(canUndoOutgoing({ approved: true }), true);
  assert.equal(canUndoOutgoing({ approved: true, send_claim_at: "2026-12-21T01:40:30.000Z" }), false);
  assert.equal(
    canUndoOutgoing({ approved: true, result_message_id: "msg-1", delivery_status: "send_failed" }),
    false
  );
  assert.equal(canRetryOutgoing({ approved: true, delivery_status: "send_failed", result_message_id: "msg-1" }), true);
  assert.equal(
    canRetryOutgoing({ approved: true, delivery_status: "transmission_uncertain", result_message_id: "msg-1" }),
    false
  );
  assert.equal(civilCommunicatorReviewLabel("submitted"), "Civil Communicator submitted");
  assert.equal(civilCommunicatorReviewLabel("accepted"), "Civil Communicator accepted");
  assert.equal(civilCommunicatorReviewLabel("revision"), "Civil Communicator revision requested");
  assert.equal(civilCommunicatorReviewLabel("rejected"), "Civil Communicator rejected");
  assert.notEqual(civilCommunicatorReviewLabel("accepted"), outgoingStatusLabel("sent"));
  assert.equal(originalActionLabel(0, 1, "sent"), "View Sent Message");

  {
    const db = household();
    const failed = await deliverParentMessage(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      body: "I will confirm a plan.",
      recipientEmail: "kevin.reply@example.com",
      subject: "homecoming dress",
      proposalId: "prop-fail",
      readMessage: async () => undefined,
      transmit: async () => ({
        status: "send_failed",
        error: "Gmail rejected the send.",
        channel: "Gmail",
        address: "ashley@example.com",
      }),
    });
    assert.equal(failed.ok, true);
    if (!failed.ok) throw new Error("expected saved row");
    assert.equal(failed.transmissionStatus, "send_failed");
    assert.equal(db.table("messages")[0].delivery_status, "send_failed");
    assert.equal(db.table("parent_notifications").length, 0, "a failed send is not announced as received");

    const retried = await deliverParentMessage(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      body: "I will confirm a plan.",
      recipientEmail: "kevin.reply@example.com",
      subject: "homecoming dress",
      proposalId: "prop-fail",
      readMessage: async () => undefined,
      transmit: async ({ messageId }) => ({
        status: "email_accepted",
        emailMessageId: `<msg-${messageId}@myvow.in>`,
        channel: "Gmail",
        address: "ashley@example.com",
      }),
    });
    assert.equal(retried.ok, true);
    if (!retried.ok) throw new Error("retry failed");
    assert.equal(retried.created, false);
    assert.equal(retried.messageId, failed.messageId);
    assert.equal(retried.transmissionStatus, "sent");
    assert.equal(db.table("messages").length, 1, "retry reuses the official Messages row");
    assert.equal(db.table("messages")[0].delivery_status, "email_accepted");
    assert.equal(db.table("parent_notifications").length, 1);
  }

  {
    const db = household();
    db.uniqueKeys.messages = [["sage_proposal_id"]];
    const first = await deliverParentMessage(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      body: "Approved text",
      recipientEmail: "kevin.reply@example.com",
      proposalId: "prop-dup",
      readMessage: async () => undefined,
      transmit: async ({ messageId }) => ({
        status: "email_accepted",
        emailMessageId: `<msg-${messageId}@myvow.in>`,
      }),
    });
    const second = await deliverParentMessage(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      body: "Approved text",
      recipientEmail: "kevin.reply@example.com",
      proposalId: "prop-dup",
      readMessage: async () => undefined,
      transmit: async () => {
        throw new Error("duplicate send must not transmit again");
      },
    });
    assert.equal(first.ok && second.ok, true);
    if (first.ok && second.ok) {
      assert.equal(second.created, false);
      assert.equal(second.messageId, first.messageId);
      assert.equal(second.transmissionStatus, "sent");
    }
    assert.equal(db.table("messages").length, 1);
  }

  {
    const db = household();
    const uncertain = await deliverParentMessage(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      body: "Unconfirmed text",
      recipientEmail: "kevin.reply@example.com",
      proposalId: "prop-uncertain",
      readMessage: async () => undefined,
      transmit: async () => ({
        status: "transmission_uncertain",
        error: "The provider timed out.",
        channel: "Gmail",
        address: "ashley@example.com",
      }),
    });
    assert.equal(uncertain.ok, true);
    if (!uncertain.ok) throw new Error("expected uncertain row");
    assert.equal(uncertain.transmissionStatus, "transmission_uncertain");
    assert.equal(db.table("messages")[0].delivery_status, "transmission_uncertain");
    assert.equal(db.table("parent_notifications").length, 0);

    let retriedTransmit = false;
    const blocked = await deliverParentMessage(admin(db), {
      caseId: CASE,
      senderId: ASHLEY,
      body: "Unconfirmed text",
      recipientEmail: "kevin.reply@example.com",
      proposalId: "prop-uncertain",
      readMessage: async () => undefined,
      transmit: async () => {
        retriedTransmit = true;
        return { status: "email_accepted", emailMessageId: "<retry@myvow.in>" };
      },
    });
    assert.equal(blocked.ok, true);
    if (blocked.ok) assert.equal(blocked.transmissionStatus, "transmission_uncertain");
    assert.equal(retriedTransmit, false, "uncertain sends are reconciled before any retry");
    assert.equal(db.table("messages").length, 1);
  }

  console.log("outgoing-lifecycle tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
