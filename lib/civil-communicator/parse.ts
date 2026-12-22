/**
 * Structural parser for observed Civil Communicator notification emails.
 * Identifiers are taken only from labeled metadata fields, never from the first
 * matching number in the body or from reviewer comments.
 */

export const CIVIL_COMMUNICATOR_SERVICE_ADDRESSES = [
  "response@cc-messaging.com",
  "no-reply@cc-messaging.com",
] as const;

export const CIVIL_COMMUNICATOR_OBSERVED_CATEGORIES = [
  { category: "Finance", subcategory: "Expenses" },
  { category: "Legal", subcategory: "Conferral" },
] as const;

export type CivilCommunicatorParsedNotice = {
  kind:
    | "incoming_coparent"
    | "accepted"
    | "revised"
    | "rejected"
    | "unknown";
  communicationBody: string | null;
  authorName: string | null;
  commId: string | null;
  conversationId: string | null;
  category: string | null;
  subcategory: string | null;
  subject: string | null;
  fileReferenced: boolean | null;
  replyByCommId: boolean;
  replyByEmail: boolean;
  reviewAction: string | null;
  reviewCodes: string[];
  reviewComment: string | null;
  forwardedWording: string | null;
  forwarded: boolean | null;
  minorRevision: boolean;
};

const METADATA_LABELS = [
  "conversation id",
  "comm id",
  "category",
  "sub-category",
  "subcategory",
  "subject",
  "from",
  "file referenced",
  "file",
] as const;

const REVIEW_LABELS = ["review action", "review code", "review comment", "forwarded"] as const;

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

export function civilCommunicatorHtmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*(p|div|tr|h[1-6]|li|table|section)\s*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function civilCommunicatorPlainText(input: {
  text?: string | null;
  html?: string | null;
}): string {
  const plain = (input.text ?? "").replace(/\r\n/g, "\n").trim();
  const html = (input.html ?? "").trim();
  const labeled = /(?:^|\n)\s*(?:comm id|conversation id|review action)\s*:/i;
  if (plain && labeled.test(plain)) return plain;
  if (html) return civilCommunicatorHtmlToText(html);
  return plain;
}

