import { NextRequest, NextResponse } from "next/server";
import { requireCaseParent } from "@/lib/auth/case-parent";
import { isMissingRelation } from "@/lib/record/record-categories";
import { CIVIL_COMMUNICATOR_SERVICE_ADDRESSES } from "@/lib/civil-communicator/parse";
import { isStandardCivilCommunicatorSender } from "@/lib/communication/channel-ui";
import type { getServiceRoleClient } from "@/lib/supabase/server";

async function ensureStandardSenders(
  admin: ReturnType<typeof getServiceRoleClient>,
  caseId: string,
  userId: string
) {
  const existing = await admin.from("civil_communicator_senders").select("email").eq("case_id", caseId);
  if (existing.error) return existing.error;
  const have = new Set(
    ((existing.data ?? []) as { email?: string }[]).map((row) => (row.email ?? "").trim().toLowerCase()).filter(Boolean)
  );
  for (const email of CIVIL_COMMUNICATOR_SERVICE_ADDRESSES) {
    if (have.has(email)) continue;
    const inserted = await admin.from("civil_communicator_senders").insert({
      case_id: caseId,
      email,
      confirmed_by: userId,
    });
    if (inserted.error && !/duplicate key/i.test(inserted.error.message)) return inserted.error;
  }
  return null;
}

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
  const defaultsError = await ensureStandardSenders(auth.admin, auth.caseId, auth.userId);
  if (defaultsError) {
    if (isMissingRelation(defaultsError)) {
      return NextResponse.json({ error: "Civil Communicator senders are not available yet." }, { status: 503 });
    }
    return NextResponse.json({ error: defaultsError.message }, { status: 500 });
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

export async function DELETE(request: NextRequest) {
  const auth = await requireCaseParent();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = (await request.json().catch(() => ({}))) as { id?: unknown; email?: unknown };
  const id = typeof body.id === "string" ? body.id.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (isStandardCivilCommunicatorSender(email) || id.startsWith("default:")) {
    return NextResponse.json({ error: "The standard Civil Communicator senders stay in place." }, { status: 400 });
  }
  if (!id) return NextResponse.json({ error: "Choose a sender to remove." }, { status: 400 });
  const deleted = await auth.admin
    .from("civil_communicator_senders")
    .delete()
    .eq("case_id", auth.caseId)
    .eq("id", id);
  if (deleted.error) return NextResponse.json({ error: deleted.error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
