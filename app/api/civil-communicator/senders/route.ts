import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { isMissingRelation } from "@/lib/record/record-categories";

export async function GET() {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { data, error } = await auth.admin
    .from("civil_communicator_senders")
    .select("id, email, confirmed_at")
    .eq("case_id", auth.caseId)
    .order("confirmed_at", { ascending: true });
  if (error) {
    if (isMissingRelation(error)) return NextResponse.json({ senders: [], migrationRequired: true });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ senders: data ?? [], migrationRequired: false });
}

export async function POST(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid sender address." }, { status: 400 });
  }
  const inserted = await auth.admin.from("civil_communicator_senders").insert({
    case_id: auth.caseId,
    email,
    confirmed_by: auth.userId,
  });
  if (inserted.error) {
    if (/duplicate key/i.test(inserted.error.message)) {
      return NextResponse.json({ ok: true, email });
    }
    return NextResponse.json({ error: inserted.error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, email });
}