function normalizeLabel(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function splitLabel(line: string): { label: string; value: string } | null {
  const match = line.match(/^\s*([A-Za-z][A-Za-z0-9 /-]{1,40})\s*:\s*(.*)$/);
  if (!match) return null;
  return { label: normalizeLabel(match[1] ?? ""), value: (match[2] ?? "").trim() };
}

function isMetadataLabel(label: string): boolean {
  return (METADATA_LABELS as readonly string[]).includes(label);
}

function isReviewLabel(label: string): boolean {
  return (REVIEW_LABELS as readonly string[]).includes(label);
}

function fileFlag(value: string | null): boolean | null {
  const text = (value ?? "").trim().toLowerCase();
  if (!text) return null;
  if (text === "no" || text === "none") return false;
  if (text === "yes") return true;
  return null;
}

function collectBlock(lines: string[], start: number, stop: (label: string) => boolean): {
  value: string;
  next: number;
} {
  const collected: string[] = [];
  let index = start;
  while (index < lines.length) {
    const parsed = splitLabel(lines[index] ?? "");
    if (parsed && stop(parsed.label)) break;
    collected.push(lines[index] ?? "");
    index += 1;
  }
  return { value: collected.join("\n").trim(), next: index };
}

function readLabeledFields(lines: string[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (let index = 0; index < lines.length; index += 1) {
    const parsed = splitLabel(lines[index] ?? "");
    if (!parsed || !isMetadataLabel(parsed.label)) continue;
    if (parsed.value) {
      fields[parsed.label] = parsed.value;
      continue;
    }
    const block = collectBlock(lines, index + 1, (label) => isMetadataLabel(label) || isReviewLabel(label));
    if (block.value) fields[parsed.label] = block.value.split("\n")[0]?.trim() ?? "";
    index = block.next - 1;
  }
  return fields;
}

function emptyNotice(): CivilCommunicatorParsedNotice {
  return {
    kind: "unknown",
    communicationBody: null,
    authorName: null,
    commId: null,
    conversationId: null,
    category: null,
    subcategory: null,
    subject: null,
    fileReferenced: null,
    replyByCommId: false,
    replyByEmail: false,
    reviewAction: null,
    reviewCodes: [],
    reviewComment: null,
    forwardedWording: null,
    forwarded: null,
    minorRevision: false,
  };
}

function applyMetadata(
  notice: CivilCommunicatorParsedNotice,
  fields: Record<string, string>
): CivilCommunicatorParsedNotice {
  const fileValue = fields["file referenced"] ?? fields.file ?? null;
  return {
    ...notice,
    commId: fields["comm id"] ?? notice.commId,
    conversationId: fields["conversation id"] ?? notice.conversationId,
    category: fields.category ?? notice.category,
    subcategory: fields["sub-category"] ?? fields.subcategory ?? notice.subcategory,
    subject: fields.subject ?? notice.subject,
    authorName: fields.from ?? notice.authorName,
    fileReferenced: fileFlag(fileValue) ?? notice.fileReferenced,
  };
}

function parseReview(lines: string[]): CivilCommunicatorParsedNotice {
  const notice = emptyNotice();
  let action = "";
  let codes: string[] = [];
  let comment = "";
  let forwarded = "";
  let metadataStart = -1;
  let lastReviewEnd = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const parsed = splitLabel(lines[index] ?? "");
    if (!parsed) continue;
    if (parsed.label === "review action") {
      if (parsed.value) {
        action = parsed.value;
        lastReviewEnd = index + 1;
        continue;
      }
      const next = lines.slice(index + 1).findIndex((line) => line.trim());
      action = next >= 0 ? (lines[index + 1 + next] ?? "").trim() : "";
      index = next >= 0 ? index + 1 + next : index;
      lastReviewEnd = index + 1;
      continue;
    }
    if (parsed.label === "review code") {
      const rest = collectBlock(
        lines,
        index + 1,
        (label) => isReviewLabel(label) || isMetadataLabel(label)
      );
      codes = [parsed.value, rest.value]
        .join("\n")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      index = rest.next - 1;
      lastReviewEnd = index + 1;
      continue;
    }
    if (parsed.label === "review comment") {
      const rest = collectBlock(lines, index + 1, (label) => label === "forwarded" || isReviewLabel(label));
      comment = [parsed.value, rest.value].filter(Boolean).join("\n").trim();
      index = rest.next - 1;
      lastReviewEnd = index + 1;
      continue;
    }
    if (parsed.label === "forwarded") {
      const rest = collectBlock(lines, index + 1, (label) => isMetadataLabel(label));
      forwarded = [parsed.value, rest.value].filter(Boolean).join("\n").trim();
      metadataStart = rest.next;
      index = rest.next - 1;
      lastReviewEnd = index + 1;
    }
  }

  if (metadataStart < 0) {
    metadataStart = lines.findIndex((line, index) => {
      if (index < lastReviewEnd) return false;
      const parsed = splitLabel(line);
      return Boolean(parsed && isMetadataLabel(parsed.label));
    });
    if (metadataStart < 0) metadataStart = lines.length;
  }
  const metadata = readLabeledFields(lines.slice(metadataStart));
  const actionKey = action.toLowerCase();
  const rejectedForward =
    /^rejected\b/i.test(forwarded) && /not forwarded/i.test(forwarded);
  const kind =
    actionKey === "accepted" ? "accepted" : actionKey === "revised" ? "revised" : actionKey === "rejected" ? "rejected" : "unknown";

  return applyMetadata(
    {
      ...notice,
      kind,
      reviewAction: action || null,
      reviewCodes: codes,
      reviewComment: comment || null,
      forwardedWording: rejectedForward ? null : forwarded || null,
      forwarded: forwarded ? !rejectedForward : kind === "rejected" ? false : null,
      minorRevision: codes.some((code) => /minor revision/i.test(code)),
      replyByCommId: lines.some((line) => /reply to comm id/i.test(line)),
    },
    metadata
  );
}

function parseIncoming(lines: string[]): CivilCommunicatorParsedNotice {
  const firstMeta = lines.findIndex((line) => {
    const parsed = splitLabel(line);
    return Boolean(parsed && isMetadataLabel(parsed.label));
  });
  if (firstMeta < 0) return emptyNotice();
  const body = lines.slice(0, firstMeta).join("\n").trim();
  const fields = readLabeledFields(lines.slice(firstMeta));
  if (!body || !fields["comm id"] || !fields.from) return emptyNotice();
  const howTo = lines.join("\n");
  return applyMetadata(
    {
      ...emptyNotice(),
      kind: "incoming_coparent",
      communicationBody: body,
      replyByCommId: /reply to comm id/i.test(howTo),
      replyByEmail: /reply to this email notification/i.test(howTo),
    },
    fields
  );
}

export function parseCivilCommunicatorNotice(input: {
  subject?: string | null;
  text?: string | null;
  html?: string | null;
}): CivilCommunicatorParsedNotice {
  const text = civilCommunicatorPlainText(input);
  const lines = text.split("\n").map((line) => line.replace(/\u00a0/g, " ").trimEnd());
  const joined = lines.join("\n");
  if (/review action report/i.test(joined) || /(?:^|\n)\s*review action\s*:/i.test(joined)) {
    return parseReview(lines);
  }
  return parseIncoming(lines);
}

export function isCivilCommunicatorServiceAddress(email: string | null | undefined): boolean {
  const value = (email ?? "").trim().toLowerCase();
  return (CIVIL_COMMUNICATOR_SERVICE_ADDRESSES as readonly string[]).includes(value);
}
