import assert from "node:assert/strict";
import { evidenceActions, originalEmailAction, sourceEvidenceLabel } from "@/lib/evidence/message-evidence";
import { evidenceHashMatches, sha256Hex } from "@/lib/evidence/hash";
import { evidenceLines, type CommunicationRow } from "@/lib/reports/communication-record";
import { parseRfc822 } from "@/lib/gmail/mime";

const bytes = Buffer.from("From: a@example.com\r\nTo: b@example.com\r\n\r\nHello");
const hash = sha256Hex(bytes);
assert.equal(evidenceHashMatches(bytes, hash).matches, true);
assert.equal(evidenceHashMatches(bytes, "0".repeat(64)).matches, false);
assert.equal(originalEmailAction(true).label, "Download Original Email (.eml)");
assert.equal(originalEmailAction(false).label, "Original email unavailable");
assert.equal(originalEmailAction(false).enabled, false);
assert.equal(sourceEvidenceLabel("captured_original"), "Captured original email");
assert.equal(sourceEvidenceLabel("approved_snapshot"), "Approved snapshot");
assert.equal(sourceEvidenceLabel("stored_text_only"), "Stored message text");

const incoming = evidenceActions({
  direction: "incoming",
  originalAvailable: false,
  snapshotAvailable: true,
  attachmentCount: 0,
});
assert.equal(incoming.original.label, "Original email unavailable");
assert.equal(incoming.snapshot, null);
assert.equal(incoming.attachments, false);

const outgoing = evidenceActions({
  direction: "outgoing",
  originalAvailable: true,
  snapshotAvailable: true,
  attachmentCount: 2,
});
assert.equal(outgoing.original.enabled, true);
assert.equal(outgoing.snapshot?.label, "Download Approved Snapshot");
assert.equal(outgoing.attachments, true);

const row: CommunicationRow = {
  id: "msg-1",
  number: "MSG-001",
  conversationId: "conv-1",
  subject: "Homecoming",
  threadKey: "conv-1",
  threadHeading: "Homecoming",
  createdAt: "2026-12-21T01:36:29.000Z",
  deliveredAt: null,
  direction: "incoming",
  sender: "Co-parent",
  transcriptWho: "Incoming",
  recipient: "Parent",
  body: "Stored text",
  transcriptText: "Stored text",
  transcriptOmitted: false,
  categories: [],
  attachments: [],
  deliveryLines: [],
  recordedLabel: "Dec 21, 2026",
};
assert.deepEqual(evidenceLines(row, null), [{ text: "No attachment", targetPage: null }]);
assert.deepEqual(
  evidenceLines(
    row,
    new Map([["MSG-001", [{ label: "Original email\nCould not be placed in the PDF. The original file is in the download bundle.", page: 0 }]]])
  ),
  [
    {
      text: "Original email\nCould not be placed in the PDF. The original file is in the download bundle.",
      targetPage: null,
    },
  ]
);

const mime = [
  "From: a@example.com",
  "To: b@example.com",
  "Subject: Files",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="bound"',
  "",
  "--bound",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "See attached.",
  "--bound",
  'Content-Type: application/pdf; name="note.pdf"',
  "Content-Transfer-Encoding: base64",
  'Content-Disposition: attachment; filename="note.pdf"',
  "",
  Buffer.from("%PDF-test").toString("base64"),
  "--bound--",
  "",
].join("\r\n");
const parsed = parseRfc822(Buffer.from(mime));
assert.equal(parsed.attachments.length, 1);
assert.equal(parsed.attachments[0].fileName, "note.pdf");
assert.equal(parsed.attachments[0].bytes.toString(), "%PDF-test");

console.log("message-evidence tests passed");
