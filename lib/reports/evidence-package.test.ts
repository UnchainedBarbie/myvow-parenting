import assert from "node:assert/strict";
import { evidencePackageIndex, sourcePackageFiles } from "@/lib/reports/evidence-package";
import type { CommunicationRecordModel, CommunicationRow } from "@/lib/reports/communication-record";

const row: CommunicationRow = {
  id: "msg-1",
  number: "MSG-001",
  conversationId: "conv-1",
  subject: "Pickup",
  threadKey: "conv-1",
  threadHeading: "Pickup",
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

const model = {
  caseLabel: "CASE",
  parties: [],
  timezone: "America/Denver",
  generatedAtIso: "2026-12-21T02:00:00.000Z",
  generatedLabel: "Dec 21, 2026",
  reportingPeriod: "All time",
  messageSpan: "1 message",
  filterLines: [],
  completeness: "Complete",
  categoryNotice: null,
  rows: [row],
  threads: [],
} as CommunicationRecordModel;

const index = evidencePackageIndex({
  model,
  files: [
    {
      key: "msg-1:original",
      records: ["MSG-001"],
      documentLabel: "Original email",
      fileName: "MSG-001-original.eml",
      mimeType: "message/rfc822",
      bytes: Buffer.from("From: a@example.com\r\n\r\nHello"),
      unavailableReason: null,
    },
  ],
  transcriptPages: 2,
  messagePages: { "MSG-001": 2 },
});
assert.match(index, /MSG-001/);
assert.match(index, /page 2/);
assert.match(index, /MSG-001-original\.eml/);
assert.match(index, /SHA-256/);

const missing = evidencePackageIndex({ model, files: [], transcriptPages: null });
assert.match(missing, /Original email unavailable/);
assert.equal(sourcePackageFiles([{ ...{
  key: "x",
  records: ["MSG-001"],
  fileName: "missing.eml",
  mimeType: "message/rfc822",
  bytes: null,
  unavailableReason: "Original email unavailable",
} }]).length, 0);

console.log("evidence package tests passed");
