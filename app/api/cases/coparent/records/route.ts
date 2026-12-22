import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { canCorrectTestExclusion, restoreTestRecords } from "@/lib/cases/coparent-identity";

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const [messages, documents] = await Promise.all([
    auth.admin
      .from("messages")
      .select("id, created_at, direction, original_content, sender_id, sender_external_email, record_exclusion_reason")
      .eq("case_id", auth.caseId)
      .order("created_at", { ascending: false })
      .limit(200),
    auth.admin
      .from("documents")
      .select("id, created_at, title, file_name, record_exclusion_reason")
      .eq("case_id", auth.caseId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const messageRows = ((messages.data ?? []) as {
    id: string;
    created_at: string;
    direction: string | null;
    original_content: string | null;
    sender_external_email: string | null;
    record_exclusion_reason: string | null;
  }[]).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    direction: row.direction,
    sender: row.sender_external_email,
    snippet: (row.original_content ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
    excluded: Boolean((row.record_exclusion_reason ?? "").trim()),
    exclusionReason: (row.record_exclusion_reason ?? "").trim() || null,
    restorable: canCorrectTestExclusion(row.record_exclusion_reason),
  }));

  const documentRows = documents.error
    ? []
    : ((documents.data ?? []) as {
        id: string;
        created_at: string;
        title: string | null;
        file_name: string | null;
        record_exclusion_reason?: string | null;
      }[]).map((row) => ({
        id: row.id,
        createdAt: row.created_at,
        title: (row.title ?? "").trim() || row.file_name || "Document",
        excluded: Boolean((row.record_exclusion_reason ?? "").trim()),
        exclusionReason: (row.record_exclusion_reason ?? "").trim() || null,
        restorable: canCorrectTestExclusion(row.record_exclusion_reason),
      }));

  return NextResponse.json({ messages: messageRows, documents: documentRows });
}

export async function POST(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action !== "restore") {
    return NextResponse.json({ error: "Use an explicit restore action to correct a report exclusion." }, { status: 400 });
  }
  const restored = await restoreTestRecords(auth.admin, {
    caseId: auth.caseId,
    actorId: auth.userId,
    correctionReason: typeof body.correctionReason === "string" ? body.correctionReason : "",
    messageIds: Array.isArray(body.messageIds)
      ? body.messageIds.filter((value): value is string => typeof value === "string")
      : [],
    documentIds: Array.isArray(body.documentIds)
      ? body.documentIds.filter((value): value is string => typeof value === "string")
      : [],
  });
  if (!restored.ok) return NextResponse.json({ error: restored.error }, { status: restored.status });
  return NextResponse.json({
    restoredMessages: restored.messages,
    restoredDocuments: restored.documents,
    evidenceDeleted: false,
  });
}
