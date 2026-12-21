import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { EVIDENCE_BUCKET, loadCapturedOriginal } from "@/lib/evidence/store";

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
  if (!original.available) {
    return NextResponse.json({
      available: false,
      sourceStatus: original.sourceStatus,
      kind: "original_email",
    });
  }

  if (request.nextUrl.searchParams.get("download") === "1") {
    const file = await auth.admin.storage.from(EVIDENCE_BUCKET).download(original.storagePath);
    if (file.error || !file.data) {
      return NextResponse.json({ error: "The original email could not be downloaded." }, { status: 404 });
    }
    const bytes = Buffer.from(await file.data.arrayBuffer());
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": "message/rfc822",
        "Content-Disposition": `attachment; filename="${params.id}-original.eml"`,
        "X-Evidence-SHA256": original.sha256 ?? "",
        "X-Evidence-Kind": "original_email",
      },
    });
  }

  return NextResponse.json({
    available: true,
    kind: "original_email",
    sourceStatus: original.sourceStatus,
    provider: original.provider,
    rfcMessageId: original.rfcMessageId,
    sha256: original.sha256,
  });
}
