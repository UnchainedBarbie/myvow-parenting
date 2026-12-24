import type { SupabaseClient } from "@supabase/supabase-js";
import {
  communicationHoursFromSettings,
  isWithinCommunicationHours,
  nextCommunicationWindowStart,
} from "@/lib/communication/hours";
import { loadActiveCoolOff } from "@/lib/communication/cool-off";
import { looksPotentiallyUrgent } from "@/lib/communication/urgent";

type Admin = Pick<SupabaseClient, "from">;

export type NoticeHold = {
  deferredUntil: string | null;
  holdReason: "communication_hours" | "cool_off" | null;
};

export async function noticeHoldForRecipient(
  admin: Admin,
  input: { userId: string; urgent?: boolean; messageText?: string | null; now?: Date }
): Promise<NoticeHold> {
  const now = input.now ?? new Date();
  if (input.urgent || looksPotentiallyUrgent(input.messageText)) {
    return { deferredUntil: null, holdReason: null };
  }
  const coolOff = await loadActiveCoolOff(admin, input.userId, now);
  if (coolOff) {
    return { deferredUntil: coolOff.ends_at, holdReason: "cool_off" };
  }
  const [{ data: settings }, { data: profile }] = await Promise.all([
    admin
      .from("user_settings")
      .select("delivery_window_enabled, delivery_start_time, delivery_end_time")
      .eq("user_id", input.userId)
      .maybeSingle(),
    admin.from("users").select("timezone").eq("id", input.userId).maybeSingle(),
  ]);
  const hours = communicationHoursFromSettings(
    settings as {
      delivery_window_enabled?: boolean | null;
      delivery_start_time?: string | null;
      delivery_end_time?: string | null;
    } | null,
    (profile as { timezone?: string | null } | null)?.timezone
  );
  if (isWithinCommunicationHours(now, hours)) {
    return { deferredUntil: null, holdReason: null };
  }
  return {
    deferredUntil: nextCommunicationWindowStart(now, hours).toISOString(),
    holdReason: "communication_hours",
  };
}

export function noticeIsHeld(
  row: { deferred_until?: string | null; hold_reason?: string | null },
  now = new Date()
): boolean {
  const until = (row.deferred_until ?? "").trim();
  if (until && Date.parse(until) > now.getTime()) return true;
  return Boolean((row.hold_reason ?? "").trim()) && Boolean(until) && Date.parse(until) > now.getTime();
}

export async function releaseDueNotifications(admin: Admin, now = new Date()): Promise<number> {
  const iso = now.toISOString();
  const { data, error } = await admin
    .from("parent_notifications")
    .select("id, user_id, deferred_until, hold_reason, email_pending, message, case_id")
    .not("deferred_until", "is", null)
    .lte("deferred_until", iso);
  if (error || !data) return 0;
  let released = 0;
  for (const row of data as {
    id: string;
    user_id: string;
    hold_reason?: string | null;
    email_pending?: boolean | null;
    case_id?: string | null;
  }[]) {
    const coolOff = await loadActiveCoolOff(admin, row.user_id, now);
    if (coolOff) {
      await admin
        .from("parent_notifications")
        .update({ deferred_until: coolOff.ends_at, hold_reason: "cool_off" })
        .eq("id", row.id);
      continue;
    }
    const hold = await noticeHoldForRecipient(admin, { userId: row.user_id, now });
    if (hold.deferredUntil) {
      await admin
        .from("parent_notifications")
        .update({ deferred_until: hold.deferredUntil, hold_reason: hold.holdReason })
        .eq("id", row.id);
      continue;
    }
    await admin
      .from("parent_notifications")
      .update({ deferred_until: null, hold_reason: null, email_pending: false })
      .eq("id", row.id);
    if (row.email_pending) {
      await sendReleasedEmailNotice(admin, row.user_id, row.case_id ?? null);
    }
    released += 1;
  }
  return released;
}

async function sendReleasedEmailNotice(admin: Admin, userId: string, caseId: string | null): Promise<void> {
  try {
    const { data: recipient } = await admin.from("users").select("email").eq("id", userId).maybeSingle();
    const email = ((recipient as { email?: string | null } | null)?.email ?? "").trim();
    if (!email || !caseId) return;
    const { incomingEmailNoticeEnabled } = await import("@/lib/communication/preferences");
    if (!(await incomingEmailNoticeEnabled(admin as never, userId, caseId))) return;
    const { sendNeutralMessageNotice, sageChatEmailLink } = await import("@/lib/notifications/neutral-email");
    await sendNeutralMessageNotice({ to: email, deepLink: sageChatEmailLink(null) });
  } catch (error) {
    console.error("[notification-hold] released email:", error);
  }
}

export async function releaseHeldNotificationsForUser(admin: Admin, userId: string, now = new Date()): Promise<number> {
  const { data } = await admin
    .from("parent_notifications")
    .select("id, deferred_until, hold_reason, email_pending, case_id")
    .eq("user_id", userId)
    .not("hold_reason", "is", null);
  if (!data) return 0;
  let released = 0;
  for (const row of data as { id: string; email_pending?: boolean | null; case_id?: string | null }[]) {
    const hold = await noticeHoldForRecipient(admin, { userId, now });
    if (hold.deferredUntil) {
      await admin
        .from("parent_notifications")
        .update({ deferred_until: hold.deferredUntil, hold_reason: hold.holdReason })
        .eq("id", row.id);
      continue;
    }
    await admin
      .from("parent_notifications")
      .update({ deferred_until: null, hold_reason: null, email_pending: false })
      .eq("id", row.id);
    if (row.email_pending) {
      await sendReleasedEmailNotice(admin, userId, row.case_id ?? null);
    }
    released += 1;
  }
  return released;
}
