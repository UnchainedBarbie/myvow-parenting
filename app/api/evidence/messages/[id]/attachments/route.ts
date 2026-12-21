import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { EVIDENCE_BUCKET, loadCapturedOriginal } from "@/lib/evidence/store";
import { evidenceHashMatches } from "@/lib/evidence/hash";
import { documentDownloadPath } from "@/lib/documents-files";
import { parseRfc822 } from "@/lib/gmail/mime";

type ListedAttachment = {
  kind: "original" | "document";
  label: string;
  href: string;
};

function safeName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim() || "attachment";
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const message = await auth.admin
    .from("messages")
    .select("id, case_id")
    .eq("id", params.id)
    .eq("case_id", auth.caseId)
    .maybeSingle();
  if (!message.data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const original = await loadCapturedOriginal(auth.admin, {
    caseId: auth.caseId,
    messageId: params.id,
  });
  const originalAttachments = original.available
    ? await originalAttachmentList(auth.admin, original.storagePath, original.sha256, params.id)
    : [];
  const originalNames = new Set(originalAttachments.map((item) => item.label.trim().toLowerCase()));
  const documents = (await documentAttachments(auth.admin, params.id)).filter(
    (item) => !originalNames.has(item.label.trim().toLowerCase())
  );
  const attachments: ListedAttachment[] = [...originalAttachments, ...documents];

  const download = request.nextUrl.searchParams.get("download");
  const index = request.nextUrl.searchParams.get("index");
  if (download === "1" && index != null) {
    const chosen = Number(index);
    if (!Number.isInteger(chosen) || chosen < 0 || !original.available) {
      return NextResponse.json({ error: "The original attachment could not be downloaded." }, { status: 404 });
    }
    const file = await auth.admin.storage.from(EVIDENCE_BUCKET).download(original.storagePath);
    if (file.error || !file.data) {
      return NextResponse.json({ error: "The original attachment could not be downloaded." }, { status: 404 });
    }
    const bytes = Buffer.from(await file.data.arrayBuffer());
    const checked = evidenceHashMatches(bytes, original.sha256);
    if (!checked.matches) {
      return NextResponse.json(
        { error: "The stored original does not match its recorded SHA-256 hash." },
        { status: 409 }
      );
    }
    const parsed = parseRfc822(bytes).attachments[chosen];
    if (!parsed) {
      return NextResponse.json({ error: "The original attachment could not be downloaded." }, { status: 404 });
    }
    const name = safeName(parsed.fileName);
    return new NextResponse(new Uint8Array(parsed.bytes), {
      headers: {
        "Content-Type": parsed.mimeType || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${name}"`,
        "X-Evidence-Kind": "original_attachment",
      },
    });
  }

  return NextResponse.json({ attachments });
}

async function originalAttachmentList(
  admin: Parameters<typeof loadCapturedOriginal>[0],
  storagePath: string,
  sha256: string | null,
  messageId: string
): Promise<ListedAttachment[]> {
  const file = await admin.storage.from(EVIDENCE_BUCKET).download(storagePath);
  if (file.error || !file.data) return [];
  const bytes = Buffer.from(await file.data.arrayBuffer());
  if (!evidenceHashMatches(bytes, sha256).matches) return [];
  return parseRfc822(bytes).attachments.map((attachment, index) => ({
    kind: "original" as const,
    label: attachment.fileName || `Attachment ${index + 1}`,
    href: `/api/evidence/messages/${encodeURIComponent(messageId)}/attachments?index=${index}&download=1`,
  }));
}

async function documentAttachments(
  admin: Parameters<typeof loadCapturedOriginal>[0],
  messageId: string
): Promise<ListedAttachment[]> {
  const { data: links } = await admin.from("message_documents").select("document_id").eq("message_id", messageId);
  const ids = (links ?? [])
    .map((row) => (row as { document_id?: string }).document_id)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];
  const { data: docs } = await admin.from("documents").select("id, file_name").in("id", ids);
  const listed: ListedAttachment[] = [];
  for (const row of docs ?? []) {
    const doc = row as { id?: string; file_name?: string | null };
    if (!doc.id) continue;
    listed.push({
      kind: "document",
      label: (doc.file_name ?? "").trim() || "Attachment",
      href: documentDownloadPath(doc.id),
    });
  }
  return listed;
}
