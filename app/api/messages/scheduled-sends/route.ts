import { NextRequest, NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { confirmHeldScheduledSends, cancelScheduledSend } from "@/lib/communication/scheduled-sends";
import { loadActiveCoolOff } from "@/lib/communication/cool-off";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = getServiceRoleClient();
  const { data, error } = await admin
    .from("scheduled_outgoing_sends")
    .select("id, case_id, approved_text, scheduled_for, status, hold_reason, last_error, conversation_id")
    .eq("user_id", user.id)
    .in("status", ["scheduled", "held", "sending"])
    .order("scheduled_for", { ascending: true });
  if (error) {
    if (/scheduled_outgoing_sends/.test(error.message)) {
      return NextResponse.json({ sends: [] });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ sends: data ?? [] });
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    id?: string;
    confirm_held?: boolean;
  };
  const admin = getServiceRoleClient();
  if (body.action === "cancel" && body.id) {
    const cancelled = await cancelScheduledSend(admin, { userId: user.id, id: body.id });
    return NextResponse.json({ cancelled });
  }
  if (body.action === "confirm_held" || body.confirm_held === true) {
    if (await loadActiveCoolOff(admin, user.id)) {
      return NextResponse.json({ error: "End the break before confirming held messages." }, { status: 409 });
    }
    const confirmed = await confirmHeldScheduledSends(admin, user.id);
    return NextResponse.json({ confirmed });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
