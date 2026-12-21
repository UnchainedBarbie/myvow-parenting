import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  acceptedEmailFields,
  failedTransmissionFields,
  parentMessageFields,
  uncertainTransmissionFields,
} from "@/lib/messages/deliver-parent-message";

const root = process.cwd();
const previous = readFileSync(join(root, "supabase/migrations/20261221030000_outgoing_transmission_status.sql"), "utf8");
const next = readFileSync(join(root, "supabase/migrations/20261221040000_message_status_pending.sql"), "utf8");

assert.match(next, /ALTER TYPE public\.message_status ADD VALUE IF NOT EXISTS 'pending'/);
assert.match(next, /NOTIFY pgrst, 'reload schema'/);
assert.doesNotMatch(next, /DROP CONSTRAINT/);
assert.doesNotMatch(next, /ADD CONSTRAINT/);
assert.doesNotMatch(next, /delivery_status/);
assert.doesNotMatch(next, /evidence_events/);
assert.match(previous, /messages_delivery_status_check/);
assert.match(previous, /evidence_events_event_type_check/);
assert.doesNotMatch(previous, /message_status/);

const pending = parentMessageFields({
  caseId: "case-1",
  senderId: "parent-1",
  conversationId: "conv-1",
  body: "I will confirm a plan.",
  recipientEmail: "kevin@example.com",
});
assert.equal(pending.current_status, "pending");
assert.equal(pending.delivery_status, "pending");
assert.equal(acceptedEmailFields("<msg-1@myvow.in>").current_status, "sent");
assert.equal(acceptedEmailFields("<msg-1@myvow.in>").delivery_status, "email_accepted");
assert.equal(failedTransmissionFields().current_status, "pending");
assert.equal(failedTransmissionFields().delivery_status, "send_failed");
assert.equal(uncertainTransmissionFields().current_status, "pending");
assert.equal(uncertainTransmissionFields().delivery_status, "transmission_uncertain");

console.log("message-status-schema tests passed");
