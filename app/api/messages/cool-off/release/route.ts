import { NextResponse } from "next/server";
import { createClient, getServiceRoleClient } from "@/lib/supabase/server";
import { expireElapsedCoolOffs } from "@/lib/communication/cool-off";
import { releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";

/**
 * Compatibility endpoint. Incoming communications are no longer buffered.
 * This only expires an elapsed break and releases deferred notifications.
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

    const admin = getServiceRoleClient();
    const expired = await expireElapsedCoolOffs(admin);
    if (expired.includes(user.id)) {
      await releaseHeldNotificationsForUser(admin, user.id);
    }
    return NextResponse.json({ released: 0, expired: expired.includes(user.id) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Release failed" },
      { status: 500 }
    );
  }
}
