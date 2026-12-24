import { NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";

/**
 * Compatibility endpoint. Communication hours now defer notifications only.
 * Opening Messages is not required; the background job also releases due notices.
 */
export async function POST() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const released = await releaseHeldNotificationsForUser(getServiceRoleClient(), user.id);
    return NextResponse.json({ released });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Delivery window release failed" },
      { status: 500 }
    );
  }
}
