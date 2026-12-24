import { NextRequest, NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { endCoolOffEarly, loadActiveCoolOff } from "@/lib/communication/cool-off";
import { holdScheduledSendsForBreak } from "@/lib/communication/scheduled-sends";
import { releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";

const MAX_HOURS = 48;

export async function GET() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const admin = getServiceRoleClient();
    const active = await loadActiveCoolOff(admin, user.id);
    if (!active) {
      return NextResponse.json({ active: null });
    }

    return NextResponse.json({
      active: {
        id: active.id,
        starts_at: active.starts_at,
        ends_at: active.ends_at,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load cool-off" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const admin = getServiceRoleClient();

    if (body.end_early === true) {
      await endCoolOffEarly(admin, user.id);
      await releaseHeldNotificationsForUser(admin, user.id);
      return NextResponse.json({
        ended: true,
        scheduledHeld: true,
        confirmScheduled:
          "Any approved messages that were waiting to send stay held until you confirm them.",
      });
    }

    const hours = typeof body.hours === "number" ? body.hours : body.hours != null ? Number(body.hours) : null;

    if (hours == null || hours < 0.5 || hours > MAX_HOURS) {
      return NextResponse.json({ error: `hours must be between 0.5 and ${MAX_HOURS}` }, { status: 400 });
    }

    const now = new Date();
    const endsAt = new Date(now.getTime() + hours * 60 * 60 * 1000);

    await admin
      .from("cool_off")
      .update({ is_active: false, cancelled_at: now.toISOString() })
      .eq("user_id", user.id)
      .eq("is_active", true);

    const { data: created, error } = await admin
      .from("cool_off")
      .insert({
        user_id: user.id,
        ends_at: endsAt.toISOString(),
      })
      .select("id, starts_at, ends_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const held = await holdScheduledSendsForBreak(admin, user.id);

    return NextResponse.json({
      id: created.id,
      starts_at: created.starts_at,
      ends_at: created.ends_at,
      heldScheduled: held,
      scheduledNotice:
        held > 0
          ? "Approved messages waiting to send are held. They will not send during or after this break unless you confirm them."
          : "Approved messages waiting to send will be held if a break starts before they transmit.",
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to start cool-off" },
      { status: 500 }
    );
  }
}
