export type ParsedMime = {
  text: string;
  html: string | null;
  subject: string | null;
  from: string | null;
  to: string | null;
  cc: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  date: string | null;
  attachments: { fileName: string; mimeType: string; bytes: Buffer }[];
};

function decodeBase64Url(value: string): Buffer {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64");
}

function headerMap(rawHeaders: string): Map<string, string> {
  const unfolded = rawHeaders.replace(/\r\n[ \t]/g, " ").replace(/\n[ \t]/g, " ");
  const headers = new Map<string, string>();
  for (const line of unfolded.split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index <= 0) continue;
    const name = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    headers.set(name, headers.has(name) ? `${headers.get(name)} ${value}` : value);
  }
  return headers;
}

function decodePartBody(body: string, encoding: string): Buffer {
  const normalized = encoding.toLowerCase();
  if (normalized === "base64") return Buffer.from(body.replace(/\s+/g, ""), "base64");
  if (normalized === "quoted-printable") {
    const text = body
      .replace(/=\r?\n/g, "")
      .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    return Buffer.from(text, "binary");
  }
  return Buffer.from(body, "utf8");
}

function splitMultipart(body: string, boundary: string): string[] {
  const marker = `--${boundary}`;
  return body
    .split(marker)
    .map((part) => part.replace(/^\r?\n/, "").replace(/\r?\n$/, ""))
    .filter((part) => part && part !== "--" && !part.startsWith("--"));
}

function parseEntity(raw: string, attachments: ParsedMime["attachments"], texts: { plain: string[]; html: string[] }): void {
  const split = raw.split(/\r?\n\r?\n/);
  const headers = headerMap(split[0] ?? "");
  const body = split.slice(1).join("\n\n");
  const contentType = headers.get("content-type") ?? "text/plain";
  const disposition = headers.get("content-disposition") ?? "";
  const encoding = headers.get("content-transfer-encoding") ?? "7bit";
  const boundary = contentType.match(/boundary="?([^";]+)"?/i)?.[1];
  if (boundary && /multipart\//i.test(contentType)) {
    for (const part of splitMultipart(body, boundary)) parseEntity(part, attachments, texts);
    return;
  }
  const fileName =
    disposition.match(/filename\*?=(?:UTF-8''|")?([^\";]+)/i)?.[1] ??
    contentType.match(/name\*?=(?:UTF-8''|")?([^\";]+)/i)?.[1] ??
    null;
  const bytes = decodePartBody(body, encoding);
  if (fileName || /attachment/i.test(disposition)) {
    attachments.push({
      fileName: decodeURIComponent((fileName ?? "attachment").replace(/"/g, "").trim()) || "attachment",
      mimeType: contentType.split(";")[0]?.trim() || "application/octet-stream",
      bytes,
    });
    return;
  }
  if (/text\/html/i.test(contentType)) texts.html.push(bytes.toString("utf8"));
  else if (/text\/plain/i.test(contentType) || !contentType) texts.plain.push(bytes.toString("utf8"));
}

export function parseRfc822(raw: Buffer | string): ParsedMime {
  const source = typeof raw === "string" ? raw : raw.toString("utf8");
  const split = source.split(/\r?\n\r?\n/);
  const headers = headerMap(split[0] ?? "");
  const attachments: ParsedMime["attachments"] = [];
  const texts = { plain: [] as string[], html: [] as string[] };
  parseEntity(source, attachments, texts);
  return {
    text: texts.plain.join("\n\n").trim() || texts.html.join("\n\n").replace(/<[^>]+>/g, " ").trim(),
    html: texts.html[0] ?? null,
    subject: headers.get("subject") ?? null,
    from: headers.get("from") ?? null,
    to: headers.get("to") ?? null,
    cc: headers.get("cc") ?? null,
    messageId: headers.get("message-id") ?? null,
    inReplyTo: headers.get("in-reply-to") ?? null,
    references: headers.get("references") ?? null,
    date: headers.get("date") ?? null,
    attachments,
  };
}

export function decodeGmailRaw(raw: string): Buffer {
  return decodeBase64Url(raw);
}

export function encodeGmailRaw(raw: Buffer | string): string {
  return Buffer.from(raw).toString("base64url");
}

export function buildPlainMime(input: {
  from: string;
  to: string;
  subject: string;
  body: string;
  messageId: string;
  inReplyTo?: string | null;
  references?: string | null;
}): string {
  const headers = [
    `From: ${input.from}`,
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    `Message-ID: ${input.messageId}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  if (input.inReplyTo) headers.push(`In-Reply-To: ${input.inReplyTo}`);
  if (input.references) headers.push(`References: ${input.references}`);
  return `${headers.join("\r\n")}\r\n\r\n${input.body.replace(/\r?\n/g, "\r\n")}`;
}
