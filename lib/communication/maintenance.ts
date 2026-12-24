import type { getServiceRoleClient } from "@/lib/supabase/server";
import { expireElapsedCoolOffs } from "@/lib/communication/cool-off";
import { releaseDueNotifications, releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";
import { transmitDueScheduledSends } from "@/lib/communication/scheduled-sends";

type Admin = ReturnType<typeof getServiceRoleClient>;

export async function runCommunicationMaintenance(admin: Admin, now = new Date()) {
  const expiredUsers = await expireElapsedCoolOffs(admin, now);
  for (const userId of expiredUsers) {
    await releaseHeldNotificationsForUser(admin, userId, now);
  }
  const released = await releaseDueNotifications(admin, now);
  const sends = await transmitDueScheduledSends(admin, now);
  return {
    expiredBreaks: expiredUsers.length,
    releasedNotifications: released,
    sent: sends.sent,
    held: sends.held,
    failed: sends.failed,
    uncertain: sends.uncertain,
    recovered: sends.recovered,
  };
}
