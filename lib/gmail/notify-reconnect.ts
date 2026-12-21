import type { getServiceRoleClient } from "@/lib/supabase/server";
import { isMissingRelation } from "@/lib/record/record-categories";
import { loadNotificationPreferences } from "@/lib/communication/preferences";
import { appOrigin, reconnectNotice, sendNotificationEmail } from "@/lib/notifications/neutral-email";
import type { GmailConnectionRow } from "@/lib/gmail/connection";

type Admin = ReturnType<typeof getServiceRoleClient>;

const NOTICE_TYPE = "gmail_reconnect";

export async function notifyGmailReconnectRequired(
  admin: Admin,
  connection: GmailConnectionRow
): Promise<void> {
  let notify = true;
  try {
    const loaded = await loadNotificationPreferences(admin, connection.user_id, connection.case_id);
    notify = loaded.preferences.connectionFailures;
  } catch {
    notify = true;
  }
  if (!notify) return;

  const existing = await admin
    .from("parent_notifications")
    .select("id")
    .eq("user_id", connection.user_id)
    .eq("type", NOTICE_TYPE)
    .eq("read", false)
    .limit(1);
  if (existing.error && !isMissingRelation(existing.error)) {
    console.error("[gmail/reconnect] notice lookup:", existing.error.message);
  }
  if (!existing.error && ((existing.data ?? []) as unknown[]).length > 0) return;

  const inserted = await admin.from("parent_notifications").insert({
    case_id: connection.case_id,
    user_id: connection.user_id,
    type: NOTICE_TYPE,
    title: "Gmail reconnection required",
    message: "Gmail authorization expired. Reconnect Gmail in Settings to resume synchronization.",
    priority: "high",
  });
  if (inserted.error && !isMissingRelation(inserted.error)) {
    console.error("[gmail/reconnect] notice insert:", inserted.error.message);
  }

  try {
    const { data: user } = await admin.from("users").select("email").eq("id", connection.user_id).maybeSingle();
    const to = ((user as { email?: string | null } | null)?.email ?? "").trim();
    if (!to) return;
    const notice = reconnectNotice(`${appOrigin()}/settings`);
    await sendNotificationEmail({
      to,
      subject: notice.subject,
      text: notice.text,
      html: notice.html,
    });
  } catch (error) {
    console.error("[gmail/reconnect] email:", error);
  }
}
