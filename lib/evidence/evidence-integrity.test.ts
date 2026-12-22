import assert from "node:assert/strict";
import { conversationDeleteDecision } from "@/lib/evidence/conversation-delete";
import {
  approvedSnapshotAvailable,
  deriveRecordStatus,
  originalEmailAvailable,
} from "@/lib/evidence/source-status";
import { officialAttachmentDeleteDecision, evidenceAttachmentReadable } from "@/lib/evidence/official-attachment";
import { isPendingHash, isSha256Hex, sha256Hex } from "@/lib/evidence/hash";
import { gmailSendDisposition } from "@/lib/gmail/send";
import { renderRecordBody } from "@/lib/record/message-text";
import { classifyCivilCommunicatorNotice } from "@/lib/civil-communicator/classify";
import { neutralMessageNotice } from "@/lib/notifications/neutral-email";
import { parseRfc822, buildPlainMime } from "@/lib/gmail/mime";
import { gmailAllowlistQuery, extractMailbox } from "@/lib/gmail/allowlist";
import { gmailSyncSummary } from "@/lib/gmail/sync";
import { resolveOAuthRedirectUri } from "@/lib/gmail/oauth";
import { encryptSecret, decryptSecret } from "@/lib/gmail/crypto";

assert.equal(conversationDeleteDecision(2).allowed, false);
assert.equal(conversationDeleteDecision(0).allowed, true);
assert.match(conversationDeleteDecision(1).reason ?? "", /Archive the conversation instead/);
assert.equal(officialAttachmentDeleteDecision(true).allowed, false);
assert.equal(evidenceAttachmentReadable({ deletedAt: "2026-12-20", linkedToOfficialMessage: true }), true);
assert.equal(evidenceAttachmentReadable({ deletedAt: "2026-12-20", linkedToOfficialMessage: false }), false);

const body = "Please bring the forms.\n\nAllison Spink\nPhone: 555-0100\n-- \nSent from my iPhone";
const rendered = renderRecordBody(body);
assert.equal(rendered.omitted, false);
assert.match(rendered.text, /Allison Spink/);
assert.match(rendered.text, /Sent from my iPhone/);

assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
assert.equal(isPendingHash("pending"), true);
assert.equal(isPendingHash(sha256Hex("abc")), false);
assert.equal(isSha256Hex(sha256Hex("abc")), true);
assert.equal(isSha256Hex("pending"), false);

assert.equal(gmailSendDisposition(null).action, "fallback_postmark");
assert.equal(
  gmailSendDisposition({
    id: "1",
    user_id: "u",
    case_id: "c",
    gmail_address: "parent@example.com",
    encrypted_refresh_token: "x",
    scopes: [],
    history_id: null,
    status: "disconnected",
    last_sync_at: null,
    last_error: null,
  }).action,
  "block"
);
assert.equal(
  gmailSendDisposition(
    {
      id: "1",
      user_id: "u",
      case_id: "c",
      gmail_address: "parent@example.com",
      encrypted_refresh_token: "x",
      scopes: [],
      history_id: null,
      status: "disconnected",
      last_sync_at: null,
      last_error: null,
    },
    "existing_ingest"
  ).action,
  "fallback_postmark"
);
assert.equal(
  gmailSendDisposition({
    id: "1",
    user_id: "u",
    case_id: "c",
    gmail_address: "parent@example.com",
    encrypted_refresh_token: "x",
    scopes: [],
    history_id: null,
    status: "expired",
    last_sync_at: null,
    last_error: "expired",
  }).action,
  "block"
);
assert.equal(
  gmailSendDisposition({
    id: "1",
    user_id: "u",
    case_id: "c",
    gmail_address: "parent@example.com",
    encrypted_refresh_token: "x",
    scopes: [],
    history_id: null,
    status: "connected",
    last_sync_at: null,
    last_error: "sync failed",
  }).action,
  "send_gmail"
);

assert.equal(
  deriveRecordStatus({
    hasCapturedOriginal: false,
    hasApprovedSnapshot: true,
    hasStoredText: true,
  }),
  "approved_snapshot"
);
assert.equal(
  deriveRecordStatus({
    hasCapturedOriginal: true,
    hasApprovedSnapshot: true,
    hasStoredText: true,
  }),
  "captured_original"
);
assert.equal(
  deriveRecordStatus({
    hasCapturedOriginal: false,
    hasApprovedSnapshot: false,
    hasStoredText: true,
  }),
  "stored_text_only"
);
assert.equal(originalEmailAvailable("approved_snapshot"), false);
assert.equal(originalEmailAvailable("captured_original"), true);
assert.equal(originalEmailAvailable("stored_text_only"), false);
assert.equal(approvedSnapshotAvailable({ hasApprovedSnapshot: true }), true);

assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "review@cc.example",
    subject: "REVIEWED - Conferral",
    body: "Review Action Report\n\nReview Action:\nAccepted\n\nComm ID: 568786\nCategory: Legal\nSub-Category: Conferral\nFrom: Allison",
    confirmedSenders: ["review@cc.example"],
  }).status,
  "accepted"
);
assert.equal(
  classifyCivilCommunicatorNotice({
    fromEmail: "other@example.com",
    subject: "Message accepted",
    confirmedSenders: ["review@cc.example"],
  }).matched,
  false
);

const notice = neutralMessageNotice("https://myvow-parenting.vercel.app/sage/session-1");
assert.equal(notice.subject, "New message in MyVow Parenting");
assert.doesNotMatch(notice.text, /Please bring/);
assert.match(notice.text, /\/sage\/session-1/);
assert.match(notice.html, /Open Sage/);
assert.doesNotMatch(notice.html, /Please bring/);

const mime = buildPlainMime({
  from: "parent@example.com",
  to: "coparent@example.com",
  subject: "Pickup",
  body: "I will be there at 3.",
  messageId: "<msg-1@myvow.in>",
});
const parsed = parseRfc822(mime);
assert.equal(parsed.text, "I will be there at 3.");
assert.equal(extractMailbox("Pat <pat@example.com>"), "pat@example.com");
assert.equal(
  gmailSyncSummary({ retrieved: 1, authorized: 1, imported: 0, duplicated: 1, unauthorized: 0, failed: 0 }),
  "Retrieved 1 · authorized 1 · imported 0 · duplicates skipped 1 · unauthorized skipped 0 · failed 0"
);
assert.equal(gmailAllowlistQuery(["a@example.com"]), "from:a@example.com");
assert.equal(
  gmailAllowlistQuery(["a@example.com", "b@example.com"]),
  "(from:a@example.com OR from:b@example.com)"
);
assert.equal(
  resolveOAuthRedirectUri("http://localhost:3000"),
  "http://localhost:3000/api/gmail/oauth/callback"
);
assert.equal(
  resolveOAuthRedirectUri("https://myvow-parenting.vercel.app"),
  "https://myvow-parenting.vercel.app/api/gmail/oauth/callback"
);

process.env.GMAIL_TOKEN_ENCRYPTION_KEY = "11".repeat(32);
const encrypted = encryptSecret("refresh-token");
assert.notEqual(encrypted, "refresh-token");
assert.equal(decryptSecret(encrypted), "refresh-token");

console.log("evidence-integrity tests passed");
