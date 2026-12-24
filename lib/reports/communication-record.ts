import { recordCategoryLabel } from "@/lib/record/record-categories";
import { formatWhen, safeZone } from "@/lib/record/record-present";

export type CommunicationAttachment = {
  documentId: string;
  label: string;
  fileName: string;
  documentNumber: number | null;
  storagePath: string | null;
  mimeType: string | null;
  visibility: string | null;
  uploadedBy: string | null;
  authorized: boolean;
};

export type CommunicationDirection = "incoming" | "outgoing" | "unknown";

export type CommunicationRow = {
  id: string;
  number: string;
  conversationId: string;
  subject: string;
  threadKey: string;
  threadHeading: string;
  createdAt: string;
  deliveredAt: string | null;
  direction: CommunicationDirection;
  sender: string;
  transcriptWho: string;
  recipient: string;
  body: string;
  transcriptText: string;
  transcriptOmitted: boolean;
  categories: string[];
  attachments: CommunicationAttachment[];
  deliveryLines: string[];
  recordedLabel: string;
};

export type CommunicationThread = {
  heading: string;
  rows: CommunicationRow[];
};

export type CommunicationRecordModel = {
  caseLabel: string;
  parties: string[];
  timezone: string;
  generatedAtIso: string;
  generatedLabel: string;
  reportingPeriod: string;
  messageSpan: string;
  filterLines: { label: string; value: string }[];
  completeness: string;
  categoryNotice: string | null;
  rows: CommunicationRow[];
  threads: CommunicationThread[];
};

export type EvidenceRef = { label: string; page: number };

export function compareCommunicationRows(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string }
): number {
  const left = new Date(a.createdAt).getTime();
  const right = new Date(b.createdAt).getTime();
  const aMs = Number.isNaN(left) ? 0 : left;
  const bMs = Number.isNaN(right) ? 0 : right;
  return aMs - bMs || a.id.localeCompare(b.id);
}

/** Recipient text from fields stored on the message. Conversation membership is not a recipient. */
export function recipientLabel(input: {
  recipientEmail?: string | null;
  recipientCc?: string | null;
} | null): string {
  const email = input?.recipientEmail?.trim() ?? "";
  const cc = input?.recipientCc?.trim() ?? "";
  if (!email && !cc) return "Not recorded";
  if (email && cc) return `${email}\nCc: ${cc}`;
  if (email) return email;
  return `Cc: ${cc}`;
}

export type ExchangeExclusion = "draft" | "sage" | "self_forward" | "third_party";

/** Whether a stored message is a parent-to-parent exchange. Does not read message wording. */
export function classifyCommunication(input: {
  status: string | null;
  deliveryStatus: string | null;
  deliveredAt: string | null;
  senderIsParent: boolean;
  selfForward: boolean;
  sageOrJournal: boolean;
  direction?: string | null;
}): { include: boolean; exclusion: ExchangeExclusion | null } {
  if (input.sageOrJournal) return { include: false, exclusion: "sage" };
  if (input.selfForward) return { include: false, exclusion: "self_forward" };
  const incoming = (input.direction ?? "").trim().toLowerCase() === "incoming";
  const passed = incoming
    ? receivedIncoming(input.status, input.deliveryStatus)
    : passedStatus(input.status, input.deliveryStatus, input.deliveredAt);
  if (!passed) return { include: false, exclusion: "draft" };
  if (!input.senderIsParent) return { include: false, exclusion: "third_party" };
  return { include: true, exclusion: null };
}

/** Incoming receipt is not decided by private holds, notification timing, or whether Messages was opened. */
function receivedIncoming(status: string | null, deliveryStatus: string | null): boolean {
  const current = (status ?? "").toLowerCase();
  if (["draft", "pending_approval", "ai_processing", "failed"].includes(current)) return false;
  const delivery = (deliveryStatus ?? "").toLowerCase();
  if (delivery === "blocked" || delivery === "send_failed" || delivery === "transmission_uncertain") return false;
  return true;
}

