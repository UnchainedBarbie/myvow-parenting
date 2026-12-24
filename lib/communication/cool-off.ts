import type { SupabaseClient } from "@supabase/supabase-js";

type Admin = Pick<SupabaseClient, "from">;

export type ActiveCoolOff = {
  id: string;
  starts_at: string | null;
  ends_at: string;
};

export async function loadActiveCoolOff(admin: Admin, userId: string, now = new Date()): Promise<ActiveCoolOff | null> {
  const { data } = await admin
    .from("cool_off")
    .select("id, starts_at, ends_at")
    .eq("user_id", userId)
    .eq("is_active", true)
    .gt("ends_at", now.toISOString())
    .order("ends_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const row = data as { id?: string; starts_at?: string | null; ends_at?: string | null };
  if (!row.id || !row.ends_at) return null;
  return { id: row.id, starts_at: row.starts_at ?? null, ends_at: row.ends_at };
}

export async function expireElapsedCoolOffs(admin: Admin, now = new Date()): Promise<string[]> {
  const iso = now.toISOString();
  const { data } = await admin
    .from("cool_off")
    .select("id, user_id")
    .eq("is_active", true)
    .lte("ends_at", iso);
  const rows = (data ?? []) as { id?: string; user_id?: string }[];
  const userIds = [...new Set(rows.map((row) => (row.user_id ?? "").trim()).filter(Boolean))];
  if (rows.length === 0) return [];
  await admin.from("cool_off").update({ is_active: false }).eq("is_active", true).lte("ends_at", iso);
  return userIds;
}

export async function endCoolOffEarly(admin: Admin, userId: string, now = new Date()): Promise<void> {
  await admin
    .from("cool_off")
    .update({ is_active: false, cancelled_at: now.toISOString() })
    .eq("user_id", userId)
    .eq("is_active", true);
}

export const COOL_OFF_SEND_PAUSED =
  "Sending is paused while you take a break. It will be available again when your break ends.";

export const SCHEDULED_SEND_HELD_FOR_BREAK =
  "This approved message is held because you started a break. It will not send unless you confirm after the break.";
