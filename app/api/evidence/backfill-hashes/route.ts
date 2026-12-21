import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { isPendingHash, isSha256Hex, sha256Hex } from "@/lib/evidence/hash";

export async function POST(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { confirm?: unknown };
  if (body.confirm !== true) {
    return NextResponse.json(
      { error: "Historical hash backfill requires explicit confirmation." },
      { status: 400 }
    );
  }
  const { data, error } = await auth.admin
    .from("documents")
    .select("id, storage_path, content_hash")
    .eq("case_id", auth.caseId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let updated = 0;
  let failed = 0;
  for (const row of (data ?? []) as { id: string; storage_path: string; content_hash: string }[]) {
    if (!isPendingHash(row.content_hash) || !row.storage_path) continue;
    const downloaded = await auth.admin.storage.from("documents").download(row.storage_path);
    if (downloaded.error || !downloaded.data) {
      failed += 1;
      continue;
    }
    const bytes = Buffer.from(await downloaded.data.arrayBuffer());
    const hash = sha256Hex(bytes);
    if (!isSha256Hex(hash)) {
      failed += 1;
      continue;
    }
    const hashed = await auth.admin
      .from("documents")
      .update({ content_hash: hash })
      .eq("id", row.id)
      .eq("case_id", auth.caseId)
      .eq("content_hash", row.content_hash);
    if (hashed.error) failed += 1;
    else updated += 1;
  }
  return NextResponse.json({ updated, failed });
}