function passedStatus(status: string | null, deliveryStatus: string | null, deliveredAt: string | null): boolean {
  const current = (status ?? "").toLowerCase();
  if (["draft", "pending", "pending_approval", "ai_processing", "failed"].includes(current)) return false;
  const delivery = (deliveryStatus ?? "").toLowerCase();
  if (
    delivery === "pending" ||
    delivery === "sending" ||
    delivery === "buffered" ||
    delivery === "blocked" ||
    delivery === "send_failed" ||
    delivery === "transmission_uncertain" ||
    delivery === "scheduled"
  ) {
    return false;
  }
  if (delivery === "delivered" || deliveredAt != null) return true;
  return current === "sent" || current === "received" || current === "delivered" || current === "approved";
}

export function storedDirection(value: string | null | undefined): CommunicationDirection {
  const direction = (value ?? "").trim().toLowerCase();
  if (direction === "incoming" || direction === "outgoing") return direction;
  return "unknown";
}

export function directionLabel(direction: CommunicationDirection): string {
  if (direction === "incoming") return "Incoming";
  if (direction === "outgoing") return "Outgoing";
  return "Not recorded";
}

export function subjectText(subject: string | null | undefined): string {
  const stored = subject?.trim() ?? "";
  return stored || "No subject recorded";
}

export function approvedCategoryText(categoryIds: Iterable<string>): string {
  const labels = [...categoryIds]
    .map((id) => recordCategoryLabel(id))
    .filter((label): label is string => Boolean(label))
    .sort((a, b) => a.localeCompare(b));
  return labels.join("; ");
}

/** Timestamp with a numeric offset so spreadsheet apps keep the zone. */
export function formatStamp(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const zone = safeZone(timeZone);
  const options: Intl.DateTimeFormatOptions = {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  };
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", options).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-US", { ...options, timeZoneName: "short" }).formatToParts(date);
  }
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const offset = (get("timeZoneName") || zone).replace("GMT", "UTC");
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")} ${offset}`;
}

export function sentStamp(row: CommunicationRow, timeZone: string): string {
  if (row.direction !== "outgoing") return "";
  return formatStamp(row.createdAt, timeZone);
}

export function receivedStamp(row: CommunicationRow, timeZone: string): string {
  if (row.direction !== "incoming" || !row.deliveredAt) return "";
  return formatStamp(row.deliveredAt, timeZone);
}

export function deliveredStamp(row: CommunicationRow, timeZone: string): string {
  if (!row.deliveredAt) return "";
  return formatStamp(row.deliveredAt, timeZone);
}

export function dateCell(row: CommunicationRow, timeZone: string): string {
  const lines = [`Recorded ${row.recordedLabel || formatWhen(row.createdAt, timeZone)}`];
  if (row.deliveredAt) lines.push(`Delivered ${formatWhen(row.deliveredAt, timeZone)}`);
  return lines.join("\n");
}

export function csvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export const CSV_HEADERS = [
  "Message ID",
  "Conversation ID",
  "Subject",
  "Recorded timestamp",
  "Sent timestamp",
  "Received timestamp",
  "Delivered timestamp",
  "Sender",
  "Recipient",
  "Direction",
  "Original message body",
  "Attachments",
  "Category",
] as const;

