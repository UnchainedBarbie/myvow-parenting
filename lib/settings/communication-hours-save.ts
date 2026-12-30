import type { SupabaseClient } from "@supabase/supabase-js";
import { parseClockMinutes } from "@/lib/communication/hours";
import { releaseHeldNotificationsForUser } from "@/lib/communication/notification-hold";
import { communicationHoursDraftError } from "@/lib/settings/save-session";

type Admin = Pick<SupabaseClient, "from">;

export const COMMUNICATION_HOURS_SAVE_TOGETHER = "Save the enabled status, start time, and end time together.";

export type CompleteCommunicationHours = {
  delivery_window_enabled: boolean;
  delivery_start_time: string;
  delivery_end_time: string;
};

export function readCompleteCommunicationHours(
  body: Record<string, unknown>
): { status: "absent" } | { status: "invalid"; error: string } | { status: "complete"; hours: CompleteCommunicationHours } {
  const hasEnabled = typeof body.delivery_window_enabled === "boolean";
  const hasStart = typeof body.delivery_start_time === "string";
  const hasEnd = typeof body.delivery_end_time === "string";
  if (!hasEnabled && !hasStart && !hasEnd) return { status: "absent" };
  if (!hasEnabled || !hasStart || !hasEnd) {
    return { status: "invalid", error: COMMUNICATION_HOURS_SAVE_TOGETHER };
  }
  const hours = {
    delivery_window_enabled: body.delivery_window_enabled as boolean,
    delivery_start_time: body.delivery_start_time as string,
    delivery_end_time: body.delivery_end_time as string,
  };
  if (hours.delivery_start_time && parseClockMinutes(hours.delivery_start_time) == null) {
    return { status: "invalid", error: "Enter a valid start time." };
  }
  if (hours.delivery_end_time && parseClockMinutes(hours.delivery_end_time) == null) {
    return { status: "invalid", error: "Enter a valid end time." };
  }
  const hoursError = communicationHoursDraftError({
    enabled: hours.delivery_window_enabled,
    start: hours.delivery_start_time,
    end: hours.delivery_end_time,
  });
  if (hoursError) return { status: "invalid", error: hoursError };
  return { status: "complete", hours };
}

export async function persistCompleteCommunicationHours(
  admin: Admin,
  userId: string,
  hours: CompleteCommunicationHours
): Promise<{ error?: string; settings?: Record<string, unknown> }> {
  const { data: existing } = await admin.from("user_settings").select("*").eq("user_id", userId).maybeSingle();
  const payload = {
    user_id: userId,
    ...hours,
    updated_at: new Date().toISOString(),
  };
  if (existing) {
    const { error } = await admin.from("user_settings").update(payload).eq("user_id", userId);
    if (error) return { error: error.message };
  } else {
    const { error } = await admin.from("user_settings").insert(payload);
    if (error) return { error: error.message };
  }
  const { data: saved } = await admin.from("user_settings").select("*").eq("user_id", userId).maybeSingle();
  if (!saved) return { error: "Communication hours could not be confirmed." };
  const row = saved as Record<string, unknown>;
  if (
    row.delivery_window_enabled !== hours.delivery_window_enabled ||
    String(row.delivery_start_time ?? "").slice(0, 5) !== hours.delivery_start_time.slice(0, 5) ||
    String(row.delivery_end_time ?? "").slice(0, 5) !== hours.delivery_end_time.slice(0, 5)
  ) {
    return { error: "Communication hours could not be confirmed." };
  }
  return { settings: row };
}

export async function saveCommunicationHoursAndRelease(
  admin: Admin,
  userId: string,
  hours: CompleteCommunicationHours,
  now = new Date()
): Promise<{ error?: string; settings?: Record<string, unknown>; released: number }> {
  const saved = await persistCompleteCommunicationHours(admin, userId, hours);
  if (saved.error || !saved.settings) {
    return { error: saved.error ?? "Communication hours could not be saved.", released: 0 };
  }
  const released = await releaseHeldNotificationsForUser(admin, userId, now);
  return { settings: saved.settings, released };
}