export function communicationCsv(model: CommunicationRecordModel): string {
  const lines = [CSV_HEADERS.map((header) => csvField(header)).join(",")];
  for (const row of model.rows) {
    const values = [
      row.number,
      row.conversationId,
      row.subject,
      formatStamp(row.createdAt, model.timezone),
      sentStamp(row, model.timezone),
      receivedStamp(row, model.timezone),
      deliveredStamp(row, model.timezone),
      row.sender,
      row.recipient,
      directionLabel(row.direction),
      row.body,
      csvAttachmentCell(row),
      approvedCategoryText(row.categories),
    ];
    lines.push(values.map((value) => csvField(value)).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function evidenceLabel(start: number, end: number): string {
  return start === end ? `p. ${start}` : `pp. ${start}–${end}`;
}

function attachmentDocumentLabel(number: number | null): string {
  if (number == null || !Number.isFinite(number)) return "Document number not assigned";
  return `DOC-${String(Math.trunc(number)).padStart(3, "0")}`;
}

function csvAttachmentCell(row: CommunicationRow): string {
  if (row.attachments.length === 0) return "No attachment";
  return row.attachments
    .map((attachment) => {
      const id = attachmentDocumentLabel(attachment.documentNumber);
      const name = attachment.fileName.trim() || "Untitled file";
      const status =
        attachment.authorized && attachment.storagePath?.trim() ? "Available" : "Attachment unavailable";
      return `${id} | ${name} | ${status}`;
    })
    .join("\n");
}

export function planEvidence(
  ledgerPages: number,
  files: {
    records: string[];
    pages: number;
    documentLabel?: string | null;
    unavailable?: boolean;
    embedded?: boolean;
  }[]
): Map<string, EvidenceRef[]> {
  const map = new Map<string, EvidenceRef[]>();
  let page = Math.max(ledgerPages, 0) + 1;
  for (const file of files) {
    const id = file.documentLabel?.trim() || "Document number not assigned";
    if (file.unavailable || file.pages < 1) {
      const ref = { label: `${id}\nAttachment unavailable`, page: 0 };
      for (const record of file.records) {
        const list = map.get(record) ?? [];
        list.push(ref);
        map.set(record, list);
      }
      continue;
    }
    const start = page;
    const end = page + file.pages - 1;
    page = end + 1;
    const placed = file.embedded !== false;
    const label = placed
      ? `${id}, ${evidenceLabel(start, end)}`
      : `${id}\nCould not be placed in the PDF. The original file is in the download bundle.`;
    const ref = { label, page: placed ? start : 0 };
    for (const record of file.records) {
      const list = map.get(record) ?? [];
      list.push(ref);
      map.set(record, list);
    }
  }
  return map;
}

export function evidenceLines(
  row: CommunicationRow,
  planned: Map<string, EvidenceRef[]> | null
): { text: string; targetPage: number | null }[] {
  const plannedLines: { text: string; targetPage: number | null }[] = planned
    ? (planned.get(row.number) ?? []).map((ref) => ({
        text: ref.label,
        targetPage: ref.page > 0 ? ref.page : null,
      }))
    : [];
  if (row.attachments.length === 0) {
    if (plannedLines.length > 0) return plannedLines;
    return [{ text: "No attachment", targetPage: null }];
  }
  if (!planned) {
    return row.attachments.map((attachment) => ({
      text: `${attachmentDocumentLabel(attachment.documentNumber)}\nAttachments excluded from this export`,
      targetPage: null,
    }));
  }
  const lines = [...plannedLines];
  for (const attachment of row.attachments) {
    if (attachment.authorized) continue;
    lines.push({
      text: `${attachmentDocumentLabel(attachment.documentNumber)}\nAttachment unavailable`,
      targetPage: null,
    });
  }
  if (lines.length === 0) {
    return row.attachments.map((attachment) => ({
      text: `${attachmentDocumentLabel(attachment.documentNumber)}\nAttachment unavailable`,
      targetPage: null,
    }));
  }
  return lines;
}

export function verificationPayload(
  model: CommunicationRecordModel,
  layout: "table" | "transcript",
  includeAttachments: boolean
): string {
  return JSON.stringify({
    case: model.caseLabel,
    layout,
    timezone: model.timezone,
    generatedAt: model.generatedAtIso,
    reportingPeriod: model.reportingPeriod,
    includeAttachments,
    filters: model.filterLines,
    messages: model.rows.map((row) => ({
      number: row.number,
      id: row.id,
      conversationId: row.conversationId,
      subject: row.subject,
      createdAt: row.createdAt,
      deliveredAt: row.deliveredAt,
      direction: row.direction,
      sender: row.sender,
      recipient: row.recipient,
      body: row.body,
      categories: row.categories,
      attachments: row.attachments.map((attachment) => attachment.documentId),
    })),
  });
}
